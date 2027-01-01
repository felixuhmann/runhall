import { threadFile } from "@company/shared";
import { z } from "zod";
import type { SavedPicture } from "../devices/turns.schemas.ts";

/** The result of a call that took a picture. */
export const photo = z.object({ picture: threadFile });

/** A picture and the call that took it. */
export type Seen = SavedPicture & { callId: string };
