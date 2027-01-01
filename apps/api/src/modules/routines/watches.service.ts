import { setTimeout as sleep } from "node:timers/promises";
import type { ChangeStart, When } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import type { Reader } from "../../database/actors.ts";
import { enter, enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { changesIn, contentsOf, isFailed, seenOf } from "../tools/changes.rules.ts";
import type { Contents } from "../tools/changes.rules.ts";
import { readFor } from "../tools/reading.service.ts";
import type { Answer, Reads } from "../tools/reading.service.ts";
import type { Watch } from "./watches.repository.ts";
import { changeStartsIn, startKey } from "./watches.rules.ts";

/** Long enough for a clock with seconds to show another time. */
const BETWEEN_MS = 1500;
/** Someone looks at the form while it saves. */
const FORM_WAITS_MS = 15_000;

type Asked = Pick<ChangeStart, "tool" | "input">;
/** The first look of a new start, and how people know its tool. */
export interface FirstLook {
  start: string;
  name: string;
  first: NonNullable<Watch["first"]>;
}
/** Why a tool cannot be watched. It says nothing that the tool showed. */
interface NoLook {
  tool: string;
  reason: string;
}
type Place = Pick<Reads, "workspaceId" | "agentId" | "reader" | "routineId">;
interface Wait {
  signal: AbortSignal;
  /** For each answer, in milliseconds. */
  within?: number;
}

interface Look {
  at: Date;
  answer: Extract<Answer, { kind: "read" }>;
  contents: Contents;
}

/** Looks twice with one tool. */
async function lookTwice(
  runtime: Runtime,
  place: Place,
  { tool, input }: Asked,
  { signal, within }: Wait,
): Promise<FirstLook | NoLook> {
  const look = async (): Promise<Look | NoLook> => {
    const at = new Date();
    const answer = await readFor(runtime, { ...place, tool, input }, signal, within);
    if (answer.kind === "not_read") {
      return { tool, reason: answer.reason };
    }
    const contents = contentsOf(answer.shown, new Date());
    if (!contents) {
      const reason = `${answer.name}. It shows too much to be compared. Ask it for less.`;
      return { tool, reason };
    }
    return isFailed(contents, null)
      ? { tool, reason: `${answer.name}. The server refused to answer.` }
      : { at, answer, contents };
  };
  const first = await look();
  if ("reason" in first) {
    return first;
  }
  await sleep(BETWEEN_MS, undefined, { signal });
  const second = await look();
  if ("reason" in second) {
    return second;
  }
  const { at, answer, contents } = second;
  if (changesIn(contents, seenOf(first.contents, null)).length > 0) {
    // Everyone in a shared thread can read this, and even the name of a field can be that of a customer.
    return {
      tool,
      reason: `${answer.name}. Two looks in a row differ, so it would start a run each time. Ask it for something that stays the same until something happens, or use a time. If something really came in just now, save it again.`,
    };
  }
  return {
    start: startKey({ tool, input }),
    name: answer.name,
    first: {
      server: answer.serverId ?? place.workspaceId,
      seen: seenOf(contents, null),
      seenAt: at,
    },
  };
}

/**
 * Looks at what a routine is about to watch and does not watch yet, before anything is saved. What is
 * there now counts as seen.
 */
export async function firstLooks(
  runtime: Runtime,
  place: Place,
  starts: Array<Asked>,
  wait: Wait,
): Promise<Array<FirstLook> | NoLook> {
  const { workspaceId, reader, routineId } = place;
  const known =
    routineId && starts.length > 0
      ? await enterAs(runtime.database, workspaceId, reader, ({ records }) =>
          records.watches.startsOf(routineId),
        )
      : [];
  const found = [];
  // One after the other, because they can be about the same server.
  for (const start of starts) {
    if (!known.includes(startKey(start))) {
      const look = await lookTwice(runtime, place, start, wait);
      if ("reason" in look) {
        return look;
      }
      found.push(look);
    }
  }
  return found;
}

/**
 * The same for someone who saves the form. `placeOf` says for which agent and with whose access its runs
 * read, or null when there is nothing to save.
 */
export async function firstLooksOf(
  runtime: Runtime,
  actor: Actor,
  workspaceId: string,
  { when, closing }: { when: Array<When>; closing: AbortSignal },
  placeOf: (records: WorkspaceRecords) => Promise<Omit<Place, "workspaceId"> | null>,
): Promise<Array<FirstLook> | NoLook> {
  const starts = changeStartsIn(when);
  if (starts.length === 0) {
    return [];
  }
  const place = await enter(runtime.database, { userId: actor.id, workspaceId }, ({ records }) =>
    placeOf(records),
  );
  return place
    ? firstLooks(runtime, { workspaceId, ...place }, starts, {
        signal: closing,
        within: FORM_WAITS_MS,
      })
    : [];
}

/** With whose access the runs of a routine read. */
export const readerOf = ({
  agentId,
  agentKind,
  privateTo,
}: {
  agentId: string;
  agentKind: string;
  privateTo: string | null;
}): Reader =>
  agentKind === "private" && privateTo !== null ? { userId: privateTo } : { agentId, privateTo };

/** With the names of their tools as people know them, or null when Runhall never looked with one. */
export function withToolNames(
  when: Array<When>,
  old: Array<When>,
  looks: Array<FirstLook>,
): Array<When> | null {
  const names = new Map([
    ...changeStartsIn(old).map((one) => [startKey(one), one.name] as const),
    ...looks.map(({ start, name }) => [start, name] as const),
  ]);
  const named = when.flatMap((one): Array<When> => {
    const name = one.on === "change" ? names.get(startKey(one)) : null;
    return one.on !== "change" ? [one] : name ? [{ ...one, name }] : [];
  });
  return named.length === when.length ? named : null;
}

/** The starts of a routine that wait for something new, as they are kept. */
export function watchesOf(
  when: Array<When>,
  old: Array<When>,
  looks: Array<FirstLook>,
): Array<Watch> {
  const before = new Map(changeStartsIn(old).map((one) => [startKey(one), one.every]));
  return changeStartsIn(when).map((one) => {
    const start = startKey(one);
    return {
      start,
      every: one.every,
      isShorter: one.every < (before.get(start) ?? 0),
      first: looks.find((look) => look.start === start)?.first ?? null,
    };
  });
}
