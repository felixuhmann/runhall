import { readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";
import { claudeDesk, codexDesk } from "../test/desk.ts";

const started = z.object({
  args: z.array(z.string()),
  env: z.record(z.string(), z.string()),
  cwd: z.string(),
  told: z.string().transform((line) => z.json().parse(JSON.parse(line))),
});

/** How a harness starts its program for a turn. Paths and IDs that are new each time have a name instead. */
async function startOf(
  name: "claude" | "codex",
  { home, begin, turn }: Pick<Awaited<ReturnType<typeof codexDesk>>, "home" | "begin" | "turn">,
  own: boolean,
) {
  const program = resolve(home, "bin", name);
  await rm(program);
  const records = resolve(import.meta.dirname, "../test/records.ts");
  await writeFile(program, `#!${process.execPath}\nimport("${records}");\n`, { mode: 0o755 });
  expect(await turn({ own }).outcome).toEqual({ kind: "failed", reason: "retry" });
  const text = (await readFile(resolve(home, "started.json"), "utf8"))
    .replaceAll(home, "<home>")
    .replaceAll(begin.conversationId, "<thread>")
    .replaceAll(process.execPath, "<node>")
    .replaceAll(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gu, "<id>")
    .replaceAll(/http:\/\/127\.0\.0\.1:\d{4,}/gu, "<model>")
    .replaceAll(/(request_id[\\":]+)\w+/gu, "$1<id>");
  const { args, env, ...rest } = started.parse(JSON.parse(text));
  // macOS adds this one by itself.
  delete env.__CF_USER_TEXT_ENCODING;
  return {
    // Where Codex itself is depends on how it was installed.
    args: args.map((it) =>
      it.replace(/"[^"]+"="read","\/private\/tmp"/u, '"<codex>"="read","/private/tmp"'),
    ),
    env,
    ...rest,
  };
}

// These decide what the coding tools may do on the computer of a person. A line that gets lost here can
// open their login, their files or their settings.
describe("what the coding tools are started with", { timeout: 30_000 }, () => {
  it.each([true, false])("for Codex, with tools of its own: %s", async (own) => {
    expect(await startOf("codex", await codexDesk([]), own)).toMatchSnapshot();
  });

  it.each([true, false])("for Claude Code, with tools of its own: %s", async (own) => {
    expect(await startOf("claude", await claudeDesk([]), own)).toMatchSnapshot();
  });
});
