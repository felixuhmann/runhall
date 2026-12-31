import { randomUUID } from "node:crypto";
import { DEVICE_CLOSED, DEVICE_PING_SECONDS, fromDevice } from "@company/shared";
import type { FromDevice, ToDevice } from "@company/shared";
import { WebSocket } from "ws";
import type { Runtime } from "../../app/runtime.ts";
import { logFailure } from "../../platform/failure-log.ts";
import { withPictures } from "../runs/pictures.service.ts";
import { claimDevice, releaseDevice, saveReport, saveTurnUsage } from "./connection.service.ts";
import type { DeviceOfKey } from "./devices.service.ts";
import type { SentDraft } from "./turns.schemas.ts";

/** The runner connects again after this one. */
const RESTART = 1012;

/** How often this process looks for turns: often while it has one, and otherwise every second. */
const TICK_MS = 200;
const SECOND = 1000 / TICK_MS;

interface Held {
  connection: string;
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

/** What this process holds, by the ID of the connection. */
type AllHeld = Map<string, Held>;

function end(socket: WebSocket, code: number) {
  socket.close(code);
  // A computer that is gone never answers this.
  setTimeout(() => {
    socket.terminate();
  }, 1000).unref();
}

/**
 * Each computer connects again, to a process that works, and is offline until then. What it said
 * before, and `work` for it, comes to its end first.
 */
async function letGo(runtime: Runtime, held: AllHeld, ...work: Array<Promise<void> | undefined>) {
  const now = [...held.values()];
  held.clear();
  for (const { socket } of now) {
    end(socket, RESTART);
  }
  await Promise.all([...work, ...now.map(({ reading }) => reading)]);
  await Promise.all(
    now.map(({ connection, device }) => releaseDevice(runtime, device, connection)),
  );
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

/** Every way to lose a device ends here, whoever removed it and in whatever process. */
async function look({ database }: Runtime, held: AllHeld) {
  const now = [...held.values()];
  const asked = now.map(({ connection, device, hasAnswered }) => ({
    connection,
    deviceId: device.id,
    hasAnswered,
  }));
  for (const one of now) {
    one.hasAnswered = false;
  }
  const states = await database.devices.hold(asked);
  for (const one of now) {
    const { connection, socket, isAsked } = one;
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
async function tell({ database }: Runtime, held: AllHeld) {
  const news = await database.devices.turnNews(
    [...held.values()].flatMap(({ connection, device, turns }) =>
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
    // It can have gone while the pictures were read.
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

/** Does what one message of a computer asks for. A failure ends its connection. */
async function take(runtime: Runtime, one: Held, message: FromDevice) {
  const { connection, device, socket } = one;
  const { devices } = runtime.database;
  switch (message.type) {
    case "pong":
      return;
    case "resume":
      one.turns ??= new Map(message.turns.map(({ turnId, heard }) => [turnId, heard]));
      return;
    case "report":
      // When this fails, the next connection wakes the runs that wait.
      await saveReport(runtime, device, connection, message.harnesses);
      clearTimeout(one.patience);
      one.isAsked = false;
      return;
    case "part": {
      const { turnId, number } = message;
      const isOpen = await devices.addTurnPart(connection, message);
      if (!isOpen) {
        one.turns?.delete(turnId);
      }
      send(socket, isOpen ? { type: "ack", turnId, number } : { type: "stop", turnId });
      return;
    }
    case "usage":
      await saveTurnUsage(runtime, device, message.turnId, message.models);
      return;
    case "draft": {
      const newest = one.drafts.get(message.turnId) ?? message;
      one.drafts.delete(message.turnId);
      await devices.draftTurn(connection, newest);
    }
  }
}

/** Takes a message after those before it. Of the drafts that wait, only the newest is saved. */
function hear(runtime: Runtime, held: AllHeld, one: Held, message: FromDevice) {
  one.hasAnswered = true;
  if (message.type === "draft") {
    const isWaiting = one.drafts.has(message.turnId);
    one.drafts.set(message.turnId, message);
    if (isWaiting) {
      return;
    }
  }
  one.reading = one.reading
    .then(() => (held.has(one.connection) ? take(runtime, one, message) : undefined))
    .catch((error: unknown) => {
      logFailure("Reading from a device failed", error);
      end(one.socket, RESTART);
    });
}

/** Why a connection cannot count for its device, as the code that closes it, or null. */
async function refusal(runtime: Runtime, device: DeviceOfKey, connection: string) {
  try {
    return (await claimDevice(runtime, device, connection)) ? null : DEVICE_CLOSED.gone;
  } catch (error) {
    logFailure("Connecting a device failed", error);
    return RESTART;
  }
}

/**
 * The connections that this process has with computers. The database says which one counts for a
 * device, so any number of processes can do this.
 */
export function deviceSockets(runtime: Runtime) {
  const held: AllHeld = new Map();
  let ticks = 0;
  let looking: Promise<void> | undefined;
  let telling: Promise<void> | undefined;
  let stopped: Promise<void> | undefined;

  const failed = (what: string) => (error: unknown) => {
    logFailure(what, error);
    // Nobody waits for it, so that this process can take new connections meanwhile.
    void letGo(runtime, held);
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
      looking = look(runtime, held)
        .catch(failed("Looking after the connections of devices failed"))
        .finally(() => {
          looking = undefined;
        });
    }
    if (!telling && all.some(({ turns }) => turns !== null && (isSecond || turns.size > 0))) {
      telling = tell(runtime, held)
        .catch(failed("Bringing turns to devices failed"))
        .finally(() => {
          telling = undefined;
        });
    }
  }, TICK_MS);

  return {
    /** Takes over a connection whose key was right a moment ago. */
    async hold(device: DeviceOfKey, socket: WebSocket) {
      const connection = randomUUID();
      socket.on("error", () => {
        socket.terminate();
      });
      const patience = setTimeout(() => {
        end(socket, RESTART);
      }, runtime.limits.report).unref();
      socket.on("close", () => {
        clearTimeout(patience);
        if (held.delete(connection)) {
          void releaseDevice(runtime, device, connection);
        }
      });
      socket.on("message", (data: Buffer, isBinary) => {
        const one = held.get(connection);
        if (!one) {
          return;
        }
        const message = isBinary ? undefined : read(data.toString());
        if (message) {
          hear(runtime, held, one, message);
        } else {
          socket.terminate();
        }
      });
      const refused = await refusal(runtime, device, connection);
      if (refused !== null) {
        end(socket, refused);
        return;
      }
      if (stopped || socket.readyState !== WebSocket.OPEN) {
        end(socket, RESTART);
        await releaseDevice(runtime, device, connection);
        return;
      }
      held.set(connection, {
        connection,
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
      clearInterval(timer);
      stopped ??= letGo(runtime, held, looking, telling);
      return stopped;
    },
  };
}
