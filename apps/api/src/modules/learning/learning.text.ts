import type { z } from "zod";
import { ended } from "../tools/wording.text.ts";

/** For the model, which has to send what is right. */
export const refuse = ({ issues: [issue] }: z.ZodError) =>
  `${issue?.path[0]?.toString() ?? "reason"}: ${ended(issue?.message ?? "This is not right")} Nothing changed.`;
