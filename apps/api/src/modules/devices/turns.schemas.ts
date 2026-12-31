import { turnBegin, turnResult } from "@company/shared";
import type { FromDevice } from "@company/shared";
import { z } from "zod";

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
export const savedNews = z.discriminatedUnion("type", [
  z.object({ type: z.literal("begin"), turnId, begin: savedBegin }),
  z.object({ type: z.literal("result"), turnId, number: z.int(), result: savedResult }),
  z.object({ type: z.literal("stop"), turnId }),
]);
/** What to tell a computer, before its pictures are read. */
export type SavedNews = z.infer<typeof savedNews>;

export type Begin = z.infer<typeof savedBegin>;
export type Result = z.infer<typeof savedResult>;
export type SentPart = Extract<FromDevice, { type: "part" }>;
export type SentDraft = Extract<FromDevice, { type: "draft" }>;
