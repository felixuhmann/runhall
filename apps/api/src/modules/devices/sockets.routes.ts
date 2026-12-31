import { randomUUID } from "node:crypto";
import { DEVICE_CLOSED, DEVICE_PING_SECONDS, fromDevice } from "@company/shared";
import type { FromDevice, ToDevice } from "@company/shared";
import { WebSocket } from "ws";
import type { Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import { logFailure } from "../../platform/failure-log.ts";
import { isProblem } from "../../platform/problem.ts";
import { withPictures } from "../runs/pictures.service.ts";
import type { DeviceOfKey } from "./devices.repository.ts";
import type { SentDraft } from "./turns.schemas.ts";

/** The runner connects again after this one. */
const RESTART = 1012;

/** How often this process looks for turns: often while it has one, and otherwise every second. */
const TICK_MS = 200;
const SECOND = 1000 / TICK_MS;

interface Held {
  device: DeviceOfKey;
  socket: WebSocket;
  hasAnswered: boolean;
  /** It was asked to report again and has not done so. */
  isAsked: boolean;
  /**
   * The turns that the computer has, and the number of the last result that went down in each. Null
   * until it said which.
   */
  turns: Map<string, number> | null;
  /** Ends it unless it says in time what it offers, because it gets no work before that. */
  patience: NodeJS.Timeout;
  /** Its messages, one after the other. */
  reading: Promise<void>;
  /** The newest draft of each turn that waits to be saved. */
  drafts: Map<string, SentDraft>;
}

function end(socket: WebSocket, code: number) {
  socket.close(code);
  // A computer that is gone never answers this.
  setTimeout(() => {
    socket.terminate();
  }, 1000).unref();
}

const send = (socket: WebSocket, message: ToDevice) => {
  socket.send(JSON.stringify(message));
};

function read(data: string) {
  try {
    return fromDevice.safeParse(JSON.parse(data)).data;
  } catch {
    return undefined;
  }
}

/**
 * The connections that this process has with computers. The database says which one counts for a
 * device, so any number of processes can do this.
 */
export function deviceSockets({ database, limits }: Runtime) {
  const held = new Map<string, Held>();
  let ticks = 0;
  let looking: Promise<void> | undefined;
  let telling: Promise<void> | undefined;
  let stopped: Promise<unknown> | undefined;

  const release = ({ workspaceId, userId, id }: DeviceOfKey, connection: string) =>
    database
      .inWorkspace({ workspaceId, userId }, ({ devices }) => devices.release(id, connection))
      .catch((error: unknown) => {
        logFailure("Releasing the connection of a device failed", error);
      });

  /** Every way to lose a device ends here, whoever removed it and in whatever process. */
  async function look() {
    const now = [...held];
    const asked = now.map(([connection, { device, hasAnswered }]) => ({
      connection,
      deviceId: device.id,
      hasAnswered,
    }));
    for (const [, one] of now) {
      one.hasAnswered = false;
    }
    const states = await database.devices.hold(asked);
    for (const [connection, one] of now) {
      const { socket, isAsked } = one;
      const state = states.get(connection) ?? "gone";
      one.isAsked = state === "asked";
      if (state === "asked") {
        if (!isAsked) {
          send(socket, { type: "report" });
        }
      } else if (state !== "held") {
        held.delete(connection);
        end(socket, state === "expired" ? RESTART : DEVICE_CLOSED[state]);
      }
    }
  }

  /** Brings turns and results to the computers, and says which turns are over. */
  async function tell() {
    const news = await database.devices.turnNews(
      [...held].flatMap(([connection, { device, turns }]) =>
        turns
          ? [
              {
                connection,
                workspaceId: device.workspaceId,
                deviceId: device.id,
                turns: [...turns].map(([turnId, heard]) => ({ turnId, heard })),
              },
            ]
          : [],
      ),
    );
    for (const { connection, message: saved } of news) {
      const device = held.get(connection)?.device;
      const message = device && (await withPictures({ database }, device, saved));
      const one = held.get(connection);
      if (one?.turns && message) {
        const { turnId } = saved;
        if (saved.type === "stop") {
          one.turns.delete(turnId);
        } else {
          one.turns.set(turnId, "number" in saved ? saved.number : 0);
        }
        send(one.socket, message);
      }
    }
  }

  async function take(connection: string, one: Held, message: FromDevice) {
    const { device, socket } = one;
    switch (message.type) {
      case "pong":
        return;
      case "resume":
        one.turns ??= new Map(message.turns.map(({ turnId, heard }) => [turnId, heard]));
        return;
      case "report": {
        const { workspaceId, userId, id } = device;
        await database.queue.ready();
        // A failure ends the connection, so that the next one wakes them.
        await enter(database, { workspaceId, userId, lock: "shared" }, async ({ records }) => {
          if (await records.devices.report(id, connection, message.harnesses)) {
            await records.runs.wakeWaiting(id);
          }
        });
        clearTimeout(one.patience);
        one.isAsked = false;
        return;
      }
      case "part": {
        const { turnId, number } = message;
        const isOpen = await database.devices.addTurnPart(connection, message);
        if (!isOpen) {
          one.turns?.delete(turnId);
        }
        send(socket, isOpen ? { type: "ack", turnId, number } : { type: "stop", turnId });
        return;
      }
      case "usage": {
        const { workspaceId, userId, id } = device;
        const { turnId, models } = message;
        // It only counts, so its turn and the connection go on without it.
        await database
          .inWorkspace({ workspaceId, userId }, ({ planUsage }) =>
            planUsage.save({ userId, deviceId: id }, turnId, models),
          )
          .catch((error: unknown) => {
            logFailure("Saving what a turn used failed", error);
          });
        return;
      }
      case "draft": {
        const newest = one.drafts.get(message.turnId) ?? message;
        one.drafts.delete(message.turnId);
        await database.devices.draftTurn(connection, newest);
      }
    }
  }

  /** Each computer connects again, to a process that works. */
  const letGo = (what: string) => (error: unknown) => {
    logFailure(what, error);
    for (const { socket } of held.values()) {
      end(socket, RESTART);
    }
    held.clear();
  };

  const timer = setInterval(() => {
    const all = [...held.values()];
    ticks += 1;
    if (ticks % (DEVICE_PING_SECONDS * SECOND) === 0) {
      for (const { socket } of all) {
        send(socket, { type: "ping" });
      }
    }
    const isSecond = ticks % SECOND === 0;
    if (isSecond && !looking && all.length > 0) {
      looking = look()
        .catch(letGo("Looking after the connections of devices failed"))
        .finally(() => {
          looking = undefined;
        });
    }
    if (!telling && all.some(({ turns }) => turns !== null && (isSecond || turns.size > 0))) {
      telling = tell()
        .catch(letGo("Bringing turns to devices failed"))
        .finally(() => {
          telling = undefined;
        });
    }
  }, TICK_MS);

  return {
    /** Takes over a connection whose key was right a moment ago. */
    async hold(device: DeviceOfKey, socket: WebSocket) {
      const connection = randomUUID();
      const { workspaceId, userId, id } = device;
      socket.on("error", () => {
        socket.terminate();
      });
      const patience = setTimeout(() => {
        end(socket, RESTART);
      }, limits.report).unref();
      socket.on("close", () => {
        clearTimeout(patience);
        if (held.delete(connection)) {
          void release(device, connection);
        }
      });
      socket.on("message", (data: Buffer, isBinary) => {
        const one = held.get(connection);
        if (!one) {
          return;
        }
        const message = isBinary ? undefined : read(data.toString());
        if (!message) {
          socket.terminate();
          return;
        }
        one.hasAnswered = true;
        if (message.type === "draft") {
          const isWaiting = one.drafts.has(message.turnId);
          one.drafts.set(message.turnId, message);
          if (isWaiting) {
            return;
          }
        }
        one.reading = one.reading
          .then(() => (held.has(connection) ? take(connection, one, message) : undefined))
          .catch((error: unknown) => {
            logFailure("Reading from a device failed", error);
            end(socket, RESTART);
          });
      });
      try {
        const isClaimed = await enter(database, { workspaceId, userId }, ({ records }) =>
          records.devices.claim(id, connection),
        );
        if (!isClaimed) {
          end(socket, DEVICE_CLOSED.gone);
          return;
        }
      } catch (error) {
        if (isProblem(error) && error.code === "not_found") {
          end(socket, DEVICE_CLOSED.gone);
          return;
        }
        logFailure("Connecting a device failed", error);
        end(socket, RESTART);
        return;
      }
      if (stopped || socket.readyState !== WebSocket.OPEN) {
        end(socket, RESTART);
        await release(device, connection);
        return;
      }
      held.set(connection, {
        device,
        socket,
        hasAnswered: false,
        isAsked: false,
        turns: null,
        patience,
        reading: Promise.resolve(),
        drafts: new Map(),
      });
      send(socket, { type: "ping" });
    },

    /** Its devices are offline at once, until they have found another process. */
    stop: () => {
      stopped ??= (async () => {
        clearInterval(timer);
        const now = [...held];
        held.clear();
        for (const [, { socket }] of now) {
          end(socket, RESTART);
        }
        await Promise.all([looking, telling, ...now.map(([, { reading }]) => reading)]);
        await Promise.all(now.map(([connection, { device }]) => release(device, connection)));
      })();
      return stopped;
    },
  };
}
