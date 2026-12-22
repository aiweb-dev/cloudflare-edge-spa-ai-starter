// Deterministic Markdown sanity check used by every eval case (no model call):
// code fences are balanced and every table row of a table has the same number of cells.

export interface MarkdownCheck {
  pass: boolean;
  score: number;
  reason: string;
}

function cells(row: string): number {
  return row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").length;
}

export function checkMarkdown(output: string): MarkdownCheck {
  const fail = (reason: string): MarkdownCheck => ({ pass: false, score: 0, reason });
  if (!output.trim()) return fail("Empty output");

  const lines = output.split("\n");
  let inFence = false;
  let tableWidth: number | undefined;

  for (const [index, line] of lines.entries()) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      tableWidth = undefined;
      continue;
    }
    if (inFence) continue;
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const width = cells(line);
      if (tableWidth === undefined) tableWidth = width;
      else if (width !== tableWidth) {
        return fail(`Table row on line ${index + 1} has ${width} cells, expected ${tableWidth}`);
      }
    } else {
      tableWidth = undefined;
    }
  }
  if (inFence) return fail("Unclosed code fence");
  return { pass: true, score: 1, reason: "Well-formed Markdown" };
}

// promptfoo calls the default export with the model output.
export default function markdownAssertion(output: string): MarkdownCheck {
  return checkMarkdown(output);
}
