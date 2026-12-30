import { createHash, timingSafeEqual } from "node:crypto";
import { settings } from "../settings.ts";

const digest = (value: string) => createHash("sha256").update(value).digest();
const expected = digest("Bearer " + settings.COMPUTER_KEY);
/** Whether a request carries the key of this computer in its `Authorization` header. */
export const hasKey = (header: string | undefined) =>
  timingSafeEqual(digest(header ?? ""), expected);
