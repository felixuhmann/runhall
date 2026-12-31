import { mkdir, realpath, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { thisHost } from "../src/system/host.ts";
import type { Host } from "../src/system/host.ts";

/** The real program, which the SDK brings along for development. */
const installed = createRequire(
  createRequire(import.meta.url).resolve("@anthropic-ai/claude-agent-sdk"),
).resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/claude`);

/**
 * A computer with Claude Code in a home of its own, which asks the stand-in at `url` with a key that
 * is worth nothing. `settings` are those of its person.
 */
export async function claudeHost(home: string, url: string, settings: object = {}): Promise<Host> {
  const bin = resolve(home, "bin");
  await mkdir(bin, { recursive: true });
  await mkdir(resolve(home, ".claude"), { recursive: true });
  await mkdir(resolve(home, "tmp"), { recursive: true });
  await symlink(installed, resolve(bin, "claude")).catch(() => undefined);
  await writeFile(
    resolve(home, ".claude/settings.json"),
    JSON.stringify({ env: { ANTHROPIC_API_KEY: "dummy" }, ...settings }),
  );
  const path = "/usr/bin:/bin:/usr/sbin:/sbin";
  return {
    ...thisHost(),
    // The same words everywhere.
    platform: "macos",
    home: await realpath(home),
    path,
    programs: [bin],
    env: {
      HOME: home,
      PATH: path,
      TMPDIR: resolve(home, "tmp"),
      SHELL: "/bin/sh",
      ANTHROPIC_BASE_URL: url,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    },
  };
}
