import { Problem } from "./problem.ts";

export interface Message {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send: (message: Message) => Promise<void>;
}

/**
 * Keeps a name someone typed from adding lines, headers or links to a message. Mail apps turn bare
 * domains into links too, so a space follows every dot, slash and colon.
 */
export const plain = (value: string) =>
  value.replaceAll(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").replaceAll(/[.:/@](?=\S)/gu, "$& ");

export async function deliver(mailer: Mailer, message: Message): Promise<void> {
  try {
    await mailer.send(message);
  } catch (error) {
    throw new Problem("mail_failed", { cause: error });
  }
}
