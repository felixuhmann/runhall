import { z } from "zod";

const id = z.uuid().toLowerCase();

/** One thing that a person did, in words, and the page it happened on. */
export const recordedLine = z.object({ url: z.string(), text: z.string() });

/** A task that someone showed. Only they see it, for a day at most. */
export const recording = z.object({
  id,
  conversationId: id,
  at: z.iso.datetime(),
  actions: z.array(recordedLine),
});
export const recordingSummary = recording.omit({ actions: true });

export type RecordedLine = z.infer<typeof recordedLine>;
export type Recording = z.infer<typeof recording>;
export type RecordingSummary = z.infer<typeof recordingSummary>;
