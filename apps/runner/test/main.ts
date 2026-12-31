import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { z } from "zod";
import { chatgpt } from "../src/commands/chatgpt.ts";
import { run } from "../src/commands/run.ts";
import { readOrigin } from "../src/connection/origin.ts";
import { pair } from "../src/connection/pairing.ts";
import { versionOf } from "../src/connection/update.ts";
import { programIn } from "../src/device/folder.ts";
import { codex } from "../src/harnesses/codex/index.ts";
import { thisHost } from "../src/system/host.ts";
import { codexHost, signedIn } from "./codex.ts";
import { asCodex } from "./desk.ts";
import type { Same } from "./desk.ts";
import { startOpenAi } from "./openai.ts";
import { scripted } from "./scripted.ts";

// The runner with a scripted harness, which the program for people does not have. It connects as
// `runhall connect` does in the foreground, and then takes the version that the server gives out.
// With `--codex` and answers as JSON it has the real Codex instead and stands in for OpenAI. It prints
// where that is, for `main.ts chatgpt <device> --openai <address>`, which signs in there.
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    foreground: { type: "boolean" },
    name: { type: "string" },
    url: { type: "string", default: "" },
    key: { type: "string", default: "none" },
    models: { type: "string", default: "" },
    codex: { type: "string" },
    openai: { type: "string" },
  },
});
const { name, url, key, models } = values;
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => {
    stop.abort();
  });
}
const { signal } = stop;
const say = (line: string) => {
  console.info(line);
};
const host = { ...thisHost(), hasDesktop: false };
const at = (address: string) => ({ endpoints: { auth: address, api: address + "/v1" } });
const withCodex = async (address: string) => ({
  ...(await codexHost(host.home, at(address))),
  data: host.data,
  hasDesktop: false,
});
const [target = "", known = ""] = positionals;
if (values.openai) {
  await chatgpt(await withCodex(values.openai), known, { say, signal });
  process.exit();
}
// `run <folder>` starts one again that has connected before.
const folder =
  target === "run"
    ? known
    : (
        await pair(host, {
          origin: readOrigin(target),
          name,
          program: await readFile(import.meta.filename),
          opensBrowser: false,
          say,
          signal,
        })
      ).folder;
async function realCodex(script: string) {
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- The caller writes it.
  const answers = z.array(z.json()).parse(JSON.parse(script)) as Array<Same>;
  const openAi = await startOpenAi(() =>
    asCodex(answers.shift() ?? { text: "The script is over." }),
  );
  say("OpenAI " + openAi.url);
  if (target === "run") {
    // The stand-in is a new one, and knows nobody yet.
    await signedIn(folder, openAi);
  }
  return codex(await withCodex(openAi.url), folder);
}
const harness = values.codex
  ? await realCodex(values.codex)
  : scripted({
      url,
      key,
      models: models.split(",").map((model) => ({
        name: model,
        title: model,
        contextWindow: null,
      })),
    });
let code = 1;
while (code !== 0) {
  const version = versionOf(await readFile(programIn(folder)));
  code = await run(host, folder, version, { say, signal, harnesses: [harness] });
}
