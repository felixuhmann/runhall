import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { viewerQuery } from "../contract.ts";
import { acceptViewer } from "../desktop/viewers.ts";
import { isAsleep, requestBegins, requestEnds } from "../lifecycle.ts";
import { hasKey } from "./key.ts";

/** Lets a viewer in at `/viewers`, which is the only WebSocket here. */
export function onUpgrade(request: IncomingMessage, connection: Duplex, head: Buffer) {
  connection.on("error", () => connection.destroy());
  const { pathname, searchParams } = new URL(request.url ?? "", "http://computer");
  const { data } = viewerQuery.safeParse(Object.fromEntries(searchParams));
  if (
    request.headers.origin !== undefined ||
    !hasKey(request.headers.authorization) ||
    pathname !== "/viewers" ||
    !data ||
    isAsleep()
  ) {
    connection.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
    return;
  }
  requestBegins();
  acceptViewer(data, request, connection, head)
    .catch((error: unknown) => {
      console.error(error);
      connection.destroy();
    })
    .finally(requestEnds);
}
