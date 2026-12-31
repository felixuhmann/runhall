import { z } from "zod";
import { id } from "../primitives.ts";

export const devicePlatform = z.enum(["macos", "linux"]);

/** How long someone has to enter the code of a computer, and how often they can get it wrong. */
export const DEVICE_REQUEST_MINUTES = 10;
export const DEVICE_CODE_TRIES = 5;

/** The computer made the key itself. Only its SHA-256 goes out before someone allowed it. */
export const deviceRequestInput = z.object({
  name: z.string().trim().min(1).max(60),
  platform: devicePlatform,
  keyHash: z.string().regex(/^[0-9a-f]{64}$/u),
  /** Where it keeps its devices, with ~ for the home folder. */
  folder: z.string().min(1).max(1000),
});
/** The device gets the ID of its request. */
export const deviceRequestMade = z.object({ id, code: z.string(), link: z.string() });
export const deviceRequestPreview = z.object({ name: z.string(), platform: devicePlatform });

export const deviceState = z.discriminatedUnion("state", [
  z.object({ state: z.literal("waiting") }),
  z.object({ state: z.literal("allowed"), workspace: z.string(), person: z.string() }),
]);

export const allowDeviceInput = z.object({
  requestId: id,
  /** In capitals or not, with or without the dash. Anything wrong counts as a try. */
  code: z.string(),
  /** Who the page said is signed in. Another tab can have changed that. */
  userId: id,
});
