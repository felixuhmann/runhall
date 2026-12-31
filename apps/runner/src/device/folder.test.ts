import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, it } from "vite-plus/test";
import { computer, device } from "../../test/computer.ts";
import { devicesFolder, programIn, readDevice } from "./folder.ts";

const mode = async (path: string) => (await stat(path)).mode & 0o777;

it("keeps the key and the program for this person only", async () => {
  const { folder } = await computer("linux");
  expect(await mode(folder)).toBe(0o700);
  expect(await mode(resolve(folder, "device.json"))).toBe(0o600);
  expect(await mode(programIn(folder))).toBe(0o700);
  expect(readDevice(folder)).toEqual(device);
});

it("says where its devices are, without the name of the home folder", async () => {
  const { host } = await computer("macos");
  expect(devicesFolder({ ...host, data: resolve(host.home, ".runhall") })).toBe(
    "~/.runhall/devices",
  );
  expect(devicesFolder({ ...host, data: host.home + "-2" })).toBe(host.home + "-2/devices");
});
