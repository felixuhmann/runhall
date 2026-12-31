import { z } from "zod";
import { id, instant } from "../primitives.ts";
import { deviceHarnesses } from "./harness.ts";
import { devicePlatform } from "./pairing.ts";

const device = z.object({
  id,
  name: z.string(),
  platform: devicePlatform,
  /** Where the files of its threads are, one folder for each. */
  threadsFolder: z.string(),
  isOnline: z.boolean(),
  /** Null until it connects for the first time. */
  seenAt: instant.nullable(),
  /** What it last reported. */
  harnesses: deviceHarnesses,
});
export type Device = z.infer<typeof device>;
export const devices = z.object({
  devices: z.array(device),
  /** What to run on a computer to add it. */
  command: z.string(),
  /** The same to sign in to ChatGPT there or to sign out. The ID of the device comes after it. */
  chatGptCommand: z.string(),
});
