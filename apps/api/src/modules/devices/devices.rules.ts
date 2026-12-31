import { harnessName } from "@company/shared";
import type { DeviceModel, ThreadModel } from "@company/shared";

export const deviceModelOf = (stored: {
  deviceId: string;
  harness: string | null;
  model: string;
}): DeviceModel => ({ ...stored, harness: harnessName.parse(stored.harness) });

export const isOnDevice = (model: ThreadModel | null | undefined): model is DeviceModel =>
  !!model && "deviceId" in model;
