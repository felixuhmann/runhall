import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, realpath, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setImmediate } from "node:timers/promises";
import { accountIn, changeLogin, loginFilesIn } from "../src/chatgpt/login.ts";
import { tokensOf } from "../src/chatgpt/tokens.ts";
import { programIn } from "../src/device/folder.ts";
import { thisHost } from "../src/system/host.ts";
import type { Host } from "../src/system/host.ts";
import type { startOpenAi } from "./openai.ts";

const triples: Record<string, string> = {
  "darwin-arm64": "aarch64-apple-darwin",
  "darwin-x64": "x86_64-apple-darwin",
  "linux-arm64": "aarch64-unknown-linux-musl",
  "linux-x64": "x86_64-unknown-linux-musl",
};
const kind = `${process.platform}-${process.arch}`;
/** The real program, which its package brings along for development. */
const installed = resolve(
  createRequire(createRequire(import.meta.url).resolve("@openai/codex/package.json")).resolve(
    `@openai/codex-${kind}/package.json`,
  ),
  `../vendor/${triples[kind]}/bin/codex`,
);

/**
 * A computer with Codex in a home of its own, which asks the stand-in for OpenAI and nothing else.
 */
export async function codexHost(
  home: string,
  { endpoints }: Pick<Awaited<ReturnType<typeof startOpenAi>>, "endpoints">,
): Promise<Host> {
  const bin = resolve(home, "bin");
  await mkdir(bin, { recursive: true });
  await mkdir(resolve(home, "tmp"), { recursive: true });
  await symlink(installed, resolve(bin, "codex")).catch(() => undefined);
  const path = "/usr/bin:/bin:/usr/sbin:/sbin";
  return {
    ...thisHost(),
    // The same words everywhere.
    platform: "macos",
    home: await realpath(home),
    path,
    programs: [bin],
    chatGpt: endpoints,
    env: {
      HOME: home,
      PATH: path,
      TMPDIR: resolve(home, "tmp"),
      SHELL: "/bin/sh",
      // Nothing listens there, so nothing leaves this computer.
      HTTPS_PROXY: "http://127.0.0.1:9",
      NO_PROXY: "127.0.0.1",
    },
  };
}

/** Puts the runner into the folder of a device, where Codex gets its token from. */
export async function installRunner(device: string) {
  await mkdir(device, { recursive: true });
  const main = resolve(import.meta.dirname, "../src/main.ts");
  await writeFile(programIn(device), `import ${JSON.stringify(main)};\n`);
}

/** Signs the device in, as the page for it does. */
export const signedIn = (
  device: string,
  { url, grant }: Pick<Awaited<ReturnType<typeof startOpenAi>>, "url" | "grant">,
  subject = "user-1",
) =>
  changeLogin(device, () =>
    Promise.resolve({
      next: {
        hostId: "urn:uuid:test",
        auth: url,
        client: { id: "oaiapp_test", subject },
        idToken: null,
        accounts: { [subject]: { consentedAt: new Date().toISOString() } },
        isPlanOff: false,
        tokens: tokensOf(grant("oaiapp_test", null)),
      },
      result: undefined,
    }),
  );

/** Puts something else in the place of a login, as another version of Runhall can. */
export function replaceLogin(device: string, value: string | Uint8Array) {
  const database = new DatabaseSync(loginFilesIn(device)[0] ?? "");
  database.exec("CREATE TABLE IF NOT EXISTS login (id INTEGER PRIMARY KEY, value TEXT NOT NULL)");
  database.prepare("INSERT OR REPLACE INTO login (id, value) VALUES (1, ?)").run(value);
  database.close();
}

/** Begins to save the login while a process of its own, such as the one for a token, reads it for a second. */
export async function savingLate(device: string) {
  const script = `
    const database = new (require("node:sqlite").DatabaseSync)(process.argv[1]);
    database.exec("BEGIN");
    database.prepare("SELECT value FROM login").all();
    console.log("reads");
    setTimeout(() => {}, 1000);`;
  const reader = spawn(process.execPath, ["-e", script, loginFilesIn(device)[0] ?? ""], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  await once(reader.stdout, "data");
  const saved = accountIn(device);
  // By then it has tried to save.
  await setImmediate();
  return { saved };
}
