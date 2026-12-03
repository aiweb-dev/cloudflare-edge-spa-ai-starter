/** The active (uncommented) `KEY=value` entries of a dotenv-style file, in order. */
export function parseEnvFile(text: string): Map<string, string> {
  const entries = new Map<string, string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    entries.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
  }
  return entries;
}

/** The value the example ships for the auth secret, which must be replaced before real use. */
export const PLACEHOLDER_SECRET = "replace-with-a-random-32-byte-secret";

/** Replaces the value of one key, leaving every other line (comments included) untouched. */
export function setEnvValue(text: string, key: string, value: string): string {
  const pattern = new RegExp(`^(${key}=).*$`, "m");
  if (!pattern.test(text)) throw new Error(`${key} is not set in the example file`);
  return text.replace(pattern, (_match, prefix: string) => `${prefix}${value}`);
}
