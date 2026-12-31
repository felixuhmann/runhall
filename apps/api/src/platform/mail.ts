import type { ReactElement } from "react";
import { render, toPlainText } from "react-email";
import { Problem } from "./problem.ts";

export interface Email {
  subject: string;
  body: ReactElement;
}

interface Message {
  to: string;
  subject: string;
  html: string;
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

export async function deliver(mailer: Mailer, to: string, { subject, body }: Email): Promise<void> {
  const html = await render(body);
  try {
    await mailer.send({ to, subject, html, text: toPlainText(html) });
  } catch (error) {
    throw new Problem("mail_failed", { cause: error });
  }
}
