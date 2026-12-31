import { macCall, macChange } from "@company/shared";
import { z } from "zod";

/** A card for such a call. Only the same call on the same computer can use what someone allows. */
export const macAsk = macCall.extend({
  deviceId: z.uuid(),
  /** Tells two calls apart that look the same because of what is masked or cut. */
  sha: z.string(),
  /** The state of the file that it changes, when it asked. Null when it changes no file. */
  stamp: z.string().nullable(),
  /** Shows where it would run. Null in the folder of the thread. */
  folder: z.string().nullable(),
});
export type MacAsk = z.infer<typeof macAsk>;

/** What became of such a call, as the model and the thread get it. */
export const macResult = macChange
  .omit({ kind: true })
  .extend({ tool: z.string(), text: z.string() });
export type MacResult = z.infer<typeof macResult>;
