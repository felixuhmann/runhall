import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, it, vi } from "vite-plus/test";
import { computer } from "../../test/computer.ts";
import { install } from "../device/autostart.ts";
import { run } from "./run.ts";

const noOutput = () => ({
  say: vi.fn<(line: string) => void>(),
  signal: new AbortController().signal,
  harnesses: [],
});

it("goes on with a removal that was ended halfway", async () => {
  const { host, told, folder, name, jobs } = await computer("macos");
  await install(host, folder, vi.fn());
  await rm(resolve(folder, "device.json"));
  const output = noOutput();
  expect(await run(host, folder, "a version", output)).toBe(0);
  expect(existsSync(folder)).toBe(false);
  expect(await readdir(jobs)).toEqual([]);
  expect(told.at(-1)).toBe(`launchctl bootout gui/501/${name}`);
});

it("never takes another folder for a device", async () => {
  const { host } = await computer("linux");
  const output = noOutput();
  const foreign = resolve(host.home, "elsewhere/devices", randomUUID());
  await mkdir(foreign, { recursive: true });
  for (const folder of [host.home, host.data, resolve(host.data, "devices"), foreign]) {
    await expect(run(host, folder, "a version", output)).rejects.toThrow("not a folder of Runhall");
    expect(existsSync(folder)).toBe(true);
  }
});
