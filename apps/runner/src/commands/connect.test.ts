import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, it, vi } from "vite-plus/test";
import { computer } from "../../test/computer.ts";
import { programIn } from "../device/folder.ts";
import { keepRunning } from "./connect.ts";

it("does not start again once this terminal ended it", async () => {
  const { host, folder } = await computer("linux");
  const starts = resolve(host.home, "starts");
  await writeFile(
    programIn(folder),
    `import { appendFileSync } from "node:fs"; appendFileSync(${JSON.stringify(starts)}, "."); process.exit(75);`,
  );
  const stop = new AbortController();
  const running = keepRunning({ ...host, node: process.execPath }, folder, stop.signal);
  await vi.waitFor(() => expect(existsSync(starts)).toBe(true), 10_000);
  stop.abort();
  await running;
  expect(await readFile(starts, "utf8")).toBe(".");
});
