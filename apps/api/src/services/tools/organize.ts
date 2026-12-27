import { threadTitle } from "@company/shared";
import type { OrganizeInput, Thread } from "@company/shared";
import { z } from "zod";
import { instantOf, shownIn } from "../../domain/thread.ts";
import { isProblem } from "../problem.ts";
import { checkSettles, organize, peopleOf } from "../threads.ts";
import { writes } from "./tool.ts";
import type { Approvable, Call, Outcome } from "./tool.ts";

const input = z.object({
  threadId: z.uuid().toLowerCase().optional(),
  action: z.enum(["rename", "snooze", "wake", "settle", "reopen", "assign"]),
  title: threadTitle.optional(),
  until: z.string().optional(),
  person: z.string().optional(),
});
type Input = z.output<typeof input>;

const listed = new Intl.ListFormat("en", { type: "conjunction" });

const isCalled = (name: string, wanted: string) =>
  name.toLowerCase() === wanted || name.toLowerCase().split(/\s+/u)[0] === wanted;

/** Who is meant by a name, or why that is not clear. */
async function personCalled({ records }: Call, conversationId: string, given = "") {
  const people = await peopleOf(records, conversationId);
  const wanted = given.trim().toLowerCase();
  const exact = people.filter(({ name }) => name.toLowerCase() === wanted);
  const found = exact.length > 0 ? exact : people.filter(({ name }) => isCalled(name, wanted));
  const [person] = found;
  return person && found.length === 1
    ? person
    : `Not assigned: ${found.length > 1 ? `several people are called “${given}”` : `nobody called “${given}” can open this thread`}. It can go to ${listed.format(people.map(({ name }) => name))}.`;
}

/** What a change goes by. */
type Seen = Pick<Thread, "title" | "revision" | "owners">;

/** What the tool asks for as a change, or a sentence about what is missing. */
async function changeFrom(
  call: Call,
  conversationId: string,
  { action, title, until, person }: Input,
  timeZone: string,
): Promise<((thread: Seen) => OrganizeInput) | string> {
  switch (action) {
    case "rename":
      return title === undefined
        ? "Not renamed: title is missing."
        : (thread) => ({ action, title, base: thread.title });
    case "snooze": {
      const end = instantOf(until ?? "", timeZone);
      if (!end) {
        return "Not snoozed: write until like 2027-01-04T09:00, as the clocks of the person show it.";
      }
      return end.getTime() <= Date.now()
        ? "Not snoozed: that time has passed."
        : ({ revision: base }) => ({ action, until: end.toISOString(), base });
    }
    case "settle":
      return ({ revision: base }) => ({ action, base });
    case "wake":
    case "reopen":
      return ({ revision: base }) => ({ action: "wake", base });
    case "assign": {
      const found = await personCalled(call, conversationId, person);
      return typeof found === "string" ? found : () => ({ action, userId: found.userId });
    }
  }
}

function became({ title, place, owners }: Thread, action: Input["action"], timeZone: string) {
  if (action === "rename") {
    return title ? `Renamed to “${title}”.` : "It has no title of its own now.";
  }
  if (action === "assign") {
    return `Owners now: ${listed.format(owners.map(({ name }) => name))}.`;
  }
  if (place.kind === "snoozed") {
    return `Snoozed until ${shownIn(place.until, timeZone)}, ${timeZone}.`;
  }
  if (place.kind === "settled") {
    return "Settled.";
  }
  return action === "settle"
    ? "It settles when this reply ends. A new message before that cancels it."
    : "Active again.";
}

const titles = {
  rename: "Rename a thread",
  snooze: "Snooze a thread",
  wake: "Wake a thread",
  settle: "Settle a thread",
  reopen: "Reopen a thread",
  assign: "Assign a thread",
} as const satisfies Record<Input["action"], string>;

/** What will be new, as lines of the card. The other actions say all in their name. */
async function newOf({ records, run }: Call, thread: Seen, change: OrganizeInput, zone: string) {
  switch (change.action) {
    case "rename":
      return [{ name: "New name", value: change.title || "None" }];
    case "snooze":
      return [{ name: "Until", value: `${shownIn(change.until, zone)}, ${zone}` }];
    case "assign": {
      const names = await records.runs.names([change.userId]);
      const before = thread.owners.find(({ userId }) => userId === run.forId);
      return [
        { name: "New owner", value: names.get(change.userId) ?? "" },
        ...(before && before.userId !== change.userId
          ? [{ name: "Instead of", value: before.name }]
          : []),
      ];
    }
    default:
      return [];
  }
}

/** Why a change was refused, in words for the model. */
function whyNot(error: unknown): string {
  if (!isProblem(error)) {
    throw error;
  }
  switch (error.code) {
    case "request_open": {
      const cards = (error.requests ?? []).map((title) => `“${title}”`);
      return `Not settled: ${listed.format(cards)} still ${cards.length === 1 ? "waits" : "wait"} for the answer of a person.`;
    }
    case "still_working": {
      const agents = error.agents ?? ["Ask"];
      return `Not settled: ${listed.format(agents)} ${agents.length === 1 ? "is" : "are"} still working on it.`;
    }
    case "invalid":
      return "Not assigned: only a thread that several people share has owners to choose.";
    default:
      throw error;
  }
}

const refused = (output: string): Outcome => ({ output, isDone: false });

/**
 * What a call would do now, and a way to do it. A string says why it would do nothing. It acts on
 * the thread as it is then, because nobody waits in front of an older one.
 */
async function prepare(call: Call, given: Input): Promise<Approvable | string> {
  const { records, job, run: own, agentId } = call;
  const conversationId = given.threadId ?? job.conversationId;
  const timeZone = (await records.runs.agentOf(job.runId))?.timeZone;
  const thread = await records.threads.find(own.forId, conversationId);
  if (!thread || !timeZone) {
    return "There is no thread with this ID.";
  }
  const isElsewhere = conversationId !== job.conversationId;
  const about = ({ title, question }: Pick<Thread, "title" | "question">, words: string) =>
    isElsewhere ? `“${title ?? question}”: ${words}` : words;
  try {
    const changeOf = await changeFrom(call, conversationId, given, timeZone);
    if (typeof changeOf === "string") {
      return changeOf;
    }
    if (given.action === "settle") {
      const run = isElsewhere ? await records.runs.hold(conversationId) : own;
      await checkSettles(records, conversationId, run ?? own, own.id);
    }
    return {
      title: titles[given.action],
      content: {
        kind: "fields",
        fields: [
          { name: "Thread", value: thread.title ?? thread.question },
          ...(await newOf(call, thread, changeOf(thread), timeZone)),
        ],
      },
      run: async () => {
        try {
          const organizer = { actorId: agentId, userId: own.forId, ownRunId: own.id };
          const changed = await organize(records, organizer, conversationId, changeOf);
          const output = about(changed, became(changed, given.action, timeZone));
          return { output, isDone: true };
        } catch (error) {
          return refused(whyNot(error));
        }
      },
    };
  } catch (error) {
    return whyNot(error);
  }
}

export const organizeTools = {
  organize_thread: writes({
    offered: ({ agentId }) => agentId !== null,
    setting: {
      title: "Organize threads",
      about: "Renames, snoozes, settles, reopens and assigns threads.",
    },
    // The call already holds its own thread. Alone in the workspace, it can take a second one
    // while the agent there reaches for this one.
    exclusive: ({ threadId }) => threadId !== undefined,
    description:
      "Renames, snoozes, wakes, settles, reopens or assigns a thread for everyone in it. Use it only when a person asks. Leave out threadId for this thread. title is the new name, and an empty one takes the name away. until is a local time such as 2027-01-04T09:00, in the time zone of the person you work for. person is the name of the new owner. Settling this thread takes effect when your reply ends, and a new message cancels it. A thread where an agent still works or a request is open cannot be settled, and the result says which.",
    input,
    card: prepare,
    run: async (call, given) => {
      const prepared = await prepare(call, given);
      return typeof prepared === "string" ? refused(prepared) : prepared.run();
    },
  }),
};
