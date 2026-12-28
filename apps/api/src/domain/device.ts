import { createHash, randomInt } from "node:crypto";

/** Without 0, O, 1 and I, which look alike on a screen. */
const LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/** Such as K7PM-4XQD. */
export function newCode(): string {
  const letters = Array.from({ length: 8 }, () => LETTERS.charAt(randomInt(LETTERS.length)));
  return letters.slice(0, 4).join("") + "-" + letters.slice(4).join("");
}

/** A code counts for its own request only. People may type it in small letters or without the dash. */
export const hashCode = (requestId: string, code: string) =>
  createHash("sha256")
    .update(requestId + code.toUpperCase().replaceAll(/[^A-Z0-9]/gu, ""))
    .digest("hex");
