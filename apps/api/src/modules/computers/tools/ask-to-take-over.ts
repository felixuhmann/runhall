import { z } from "zod";
import { asks } from "../../tools/tool.ts";
import { onComputer } from "../host.service.ts";

export const askToTakeOver = asks({
  offered: onComputer,
  description:
    "Asks a person to use the browser to sign in, enter a code or solve a captcha. Explain what you need, never ask for credentials in the chat. End your answer. Runhall tells you when control returns.",
  input: z.object({ reason: z.string().trim().min(1).max(1000) }),
  card: async (_, { reason }) => ({ title: reason, content: { kind: "takeover" } }),
});
