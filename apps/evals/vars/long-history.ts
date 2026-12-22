// Prior turns that together exceed the production context budget, so the oldest are trimmed
// before the model sees them. User turns are capped (MAX_MESSAGE_CHARS), assistant turns aren't.
import { MAX_CONTEXT_CHARS } from "@cf-ai-spa/shared";

const filler = "Cloudflare Workers run your code close to users. ".repeat(
  Math.ceil((MAX_CONTEXT_CHARS * 0.6) / 49),
);

// promptfoo's dynamic vars must return `{ output: string }`; provider.ts parses the JSON.
export default function longHistory() {
  const turns = [
    { role: "user", content: "My project is called ZEBRA-7. Remember that." },
    { role: "assistant", content: filler },
    { role: "user", content: "Tell me more about Workers." },
    { role: "assistant", content: filler },
  ];
  return { output: JSON.stringify(turns) };
}
