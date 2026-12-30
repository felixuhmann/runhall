import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { expect, it, onTestFinished, vi } from "vite-plus/test";
import { devicesFolder, logIn, programIn, readDevice, saveDevice } from "./folder.ts";
import type { Host } from "../system/host.ts";
import { keepRunning, run } from "../commands/run.ts";
import { install, uninstall } from "./autostart.ts";

const device = { origin: "https://runhall.example", key: "a key" };

/** A computer whose names need care in both kinds of files. `failing` is what its service manager cannot do. */
async function computer(platform: Host["platform"], failing = "nothing") {
  const root = await mkdtemp(resolve(tmpdir(), "runhall-test-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const home = resolve(root, 'R&D <50%> "$HOME"');
  const told: Array<string> = [];
  const host: Host = {
    platform,
    home,
    data: resolve(home, ".runhall"),
    uid: 501,
    node: "/opt/node 22/bin/node",
    path: "/opt/a&b:/usr/bin",
    programs: [],
    env: {},
    hasDesktop: false,
    chatGpt: { auth: "", api: "" },
    run: (command, args) => {
      const line = [command, ...args].join(" ");
      told.push(line);
      return Promise.resolve(line.includes(failing) ? null : "");
    },
  };
  const id = randomUUID();
  const folder = await saveDevice(host, id, device, new TextEncoder().encode("the program"));
  const [name, jobs] =
    platform === "macos"
      ? [`com.runhall.device.${id}`, resolve(home, "Library/LaunchAgents")]
      : [`runhall-device-${id}.service`, resolve(home, ".config/systemd/user")];
  const file = resolve(jobs, platform === "macos" ? name + ".plist" : name);
  return { host, told, id, folder, name, jobs, file };
}

const mode = async (path: string) => (await stat(path)).mode & 0o777;
const escaped = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
/** systemd reads %, $ and quotes on its own. */
const quoted = (path: string) =>
  `"${path
    .replaceAll('"', String.raw`\"`)
    .replaceAll("%", "%%")
    .replaceAll("$", "$$$$")}"`;

it("keeps the key and the program for this person only", async () => {
  const { folder } = await computer("linux");
  expect(await mode(folder)).toBe(0o700);
  expect(await mode(resolve(folder, "device.json"))).toBe(0o600);
  expect(await mode(programIn(folder))).toBe(0o700);
  expect(readDevice(folder)).toEqual(device);
});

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

it("says where its devices are, without the name of the home folder", async () => {
  const { host } = await computer("macos");
  expect(devicesFolder({ ...host, data: resolve(host.home, ".runhall") })).toBe(
    "~/.runhall/devices",
  );
  expect(devicesFolder({ ...host, data: host.home + "-2" })).toBe(host.home + "-2/devices");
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
