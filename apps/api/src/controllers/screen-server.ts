import type { WebSocketServerLike } from "@hono/node-server";
import { SOCKET_MESSAGE_LIMIT } from "@company/shared";
import { WebSocketServer } from "ws";

export function screenServer(): WebSocketServerLike {
  // @ts-expect-error Hono's optional properties exclude undefined, unlike the ws adapter it wraps.
  return new WebSocketServer({ noServer: true, maxPayload: SOCKET_MESSAGE_LIMIT });
}
