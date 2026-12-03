import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { InputEndedError, MissingValuesError, Prompter } from "./prompt.ts";

function streams() {
  const input = new PassThrough();
  const output = new PassThrough();
  const written: string[] = [];
  output.on("data", (chunk: Buffer) => written.push(chunk.toString()));
  return { input, output, written };
}

const nameRule = (value: string) =>
  /^[a-z][a-z0-9-]*$/.test(value) ? undefined : "use lowercase letters";

test("interactive answers are read, defaults apply to empty input, invalid answers are re-asked", async () => {
  const { input, output, written } = streams();
  const prompter = new Prompter({ noPrompt: false, input, output });

  const name = prompter.text({
    flag: "name",
    message: "Project name",
    value: undefined,
    validate: nameRule,
  });
  input.write("Bad_Name\n");
  input.write("acme-chat\n");
  assert.equal(await name, "acme-chat");
  assert.match(written.join(""), /use lowercase letters/);

  const features = prompter.text({
    flag: "features",
    message: "Features",
    value: undefined,
    default: "all",
  });
  input.write("\n");
  assert.equal(await features, "all");
  prompter.close();
});

test("a flag value is used without asking", async () => {
  const { input, output, written } = streams();
  const prompter = new Prompter({ noPrompt: false, input, output });
  assert.equal(
    await prompter.text({ flag: "name", message: "Project name", value: "from-flag" }),
    "from-flag",
  );
  assert.equal(written.join(""), "");
  prompter.close();
});

test("a flag value is validated too", async () => {
  const prompter = new Prompter({ noPrompt: true });
  await assert.rejects(
    prompter.text({ flag: "name", message: "n", value: "Bad Name", validate: nameRule }),
    /--name: use lowercase letters/,
  );
});

test("no-prompt mode uses defaults and lists every missing value at once", async () => {
  const prompter = new Prompter({ noPrompt: true });
  assert.equal(
    await prompter.text({ flag: "features", message: "f", value: undefined, default: "all" }),
    "all",
  );
  assert.equal(await prompter.text({ flag: "name", message: "n", value: undefined }), undefined);
  assert.equal(await prompter.text({ flag: "dir", message: "d", value: undefined }), undefined);
  assert.throws(
    () => prompter.assertComplete(),
    (err: unknown) =>
      err instanceof MissingValuesError &&
      err.missing.join() === "name,dir" &&
      /--name, --dir/.test(err.message),
  );
});

test("input that ends mid-question fails instead of hanging", async () => {
  const { input, output } = streams();
  const prompter = new Prompter({ noPrompt: false, input, output });
  const pending = prompter.text({ flag: "name", message: "Project name", value: undefined });
  input.end();
  await assert.rejects(pending, InputEndedError);
});
