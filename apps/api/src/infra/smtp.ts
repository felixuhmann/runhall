import { createTransport } from "nodemailer";
import type { Mailer } from "../services/mail.ts";

const TIMEOUT = 10_000;

export function smtpMailer(options: { url: string; from: string }): Mailer {
  const transport = createTransport({
    url: options.url,
    connectionTimeout: TIMEOUT,
    greetingTimeout: TIMEOUT,
    socketTimeout: TIMEOUT,
  });
  return {
    send: async ({ to, subject, html, text }) => {
      await transport.sendMail({
        from: options.from,
        to: { name: "", address: to },
        subject,
        html,
        text,
      });
    },
  };
}
