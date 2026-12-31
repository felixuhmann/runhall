import { resolve } from "node:path";
import { run } from "../../runner/src/commands/run.ts";
import { claude } from "../../runner/src/harnesses/claude/index.ts";
import { codex } from "../../runner/src/harnesses/codex/index.ts";
import { thisHost } from "../../runner/src/system/host.ts";
import { claudeHost } from "../../runner/test/claude.ts";
import { codexHost } from "../../runner/test/codex.ts";
import { scripted } from "../../runner/test/scripted.ts";
import { MODEL_KEY } from "./model-server.ts";
import { runner } from "./runner.ts";

/**
 * The runner of a device in a process of its own, which a test can kill. With a home folder it has the
 * real Claude Code or Codex there, and otherwise the scripted harness. `url` is where the model stands in.
 */
const [folder = "", url = "", home, name] = process.argv.slice(2);
const harness = home
  ? name === "codex"
    ? codex(await codexHost(home, { endpoints: { auth: url, api: url + "/v1" } }), home)
    : claude(await claudeHost(home, url), home)
  : scripted({
      url,
      key: MODEL_KEY,
      models: ["follows", "teammate"].map((name) => ({ name, title: name, contextWindow: null })),
    });
const host = {
  ...thisHost(),
  home: resolve(folder, "../../.."),
  data: resolve(folder, "../.."),
  run: () => Promise.resolve(""),
};
await run(host, folder, runner.version, {
  say: () => undefined,
  signal: new AbortController().signal,
  harnesses: [harness],
});
