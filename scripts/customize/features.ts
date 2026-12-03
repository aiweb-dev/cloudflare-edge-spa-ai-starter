import type { Plan } from "./plan.ts";

export interface Feature {
  title: string;
  description: string;
  // Features that cannot exist without this one are listed on the dependent, not here.
  dependsOn: string[];
  // Files or directories to delete when the feature is removed.
  delete: string[];
  // Single lines to drop (by regular expression) from files that cannot hold marker comments.
  removeLines: { file: string; pattern: string }[];
  // Edits inside a single line (for example one name in a shared import list): every match of the
  // regular expression in the file is replaced.
  replacements: { file: string; pattern: string; replacement: string }[];
}

export interface Manifest {
  features: Record<string, Feature>;
}

const MARKER = /@feature:([a-z0-9-]+):(begin|end)\b/;

/**
 * A reserved marker id for text that only makes sense in the template repository (contributor
 * notes about the markers themselves, for example). It is removed from every new project.
 */
export const TEMPLATE_ONLY = "template";

// Paths that talk about markers without being marked up themselves: the tooling that implements
// them and the planning documents that describe them.
export const MARKER_SKIP_PREFIXES = ["scripts/", "openspec/"];

export function isMarkerSkipped(rel: string): boolean {
  return MARKER_SKIP_PREFIXES.some((prefix) => rel.startsWith(prefix));
}

export function parseManifest(json: string): Manifest {
  const raw = JSON.parse(json) as Partial<Manifest>;
  const features = raw.features;
  if (!features || typeof features !== "object")
    throw new Error("features.json: missing `features`");
  for (const [id, feature] of Object.entries(features)) {
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`features.json: invalid feature id "${id}"`);
    for (const dep of feature.dependsOn) {
      if (!(dep in features))
        throw new Error(`features.json: "${id}" depends on unknown feature "${dep}"`);
      if (dep === id) throw new Error(`features.json: "${id}" depends on itself`);
    }
    feature.replacements ??= [];
    for (const line of feature.removeLines) new RegExp(line.pattern);
    for (const edit of feature.replacements) new RegExp(edit.pattern);
  }
  return { features };
}

export interface Resolution {
  /** Every feature that will be removed, including cascaded ones, in manifest order. */
  removed: string[];
  /** Features removed only because something they depend on is removed: id -> the feature responsible. */
  cascaded: Record<string, string>;
}

/** Expands a set of features to remove with every feature that depends on one of them. */
export function resolveRemoval(manifest: Manifest, requested: readonly string[]): Resolution {
  for (const id of requested) {
    if (!(id in manifest.features)) {
      throw new Error(
        `Unknown feature "${id}". Known features: ${Object.keys(manifest.features).join(", ")}`,
      );
    }
  }
  const removed = new Set(requested);
  const cascaded: Record<string, string> = {};
  for (let changed = true; changed; ) {
    changed = false;
    for (const [id, feature] of Object.entries(manifest.features)) {
      if (removed.has(id)) continue;
      const blocker = feature.dependsOn.find((dep) => removed.has(dep));
      if (blocker) {
        removed.add(id);
        cascaded[id] = blocker;
        changed = true;
      }
    }
  }
  return { removed: Object.keys(manifest.features).filter((id) => removed.has(id)), cascaded };
}

/** Turns the features to keep (`all`, `none` or a comma list) into the features to remove. */
export function featuresToRemove(manifest: Manifest, keep: string | undefined): string[] {
  const all = Object.keys(manifest.features);
  const value = (keep ?? "all").trim();
  if (value === "all") return [];
  if (value === "none") return all;
  const kept = value
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  for (const id of kept) {
    if (!all.includes(id))
      throw new Error(`Unknown feature "${id}". Known features: ${all.join(", ")}`);
  }
  return all.filter((id) => !kept.includes(id));
}

function isComment(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed === "" ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/*") ||
    trimmed.startsWith("*")
  );
}

/**
 * Removes the marker lines from `text`, and everything between the markers of removed features.
 * Regions may nest. Throws, naming the file and line, on a marker that is unbalanced, mismatched
 * or for a feature the manifest does not know.
 */
export function cutRegions(
  text: string,
  removed: ReadonlySet<string>,
  known: ReadonlySet<string>,
  file: string,
): string {
  const lines = text.split("\n");
  const out: string[] = [];
  const stack: { id: string; line: number }[] = [];
  const cutPoints: number[] = [];
  let cutDepth = 0;

  lines.forEach((line, index) => {
    const marker = MARKER.exec(line);
    if (marker?.[1] === undefined) {
      if (cutDepth === 0) out.push(line);
      return;
    }
    const id = marker[1];
    const lineNo = index + 1;
    if (!known.has(id)) throw new Error(`${file}:${lineNo}: marker for unknown feature "${id}"`);
    if (marker[2] === "begin") {
      stack.push({ id, line: lineNo });
      if (removed.has(id)) {
        if (cutDepth === 0) cutPoints.push(out.length);
        cutDepth += 1;
      }
      return;
    }
    const open = stack.pop();
    if (!open) throw new Error(`${file}:${lineNo}: end marker for "${id}" without a begin`);
    if (open.id !== id) {
      throw new Error(
        `${file}:${lineNo}: end marker for "${id}" closes the region "${open.id}" opened at line ${open.line}`,
      );
    }
    if (removed.has(id)) cutDepth -= 1;
  });
  const unclosed = stack.pop();
  if (unclosed)
    throw new Error(`${file}:${unclosed.line}: begin marker for "${unclosed.id}" is never closed`);

  // JSON(C) has no trailing commas: if a cut removed the last item of a list, the item before it
  // must lose its comma.
  if (/\.jsonc?$/.test(file)) {
    for (const point of cutPoints) {
      let before = point - 1;
      while (before >= 0 && isComment(out[before] ?? "")) before -= 1;
      let after = point;
      while (after < out.length && isComment(out[after] ?? "")) after += 1;
      const prev = out[before];
      const next = out[after]?.trim();
      if (prev === undefined || next === undefined) continue;
      if (prev.trimEnd().endsWith(",") && /^[}\]]/.test(next)) {
        out[before] = prev.trimEnd().slice(0, -1);
      }
    }
  }
  return out.join("\n");
}

export function markerIds(text: string): { id: string; kind: "begin" | "end"; line: number }[] {
  const found: { id: string; kind: "begin" | "end"; line: number }[] = [];
  text.split("\n").forEach((line, index) => {
    const marker = MARKER.exec(line);
    if (marker?.[1] && (marker[2] === "begin" || marker[2] === "end")) {
      found.push({ id: marker[1], kind: marker[2], line: index + 1 });
    }
  });
  return found;
}

export interface FeaturePlanSummary {
  filesEdited: number;
  filesDeleted: number;
  linesDropped: number;
}

/**
 * Plans the feature step: strips every marker line, cuts the regions of removed features, deletes
 * their files and drops their single lines. With nothing removed it still strips the markers, so
 * the new project carries no marker comments.
 */
export async function planFeatures(
  plan: Plan,
  manifest: Manifest,
  removed: readonly string[],
): Promise<FeaturePlanSummary> {
  const removedSet = new Set([...removed, TEMPLATE_ONLY]);
  const known = new Set([...Object.keys(manifest.features), TEMPLATE_ONLY]);
  const summary: FeaturePlanSummary = { filesEdited: 0, filesDeleted: 0, linesDropped: 0 };

  for (const id of removed) {
    for (const path of manifest.features[id]?.delete ?? []) {
      if (await plan.exists(path)) {
        plan.delete(path);
        summary.filesDeleted += 1;
      }
    }
  }

  for (const id of removed) {
    for (const { file, pattern, replacement } of manifest.features[id]?.replacements ?? []) {
      const text = await plan.read(file);
      if (text === undefined) continue;
      const next = text.replace(new RegExp(pattern, "g"), replacement);
      if (next !== text) plan.write(file, next);
    }
    for (const { file, pattern } of manifest.features[id]?.removeLines ?? []) {
      const text = await plan.read(file);
      if (text === undefined) continue;
      const re = new RegExp(pattern);
      const kept = text.split("\n").filter((line) => !re.test(line));
      const dropped = text.split("\n").length - kept.length;
      if (dropped > 0) {
        plan.write(file, kept.join("\n"));
        summary.linesDropped += dropped;
      }
    }
  }

  for (const rel of await plan.list()) {
    if (isMarkerSkipped(rel)) continue;
    const text = await plan.read(rel);
    if (text === undefined || !MARKER.test(text)) continue;
    plan.write(rel, cutRegions(text, removedSet, known, rel));
    summary.filesEdited += 1;
  }
  return summary;
}
