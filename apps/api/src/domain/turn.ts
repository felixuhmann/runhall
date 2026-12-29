import {
  DEVICE_GONE_SECONDS,
  deviceHarnesses,
  harnessName,
  planPause,
  turnBegin,
  turnPart,
  turnResult,
} from "@company/shared";
import type { DeviceModel, FromDevice, ThreadModel } from "@company/shared";
import { z } from "zod";

/** How long a turn waits for a computer that nobody hears from. The runner gives up after the same. */
export const PATIENCE_SECONDS = DEVICE_GONE_SECONDS;

/** A picture that a tool took. Only its file is saved with a turn, and never what it shows. */
const savedPicture = z.object({ tool: z.string(), fileId: z.uuid() });
export type SavedPicture = z.infer<typeof savedPicture>;
export const savedBegin = turnBegin.extend({ pictures: z.array(savedPicture) });
const [verdict, output, closing] = turnResult.options;
export const savedResult = z.union([
  verdict,
  output.extend({ picture: savedPicture.nullable() }),
  closing,
]);
const turnId = z.uuid();
const savedNews = z.discriminatedUnion("type", [
  z.object({ type: z.literal("begin"), turnId, begin: savedBegin }),
  z.object({ type: z.literal("result"), turnId, number: z.int(), result: savedResult }),
  z.object({ type: z.literal("stop"), turnId }),
]);
/** What to tell a computer, before its pictures are read. */
export type SavedNews = z.infer<typeof savedNews>;

/** What the database has about devices and their turns, in the words that both ends use. */
export const readHarnesses = (stored: unknown) => deviceHarnesses.parse(stored);
export const readPart = (stored: unknown) => turnPart.nullable().parse(stored);
export const readPause = (stored: unknown) => planPause.nullable().parse(stored);
export const readNews = (stored: unknown) => savedNews.parse(stored);
export const deviceModelOf = (stored: {
  deviceId: string;
  harness: string | null;
  model: string;
}): DeviceModel => ({ ...stored, harness: harnessName.parse(stored.harness) });

export const isOnDevice = (model: ThreadModel | null | undefined): model is DeviceModel =>
  !!model && "deviceId" in model;

export type Harnesses = ReturnType<typeof readHarnesses>;
export type Begin = z.infer<typeof savedBegin>;
export type Part = z.infer<typeof turnPart>;
export type Result = z.infer<typeof savedResult>;
/** Why the plan or key of the person does not work now. */
export type Pause = z.infer<typeof planPause>;
export type SentPart = Extract<FromDevice, { type: "part" }>;
export type SentDraft = Extract<FromDevice, { type: "draft" }>;
