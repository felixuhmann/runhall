import { spawn } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { text } from "node:stream/consumers";
import { describe, expect, it, onTestFinished } from "vite-plus/test";
import { signedIn } from "../test/codex.ts";
import { startOpenAi } from "../test/openai.ts";
import { accountIn } from "./chatgpt/login.ts";

const main = resolve(import.meta.dirname, "main.ts");

async function run(args: Array<string>, cwd?: string) {
  const child = spawn(process.execPath, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
  const ended = new Promise((done) => {
    child.once("close", done);
  });
  const [out, error] = await Promise.all([text(child.stdout), text(child.stderr)]);
  return { code: await ended, out, error };
}

async function newFolder() {
  const folder = await mkdtemp(resolve(tmpdir(), "runhall-main-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

/** The folder of a device that is signed in to ChatGPT, and its account. */
async function signedInDevice() {
  const api = await startOpenAi(() => ({}));
  onTestFinished(api.stop);
  const folder = await newFolder();
  await signedIn(folder, api);
  return { folder, account: (await accountIn(folder)) ?? "", token: [...api.access][0] };
}

describe("the command line", { timeout: 30_000 }, () => {
  it.concurrent.each([[[]], [["connect"]], [["remove", "x"]], [["run"]]])(
    "takes no other command than those that Runhall gives out: %o",
    async (args) => {
      expect(await run([main, ...args])).toEqual({
        code: 1,
        out: "",
        error: "Use the command from Your devices in Runhall.\n",
      });
    },
  );

  it.concurrent.each([
    [["connect", "http://example.com"], "Use the command from Your devices. Its address starts"],
    [["run", "/tmp"], "This is not a folder of Runhall."],
    [["chatgpt", "x"], "This computer does not have that device."],
    [["connect", "https://x.test", "--other"], "Unknown option '--other'"],
  ])("says what is wrong with %o", async (args, words) => {
    const { code, out, error } = await run([main, ...args]);
    expect([code, out]).toEqual([1, ""]);
    expect(error).toContain(words);
  });

  it("says which Node it needs", async () => {
    const old = `data:text/javascript,Object.defineProperty(process,"versions",{value:{...process.versions,node:"22.12.0"}})`;
    expect(await run(["--import", old, main, "run", "/tmp"])).toEqual({
      code: 1,
      out: "",
      error: "Runhall needs Node 22.13 or newer. This is 22.12.0.\n",
    });
  });

  it("prints nothing but the token to Codex, and nothing at all without one", async () => {
    const { folder, account, token } = await signedInDevice();
    expect(await run([main, "token", folder, "turn", account])).toEqual({
      code: 0,
      out: token + "\n",
      error: "",
    });
    const without = [[folder, "turn", "other"], [folder, "turn"], [folder]];
    expect(await Promise.all(without.map((args) => run([main, "token", ...args])))).toEqual(
      without.map(() => ({ code: 1, out: "", error: "" })),
    );
  });
});

// Only this one file is copied out of the cache of npx, and its hash is the version.
it("is one file that needs nothing beside it", { timeout: 60_000 }, async () => {
  const { folder, account, token } = await signedInDevice();
  const made = await newFolder();
  const vp = resolve(import.meta.dirname, "../node_modules/.bin/vp");
  const packing = spawn(vp, ["pack", "--out-dir", made], {
    cwd: resolve(import.meta.dirname, ".."),
    stdio: "ignore",
  });
  expect(
    await new Promise((done) => {
      packing.once("close", done);
    }),
  ).toBe(0);
  expect((await readdir(made)).toSorted()).toEqual(["package.json", "runhall.mjs"]);
  const program = resolve(made, "runhall.mjs");
  expect(await run([program, "token", folder, "turn", account], made)).toEqual({
    code: 0,
    out: token + "\n",
    error: "",
  });
});
