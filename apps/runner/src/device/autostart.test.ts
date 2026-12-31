import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, it, vi } from "vite-plus/test";
import { computer, device } from "../../test/computer.ts";
import type { Host } from "../system/host.ts";
import { install, uninstall } from "./autostart.ts";
import { logIn, programIn, readDevice, saveDevice } from "./folder.ts";

const escaped = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
/** systemd reads %, $ and quotes on its own. */
const quoted = (path: string) =>
  `"${path
    .replaceAll('"', String.raw`\"`)
    .replaceAll("%", "%%")
    .replaceAll("$", "$$$$")}"`;

it("starts the runner at every login on a Mac, and again when it fails", async () => {
  const { host, told, folder, name, file } = await computer("macos");
  expect(await install(host, folder, vi.fn())).toBe(true);
  expect(told).toEqual([`launchctl bootstrap gui/501 ${file}`]);
  const plist = await readFile(file, "utf8");
  const strings = [...plist.matchAll(/<string>(.*)<\/string>/gu)].map(([, text]) => text);
  expect(strings).toEqual(
    [
      name,
      host.node,
      programIn(folder),
      "run",
      folder,
      host.path,
      "Background",
      logIn(folder),
      logIn(folder),
    ].map(escaped),
  );
  expect(plist).toContain("<key>RunAtLoad</key><true/>");
  expect(plist).toContain("<dict><key>SuccessfulExit</key><false/></dict>");
  expect(plist).not.toContain(device.key);
});

it("starts the runner at every login on Linux, also while nobody is logged in", async () => {
  const { host, told, folder, name, file } = await computer("linux");
  const say = vi.fn<(line: string) => void>();
  expect(await install(host, folder, say)).toBe(true);
  expect(told).toEqual([
    "systemctl --user daemon-reload",
    `systemctl --user enable --now ${name}`,
    "loginctl enable-linger",
  ]);
  expect(say).not.toHaveBeenCalled();
  const unit = await readFile(file, "utf8");
  expect(unit).toContain(
    `ExecStart="/opt/node 22/bin/node" ${quoted(programIn(folder))} "run" ${quoted(folder)}\n`,
  );
  expect(unit).toContain('Environment="PATH=/opt/a&b:/usr/bin"\n');
  expect(unit).toContain("Restart=on-failure\n");
  expect(unit).not.toContain(device.key);
});

it("says so when Linux ends the runner at logout", async () => {
  const { host, folder } = await computer("linux", "enable-linger");
  const say = vi.fn<(line: string) => void>();
  expect(await install(host, folder, say)).toBe(true);
  expect(say).toHaveBeenCalledWith(expect.stringContaining("when you log out"));
});

it.each([
  ["macos", "bootstrap"],
  ["linux", "daemon-reload"],
  ["linux", "enable --now"],
] as const)("leaves no job behind on %s when %s fails", async (platform, failing) => {
  const { host, folder, jobs } = await computer(platform, failing);
  expect(await install(host, folder, vi.fn())).toBe(false);
  expect(await readdir(jobs)).toEqual([]);
  expect(readDevice(folder)).toEqual(device);
});

it.each(["macos", "linux"] as const)(
  "removes one device from %s and leaves the other, any number of times",
  async (platform) => {
    const { host, told, folder, name, file, jobs } = await computer(platform);
    const other = await saveDevice(host, randomUUID(), device, new Uint8Array());
    await install(host, folder, vi.fn());
    await install(host, other, vi.fn());
    told.length = 0;
    const stages: Array<Array<boolean>> = [];
    const watched: Host = {
      ...host,
      run: (command, args) => {
        stages.push([existsSync(resolve(folder, "device.json")), existsSync(file)]);
        return host.run(command, args);
      },
    };
    await uninstall(watched, folder);
    // On a Mac the last command ends this very process, so nothing may be left to do by then.
    expect(told).toEqual(
      platform === "macos"
        ? [`launchctl bootout gui/501/${name}`]
        : [`systemctl --user disable ${name}`, "systemctl --user daemon-reload"],
    );
    expect(stages).toEqual(
      platform === "macos"
        ? [[false, false]]
        : [
            [false, true],
            [false, false],
          ],
    );
    expect(existsSync(folder)).toBe(false);
    expect(await readdir(jobs)).toHaveLength(1);
    expect(readDevice(other)).toEqual(device);

    told.length = 0;
    await uninstall(host, folder);
    expect(told).toEqual([]);
  },
);

it("leaves what a harness made for the person", async () => {
  const { host, folder } = await computer("macos");
  await mkdir(resolve(folder, "threads/one"), { recursive: true });
  await mkdir(resolve(folder, "threads/two"));
  await writeFile(resolve(folder, "threads/one/offer.txt"), "Mine");
  await uninstall(host, folder);
  expect(await readdir(folder, { recursive: true })).toEqual([
    "threads",
    "threads/one",
    "threads/one/offer.txt",
  ]);
});
