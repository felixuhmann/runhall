import { z } from "zod";
import { files } from "../files/file.ts";
import { pickedModel } from "../models/model.ts";
import { namedAgent } from "../names.ts";
import { id, instant } from "../primitives.ts";
import { position } from "./run.ts";
import { threadPeople } from "./thread.ts";

export const sharePreviewInput = z.object({ agentId: id });
/** What sharing an Only me thread with this public agent would show, and to whom. */
export const sharePreview = z.object({
  /** Stands for all of this and for the newest run. Sharing sends it back. */
  review: z.string(),
  agent: namedAgent,
  /** What the new thread starts on. Null when whoever writes first has to pick one. */
  model: pickedModel.nullable(),
  /** Everyone who can use the agent, by name. */
  people: threadPeople,
  /** The names of those who wrote the messages, by their ID. */
  names: z.record(id, z.string()),
  /** The first one that is included names the new thread. */
  messages: z.array(
    z.object({
      position,
      by: id,
      for: id.nullable(),
      isAnswer: z.boolean(),
      at: instant,
      /** As it will be copied. */
      text: z.string(),
      /** How many links it lost, because the agent cannot open what they lead to. */
      linksRemoved: z.int(),
      /** Offered. Only those that `shareInput` names are copied. */
      files,
    }),
  ),
});
export const shareInput = z.object({
  /** Of the new thread. It stays the same when they send the request again. */
  id,
  agentId: id,
  review: z.string(),
  /** The positions of the messages that stay private. */
  leftOut: z.array(position),
  files: z.array(id),
});

export type SharePreview = z.infer<typeof sharePreview>;
export type ShareInput = z.infer<typeof shareInput>;
