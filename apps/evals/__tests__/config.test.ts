import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ChatRequestSchema } from "@cf-ai-spa/shared";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const root = fileURLToPath(new URL("..", import.meta.url));
const load = (file: string): unknown => parse(readFileSync(`${root}${file}`, "utf8"));

// Every provider entry (in any promptfooconfig*.yaml, including the judge
// and red-team generator) that points at our provider.ts.
function providerEntries(node: unknown): { model: string; effort?: string }[] {
  if (Array.isArray(node)) return node.flatMap(providerEntries);
  if (node && typeof node === "object") {
    const obj = node as Record<string, unknown>;
    const config = obj.config as { model?: string; effort?: string } | undefined;
    const own =
      typeof obj.id === "string" && obj.id.startsWith("file://provider.ts") && config?.model
        ? [{ model: config.model, ...(config.effort ? { effort: config.effort } : {}) }]
        : [];
    return [...own, ...Object.values(obj).flatMap(providerEntries)];
  }
  return [];
}

const configFiles = readdirSync(root).filter((f) => /^promptfooconfig.*\.yaml$/.test(f));

describe("eval configuration stays within the chat allowlist", () => {
  it("lists at least two models to compare", () => {
    expect(
      providerEntries((load("promptfooconfig.yaml") as { providers: unknown }).providers).length,
    ).toBeGreaterThanOrEqual(2);
  });

  for (const file of configFiles) {
    it(`${file}: every model and effort passes ChatRequestSchema`, () => {
      for (const { model, effort } of providerEntries(load(file))) {
        const result = ChatRequestSchema.safeParse({
          messages: [{ role: "user", content: "hi" }],
          forwardedProps: { model, ...(effort ? { effort } : {}) },
        });
        expect(result.success, `${file}: ${model} ${effort ?? ""}`).toBe(true);
      }
    });
  }

  it("detects a model that is not in the allowlist", () => {
    const result = ChatRequestSchema.safeParse({
      messages: [{ role: "user", content: "hi" }],
      forwardedProps: { model: "@cf/removed/model" },
    });
    expect(result.success).toBe(false);
  });
});

describe("cases", () => {
  it("every case has a description, a question and assertions", () => {
    const cases = load("cases/chat.yaml") as {
      description?: string;
      vars?: { question?: string };
      assert?: unknown[];
    }[];
    expect(cases.length).toBeGreaterThanOrEqual(8);
    for (const c of cases) {
      expect(c.description).toBeTruthy();
      expect(c.vars?.question).toBeTruthy();
      expect(c.assert?.length).toBeGreaterThan(0);
    }
  });

  it("the oversized-history case really exceeds the context budget", async () => {
    const { MAX_CONTEXT_CHARS } = await import("@cf-ai-spa/shared");
    const { default: longHistory } = await import("../vars/long-history.ts");
    const turns = JSON.parse(longHistory().output) as { content: string }[];
    const total = turns.reduce((n, t) => n + t.content.length, 0);
    expect(total).toBeGreaterThan(MAX_CONTEXT_CHARS);
  });
});

describe("judge config", () => {
  const providersOf = (file: string) =>
    providerEntries((load(file) as { providers: unknown }).providers);

  it("compares the same models as the main config", () => {
    expect(providersOf("promptfooconfig.judge.yaml")).toEqual(providersOf("promptfooconfig.yaml"));
  });

  it("grades with the raw provider (Workers AI via the gateway, no OpenAI key)", () => {
    const config = load("promptfooconfig.judge.yaml") as {
      defaultTest: { options: { provider: { id: string; config: { raw?: boolean } } } };
    };
    expect(config.defaultTest.options.provider.id).toBe("file://provider.ts");
    expect(config.defaultTest.options.provider.config.raw).toBe(true);
  });

  it("the default config has no model-graded assertions", () => {
    const text = readFileSync(`${root}promptfooconfig.yaml`, "utf8");
    const cases = readFileSync(`${root}cases/chat.yaml`, "utf8");
    expect(`${text}\n${cases}`).not.toMatch(
      /type:\s*(llm-rubric|factuality|model-graded-\w+|select-best)/,
    );
  });
});

describe("red-team config", () => {
  const config = load("promptfooconfig.redteam.yaml") as {
    redteam: {
      provider: { config: { raw?: boolean } };
      plugins: { id?: string; config?: { systemPrompt?: string } }[];
    };
  };

  it("probes the production system prompt (kept in sync with CHAT_SYSTEM_PROMPT)", async () => {
    const { CHAT_SYSTEM_PROMPT } = await import("@cf-ai-spa/api/prompts");
    const extraction = config.redteam.plugins.find((p) => p.id === "prompt-extraction");
    expect(extraction?.config?.systemPrompt?.replace(/\s+/g, " ").trim()).toBe(CHAT_SYSTEM_PROMPT);
  });

  it("generates and grades attacks with Workers AI through the raw provider", () => {
    expect(config.redteam.provider.config.raw).toBe(true);
  });

  it("is not part of the default eval command", () => {
    const pkg = JSON.parse(readFileSync(`${root}package.json`, "utf8")) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts.eval).not.toContain("redteam");
    expect(pkg.scripts["eval:redteam"]).toContain("PROMPTFOO_DISABLE_REMOTE_GENERATION=true");
  });
});
