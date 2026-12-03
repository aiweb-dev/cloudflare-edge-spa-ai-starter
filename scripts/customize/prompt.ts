import { createInterface, type Interface } from "node:readline";
import type { Readable, Writable } from "node:stream";

export class MissingValuesError extends Error {
  readonly missing: string[];
  constructor(missing: string[]) {
    super(
      `Missing required values in no-prompt mode: ${missing.map((flag) => `--${flag}`).join(", ")}`,
    );
    this.name = "MissingValuesError";
    this.missing = missing;
  }
}

export class InputEndedError extends Error {
  constructor() {
    super("Input ended before all questions were answered. Pass the values as flags instead.");
    this.name = "InputEndedError";
  }
}

export interface PromptOptions {
  noPrompt: boolean;
  input?: Readable;
  output?: Writable;
}

export interface TextQuestion {
  // The flag that supplies this value non-interactively, without the leading dashes.
  flag: string;
  message: string;
  // The value from the flag, when given. It always wins and is never asked about.
  value: string | undefined;
  default?: string;
  // Returns an error message when the value is not acceptable.
  validate?: (value: string) => string | undefined;
}

/**
 * Resolves each value from its flag first, then (unless no-prompt) by asking, then from its
 * default. In no-prompt mode a value with no flag and no default is recorded as missing, and
 * `assertComplete()` reports all of them at once.
 */
export class Prompter {
  readonly #options: PromptOptions;
  readonly #missing: string[] = [];
  #rl: Interface | undefined;
  // Lines are queued from the moment input opens, so answers piped in faster than we ask for
  // them (a script or an agent) are never lost.
  readonly #lines: string[] = [];
  #waiting: ((line: string | undefined) => void) | undefined;
  #ended = false;

  constructor(options: PromptOptions) {
    this.#options = options;
  }

  #open(): void {
    if (this.#rl) return;
    const rl = createInterface({
      input: this.#options.input ?? process.stdin,
      terminal: false,
    });
    rl.on("line", (line) => {
      if (this.#waiting) {
        const resolve = this.#waiting;
        this.#waiting = undefined;
        resolve(line);
      } else {
        this.#lines.push(line);
      }
    });
    rl.once("close", () => {
      this.#ended = true;
      this.#waiting?.(undefined);
      this.#waiting = undefined;
    });
    this.#rl = rl;
  }

  async #ask(prompt: string): Promise<string> {
    this.#open();
    (this.#options.output ?? process.stdout).write(prompt);
    const queued = this.#lines.shift();
    if (queued !== undefined) return queued;
    if (this.#ended) throw new InputEndedError();
    const line = await new Promise<string | undefined>((resolve) => {
      this.#waiting = resolve;
    });
    if (line === undefined) throw new InputEndedError();
    return line;
  }

  async text(question: TextQuestion): Promise<string | undefined> {
    const check = (value: string): string => {
      const problem = question.validate?.(value);
      if (problem) throw new Error(`--${question.flag}: ${problem}`);
      return value;
    };
    if (question.value !== undefined) return check(question.value);

    if (this.#options.noPrompt) {
      if (question.default !== undefined) return check(question.default);
      this.#missing.push(question.flag);
      return undefined;
    }

    const suffix = question.default !== undefined ? ` (${question.default})` : "";
    for (;;) {
      const raw = (await this.#ask(`${question.message}${suffix}: `)).trim();
      const answer = raw === "" ? question.default : raw;
      if (answer === undefined) continue;
      const problem = question.validate?.(answer);
      if (problem) {
        (this.#options.output ?? process.stdout).write(`${problem}\n`);
        continue;
      }
      return answer;
    }
  }

  /** Throws one error naming every value that no-prompt mode could not resolve. */
  assertComplete(): void {
    if (this.#missing.length > 0) throw new MissingValuesError([...this.#missing]);
  }

  close(): void {
    this.#rl?.close();
  }
}
