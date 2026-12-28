import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { connect, readOrigin } from "../src/connect.ts";
import { programIn } from "../src/folder.ts";
import { thisHost } from "../src/host.ts";
import { run, versionOf } from "../src/run.ts";
import { scripted } from "./scripted.ts";

// The runner with a scripted harness, which the program for people does not have. It connects as
// `runhall connect` does in the foreground, and then takes the version that the server gives out.
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    foreground: { type: "boolean" },
    name: { type: "string" },
    url: { type: "string", default: "" },
    key: { type: "string", default: "none" },
    models: { type: "string", default: "" },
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
const host = thisHost();
const [target = "", known] = positionals;
// `run <folder>` starts one again that has connected before.
const folder =
  target === "run"
    ? (known ?? "")
    : (
        await connect(host, {
          origin: readOrigin(target),
          name,
          program: await readFile(import.meta.filename),
          opensBrowser: false,
          say,
          signal,
        })
      ).folder;
const harness = scripted({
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
