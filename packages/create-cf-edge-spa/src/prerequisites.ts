export const MIN_NODE_MAJOR = 24;

export interface Problem {
  message: string;
  // How to fix it.
  hint: string;
}

export function checkNode(version: string): Problem | undefined {
  const major = Number.parseInt(version.split(".")[0] ?? "0", 10);
  if (major >= MIN_NODE_MAJOR) return undefined;
  return {
    message: `Node.js ${MIN_NODE_MAJOR} or later is required (this is ${version}).`,
    hint: `Install the current LTS release from https://nodejs.org, or use a version manager (nvm, fnm, Volta).`,
  };
}

export function checkPnpm(version: string | undefined): Problem | undefined {
  if (version !== undefined) return undefined;
  return {
    message: "pnpm is required but was not found.",
    hint: "Install it with `corepack enable` (Node ships Corepack) or `npm install -g pnpm`, then run this command again. This command does not install tools for you.",
  };
}
