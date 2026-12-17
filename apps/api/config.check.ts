// Typecheck-only drift check between the hand-written `Env` (src/env.ts) and
// cloudflare.config.ts. It is part of `tsconfig.test.json`, so `pnpm typecheck` fails when:
// - a binding or var in cloudflare.config.ts (any mode, including Previews) is missing from
//   `Env["Bindings"]`, or its value does not fit the declared type;
// - the Durable Object classes in `worker.exports` differ from `DurableNamespaces`.
// The hand-written interface stays the source of truth because it is more precise (unions,
// optional vars and secrets, preview-only vars).
import type { InferDurableNamespaces, InferEnv, UnwrapConfig } from "cf/config";
import type config from "./cloudflare.config.js";
import type { DurableNamespaces, Env } from "./src/env.js";

type Worker = UnwrapConfig<UnwrapConfig<typeof config>["worker"]>;
type ConfigEnv = InferEnv<Worker>;
type Bindings = Required<Env["Bindings"]>;
// Preview-only exports infer as optional, which adds `undefined`.
type ConfigNamespaces = Exclude<InferDurableNamespaces<Worker>, undefined>;
type Assert<T extends true> = T;

/** Config bindings that are undeclared or don't fit their declared type (`never` when none). */
type Mismatched = {
  [K in keyof ConfigEnv]-?: K extends keyof Bindings
    ? [Exclude<ConfigEnv[K], undefined>] extends [Bindings[K]]
      ? never
      : K
    : K;
}[keyof ConfigEnv];

export type BindingsMatchConfig = Assert<[Mismatched] extends [never] ? true : false>;
export type DurableNamespacesMatchConfig = Assert<
  [ConfigNamespaces] extends [DurableNamespaces]
    ? [DurableNamespaces] extends [ConfigNamespaces]
      ? true
      : false
    : false
>;
