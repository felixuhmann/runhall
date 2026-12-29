import {
  DEVICE_GONE_SECONDS,
  deviceHarnesses,
  harnessName,
  planPause,
  toDevice,
  turnPart,
} from "@company/shared";
import type { DeviceModel, FromDevice, ThreadModel, turnBegin, turnResult } from "@company/shared";
import type { z } from "zod";

/** How long a turn waits for a computer that nobody hears from. The runner gives up after the same. */
export const PATIENCE_SECONDS = DEVICE_GONE_SECONDS;

/** What the database has about devices and their turns, in the words that both ends use. */
export const readHarnesses = (stored: unknown) => deviceHarnesses.parse(stored);
export const readPart = (stored: unknown) => turnPart.nullable().parse(stored);
export const readPause = (stored: unknown) => planPause.nullable().parse(stored);
export const readNews = (stored: unknown) => toDevice.parse(stored);
export const deviceModelOf = (stored: {
  deviceId: string;
  harness: string | null;
  model: string;
}): DeviceModel => ({ ...stored, harness: harnessName.parse(stored.harness) });

export const isOnDevice = (model: ThreadModel | null | undefined): model is DeviceModel =>
  !!model && "deviceId" in model;

export type Harnesses = ReturnType<typeof readHarnesses>;
export type Begin = z.infer<typeof turnBegin>;
export type Part = z.infer<typeof turnPart>;
export type Result = z.infer<typeof turnResult>;
/** Why the plan or key of the person does not work now. */
export type Pause = z.infer<typeof planPause>;
export type SentPart = Extract<FromDevice, { type: "part" }>;
export type SentDraft = Extract<FromDevice, { type: "draft" }>;
