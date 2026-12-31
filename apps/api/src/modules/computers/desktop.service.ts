import { driver as driverSchema, status } from "@company/computer";
import type { Driver } from "@company/computer";
import type { Desktop } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter, enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import type { HandBack } from "../../platform/queue.ts";
import { returned } from "../runs/requests.service.ts";
import { isNobody, sendTo } from "./computer.client.ts";
import type { Address } from "./computers.schemas.ts";

export interface Target {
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
      const thread = await records.threads.thread(conversationId);
      if (!thread) {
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
export type Screen = NonNullable<Awaited<ReturnType<typeof screenFor>>>;

async function awake(runtime: Runtime, screen: Address) {
  const answer = await sendTo(runtime, screen, "GET", "/status", {
    signal: AbortSignal.timeout(3000),
  });
  return isNobody(answer) ? null : status.parse(await answer.json());
}

const endOf = (driver: Driver) => new Date(Date.now() + driver.remainingMs + 1000);

/** The thread of the takeover, even when the person hands back from another thread. */
async function forTakeover(
  { database }: Runtime,
  workspaceId: string,
  driver: Driver,
  finish: (records: WorkspaceRecords, job: HandBack) => Promise<void>,
) {
  const { thread: conversationId, person: by, id } = driver;
  if (!conversationId) {
    return;
  }
  const reader = await database.threadReader(workspaceId, conversationId);
  if (reader) {
    await database.queue.ready();
    await enterAs(database, workspaceId, reader, ({ records }) =>
      finish(records, { kind: "hand_back", workspaceId, conversationId, by, id }),
    );
  }
}

async function handedBack(records: WorkspaceRecords, job: HandBack) {
  await records.tasks.removeCheck(job.id);
  await returned(records, job);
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
    const thread = await records.threads.thread(conversationId);
    return (
      thread &&
      records.computers.find({
        workspaceId,
        agentId: thread.agent.id,
        userId: "userId" in reader ? reader.userId : null,
      })
    );
  });
  const driver = screen?.port
    ? (await awake(runtime, { id: screen.id, port: screen.port }))?.driver
    : null;
  await database.queue.ready();
  await enterAs(database, workspaceId, reader, async ({ records }) => {
    if (!(await records.tasks.removeCheck(job.id))) {
      return;
    }
    if (driver) {
      await records.tasks.checkLater(job, endOf(driver));
    } else {
      await returned(records, job);
    }
  });
}

export async function changeDriver(
  runtime: Runtime,
  screen: Screen,
  actor: Actor,
  target: Target,
  action: "take" | "give",
) {
  // Hand-back can spend eight seconds on a navigation before it finishes a recording.
  const signal = AbortSignal.timeout(action === "give" ? 20_000 : 12_000);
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
  if (!answer.ok) {
    await answer.body?.cancel();
    return;
  }
  const driver = driverSchema.nullable().parse(await answer.json());
  if (driver) {
    await forTakeover(
      runtime,
      target.workspaceId,
      driver,
      action === "give"
        ? handedBack
        : (records, job) => records.tasks.checkLater(job, endOf(driver)),
    );
  }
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
  if (action !== "look" && !screen.canDrive) {
    throw new Problem("forbidden");
  }
  if (action !== "look") {
    await changeDriver(runtime, screen, actor, target, action);
  }
  const current = await awake(runtime, screen).catch(() => null);
  if (!current) {
    return { state: "asleep" };
  }
  const { driver, recording } = current;
  const isOwn = recording?.person === actor.id && recording.thread === target.conversationId;
  return {
    state: "awake",
    canDrive: screen.canDrive,
    isPublic: screen.isPublic,
    driver: driver && {
      name: driver.name,
      isYou: driver.person === actor.id,
      remainingMs: driver.remainingMs,
    },
    recording: isOwn
      ? {
          id: recording.id,
          milliseconds: recording.milliseconds,
          actions: recording.actions,
          isOver: recording.state === "ended",
        }
      : null,
  };
}
