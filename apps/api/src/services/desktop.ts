import { status } from "@company/computer";
import type { Driver } from "@company/computer";
import type { Desktop } from "@company/shared";
import { WebSocket } from "ws";
import { computerKey } from "../domain/computer.ts";
import type { HandBack } from "../repositories/queue.ts";
import type { Address } from "./computer-client.ts";
import { isNobody, sendTo } from "./computer-client.ts";
import { returned } from "./requests.ts";
import { enter, enterAs } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

interface Target {
  workspaceId: string;
  conversationId: string;
}

/** Thread visibility is checked by the same row policy as the conversation. A card
 * visible in a parent thread alone never gives access to a child's computer. */
export function screenFor(runtime: Runtime, actor: Actor, { workspaceId, conversationId }: Target) {
  return enter(
    runtime.database,
    { workspaceId, userId: actor.id, lock: "shared" },
    async ({ records }) => {
      const thread = await records.runs.thread(conversationId);
      if (!thread?.agent) {
        throw new Problem("not_found");
      }
      const agentId = thread.agent.id;
      const agent = await records.agents.find(agentId);
      if (!agent) {
        throw new Problem("not_found");
      }
      const isPublic = agent.kind === "public";
      const row = await records.computers.find({
        workspaceId,
        agentId,
        userId: isPublic ? null : actor.id,
      });
      if (!runtime.computers || !row?.port || row.problem === "lost") {
        return null;
      }
      return { id: row.id, port: row.port, isPublic, canDrive: agent.canUse };
    },
  );
}
type Screen = NonNullable<Awaited<ReturnType<typeof screenFor>>>;

async function awake(runtime: Runtime, screen: Address) {
  const answer = await sendTo(runtime, screen, "GET", "/status", {
    signal: AbortSignal.timeout(3000),
  });
  return isNobody(answer) ? null : status.parse(await answer.json());
}

const endOf = (driver: Driver) => new Date(Math.max(Date.now(), Date.parse(driver.until)) + 1000);

/** Only the control server names the thread somebody took over in. Handing back in a
 * different thread of the same computer still answers the original card. */
async function taken(runtime: Runtime, workspaceId: string, driver: Driver, given: boolean) {
  if (!driver.thread) {
    return;
  }
  const job: HandBack = {
    kind: "hand_back",
    workspaceId,
    conversationId: driver.thread,
    by: driver.person,
    since: driver.since,
  };
  const { database } = runtime;
  const reader = await database.threadReader(workspaceId, job.conversationId);
  if (!reader) {
    return;
  }
  await database.queue.ready();
  await enterAs(database, workspaceId, reader, async ({ records }) => {
    if (given) {
      await returned(records, job);
    } else if ((await records.requests.takeovers(job)).length) {
      await records.requests.checkLater(job, endOf(driver));
    }
  });
}

/** A laptop can disappear. Only the computer knows whether input has extended the deadline.
 * A failed status request retries the job, without answering on an unknown result. */
export async function checkHandBack(runtime: Runtime, job: HandBack) {
  const { database } = runtime;
  const { workspaceId, conversationId } = job;
  const reader = await database.threadReader(workspaceId, conversationId);
  if (!reader) {
    return;
  }
  const screen = await enterAs(database, workspaceId, reader, async ({ records }) => {
    const [card] = await records.requests.takeovers(job);
    if (!card) {
      return;
    }
    return records.computers.find({
      workspaceId,
      agentId: card.agentId,
      userId: "userId" in reader ? reader.userId : null,
    });
  });
  if (screen === undefined) {
    return;
  }
  const until = screen?.port
    ? (await awake(runtime, { id: screen.id, port: screen.port }))?.driver
    : null;
  await database.queue.ready();
  await enterAs(database, workspaceId, reader, ({ records }) =>
    until ? records.requests.checkLater(job, endOf(until)) : returned(records, job),
  );
}

export async function desktopFor(
  runtime: Runtime,
  actor: Actor,
  target: Target,
  action: "look" | "take" | "give",
): Promise<Desktop> {
  const screen = await screenFor(runtime, actor, target);
  if (!runtime.computers) {
    return { state: "unavailable" };
  }
  if (!screen) {
    return { state: "asleep" };
  }
  if (action !== "look") {
    if (!screen.canDrive) {
      throw new Problem("forbidden");
    }
    const previous = action === "give" ? (await awake(runtime, screen))?.driver : null;
    const signal = AbortSignal.timeout(12_000);
    const answer = await (
      action === "take"
        ? sendTo(runtime, screen, "PUT", "/driver", {
            signal,
            json: { person: actor.id, name: actor.name, thread: target.conversationId },
          })
        : sendTo(runtime, screen, "DELETE", "/driver?person=" + actor.id, { signal })
    ).catch(() => null);
    if (!answer || isNobody(answer) || (!answer.ok && answer.status !== 409)) {
      throw new Problem("server_unavailable");
    }
    await answer.body?.cancel();
    if (answer.ok && previous?.person === actor.id) {
      await taken(runtime, target.workspaceId, previous, true);
    }
  }
  const current = await awake(runtime, screen).catch(() => null);
  if (!current) {
    return { state: "asleep" };
  }
  const { driver } = current;
  if (action === "take" && driver?.person === actor.id) {
    await taken(runtime, target.workspaceId, driver, false);
  }
  return {
    state: "awake",
    canDrive: screen.canDrive,
    isPublic: screen.isPublic,
    driver: driver && { name: driver.name, isYou: driver.person === actor.id, until: driver.until },
  };
}

export function relay(
  runtime: Runtime,
  actor: Actor,
  target: Target,
  screen: Screen,
  client: WebSocket,
  signedIn: () => Promise<boolean>,
  closing: AbortSignal,
) {
  const access = screen.canDrive ? "act" : "watch";
  const query = new URLSearchParams({ person: actor.id, access });
  const computer = new WebSocket("ws://127.0.0.1:" + screen.port + "/viewers?" + query.toString(), {
    headers: { authorization: "Bearer " + computerKey(runtime.encryptionSecret, screen.id) },
    handshakeTimeout: 10_000,
    perMessageDeflate: false,
  });
  const close = () => {
    clearInterval(timer);
    closing.removeEventListener("abort", close);
    computer.terminate();
    client.terminate();
  };
  let checking = false;
  let alive = true;
  let seconds = 0;
  async function check() {
    if (checking) {
      return;
    }
    checking = true;
    const next = (await signedIn()) && (await screenFor(runtime, actor, target));
    if (
      !next ||
      next.id !== screen.id ||
      next.port !== screen.port ||
      next.canDrive !== screen.canDrive
    ) {
      close();
    }
    checking = false;
  }
  // The computer can ping this server but not the laptop at the other end.
  const timer = setInterval(() => {
    if (++seconds % 20 === 0) {
      if (!alive) {
        return close();
      }
      alive = false;
      client.ping();
    }
    check().catch(close);
  }, 1000);
  client.on("pong", () => {
    alive = true;
  });
  for (const [from, to] of [
    [client, computer],
    [computer, client],
  ] as const) {
    from.on("error", close);
    from.on("close", close);
    from.on("message", (data, binary) => {
      if (!binary || to.readyState !== WebSocket.OPEN || to.bufferedAmount > 8 * 1024 * 1024) {
        return close();
      }
      to.send(data, { binary: true });
    });
  }
  closing.addEventListener("abort", close, { once: true });
  if (closing.aborted) {
    close();
  }
}
