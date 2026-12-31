import { upgradeWebSocket } from "@hono/node-server";
import type { Context } from "hono";
import { WebSocket } from "ws";
import { z } from "zod";
import { Problem } from "../platform/problem.ts";
import type { AppEnv } from "./handler.ts";

/** For what stays open longer than the check at its start. */
export async function isSignedIn({ req, var: { runtime } }: Context<AppEnv, string>) {
  const session = await runtime.auth.getSession({
    headers: req.raw.headers,
    query: { disableRefresh: true },
  });
  return session !== null;
}

/** Whoever asks without wanting a socket finds nothing here. */
export async function openSocket(c: Context<AppEnv, string>, hold: (socket: WebSocket) => void) {
  const answer = await upgradeWebSocket(() => ({
    onOpen: (_, socket) => {
      hold(z.instanceof(WebSocket).parse(socket.raw));
    },
  }))(c, () => Promise.resolve());
  if (!answer) {
    throw new Problem("not_found");
  }
  return answer;
}
