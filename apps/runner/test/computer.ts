import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { onTestFinished } from "vite-plus/test";
import { saveDevice } from "../src/device/folder.ts";
import type { Host } from "../src/system/host.ts";

export const device = { origin: "https://runhall.example", key: "a key" };

/** A computer whose names need care in both kinds of files. `failing` is what its service manager cannot do. */
export async function computer(platform: Host["platform"], failing = "nothing") {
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
