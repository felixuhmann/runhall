import type { IncomingMessage } from "node:http";
import { connect } from "node:net";
import type { Duplex } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createWebSocketStream, WebSocketServer } from "ws";
import type { WebSocket } from "ws";
import { startDesktop, VNC_SOCKET } from "./desktop.ts";
import { startBrowser } from "../browser/browser.ts";
import type { Viewer } from "../contract.ts";
import { currentDriver, hasInput, keepDriving } from "../takeover/driver.ts";
import { filterInput } from "./rfb.ts";

const sockets = new WebSocketServer({ noServer: true, maxPayload: 300_000 });
/** Who watches through which connection. */
const viewers = new Map<WebSocket, Viewer>();

const canDrive = (viewer: Viewer, person: string) =>
  viewer.access === "act" && viewer.person === person;

export const viewerCount = () => viewers.size;

/** Nobody else sees what a driver types. */
export function closeOtherViewers(driver: string) {
  for (const [socket, viewer] of viewers) {
    if (!canDrive(viewer, driver)) {
      socket.close(1008, "taken_over");
    }
  }
}

export async function acceptViewer(
  viewer: Viewer,
  request: IncomingMessage,
  connection: Duplex,
  head: Buffer,
) {
  await startDesktop();
  startBrowser().catch(console.error);
  const driver = currentDriver();
  if (driver && !canDrive(viewer, driver.person)) {
    connection.end("HTTP/1.1 409 Conflict\r\nConnection: close\r\n\r\n");
    return;
  }
  sockets.handleUpgrade(request, connection, head, (socket) => {
    viewers.set(socket, viewer);
    socket.on("close", () => viewers.delete(socket));
    relay(socket, viewer).catch(() => socket.terminate());
  });
}

async function relay(socket: WebSocket, { person, access }: Viewer) {
  // A laptop can go away without closing the socket. A dead viewer must not keep the computer awake.
  let answered = true;
  socket.on("pong", () => {
    answered = true;
  });
  const alive = setInterval(() => {
    if (!answered) {
      socket.terminate();
      return;
    }
    answered = false;
    socket.ping();
  }, 25_000);
  const pass = filterInput(() => access === "act" && hasInput(person), keepDriving);
  const filter = async function* filter(sent: AsyncIterable<Buffer>) {
    for await (const data of sent) {
      yield pass(data);
    }
  };
  const viewer = createWebSocketStream(socket);
  const screen = connect(VNC_SOCKET);
  try {
    await Promise.all([pipeline(viewer, filter, screen), pipeline(screen, viewer)]);
  } finally {
    clearInterval(alive);
  }
}
