import { tokenFor } from "../chatgpt/tokens.ts";

/** Codex runs this, and keeps what is printed to itself. Returns the exit code. */
export async function token(
  folder: string,
  turn: string | undefined,
  account: string | undefined,
  say: (line: string) => void,
): Promise<number> {
  const found = turn && account && (await tokenFor(folder, turn, account));
  if (found) {
    say(found);
  }
  return found ? 0 : 1;
}
