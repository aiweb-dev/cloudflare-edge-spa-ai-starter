import { describe, expect, it } from "vitest";
import markdownAssertion, { checkMarkdown } from "../assertions/markdown.ts";

describe("checkMarkdown", () => {
  it("passes plain text, balanced fences and a regular table", () => {
    expect(checkMarkdown("Hello **world**").pass).toBe(true);
    expect(checkMarkdown("```ts\nconst a = 1;\n```").pass).toBe(true);
    const table = "| Service | Best for |\n| --- | --- |\n| KV | Config |\n| R2 | Files |";
    expect(checkMarkdown(table).pass).toBe(true);
  });

  it("fails empty output", () => {
    expect(checkMarkdown("   \n").pass).toBe(false);
  });

  it("fails an unclosed code fence", () => {
    const result = checkMarkdown("```ts\nconst a = 1;");
    expect(result.pass).toBe(false);
    expect(result.reason).toContain("Unclosed");
  });

  it("fails a table row with a different number of cells", () => {
    const result = checkMarkdown("| A | B |\n| --- | --- |\n| 1 | 2 | 3 |");
    expect(result.pass).toBe(false);
    expect(result.reason).toContain("line 3");
  });

  it("ignores pipes inside code fences and separate tables", () => {
    const md = "```\n| a | b |\n| c |\n```\n\n| X |\n| - |\n\n| P | Q |\n| - | - |";
    expect(checkMarkdown(md).pass).toBe(true);
  });

  it("is what promptfoo calls through the default export", () => {
    expect(markdownAssertion("ok").pass).toBe(true);
  });
});
