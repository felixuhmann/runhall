import { instantOf, shownIn, threadTitle } from "@company/shared";
import type { OrganizeInput, Thread } from "@company/shared";
import { z } from "zod";
import { isProblem } from "../../../platform/problem.ts";
import { prepared, refusal } from "../../tools/plan.ts";
import { workOf, writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { peopleCalled } from "../../workspaces/people-by-name.rules.ts";
import type { Organized } from "../threads.schemas.ts";
import { checkSettles, organize, peopleOf } from "../threads.service.ts";
import { NO_THREAD } from "../threads.text.ts";

const input = z.object({
  threadId: z.uuid().toLowerCase().optional(),
  action: z.enum(["rename", "snooze", "wake", "settle", "reopen", "assign"]),
  title: threadTitle.optional(),
  until: z.string().optional(),
  person: z.string().optional(),
});
type Input = z.output<typeof input>;

const listed = new Intl.ListFormat("en", { type: "conjunction" });

/** Who is meant by a name, or why that is not clear. */
async function personCalled({ records }: Call, conversationId: string, given = "") {
  const people = await peopleOf(records, conversationId);
  const found = peopleCalled(people, given);
  const [person] = found;
  return person && found.length === 1
    ? person
    : `Not assigned: ${found.length > 1 ? `several people are called “${given}”` : `nobody called “${given}” can open this thread`}. It can go to ${listed.format(people.map(({ name }) => name))}.`;
}

interface Planned {
  changeOf: (thread: Thread) => OrganizeInput;
  /** What will be new, as lines of a card. */
  lines: Array<{ name: string; value: string }>;
  /** Everyone it names. */
  people: Array<string>;
}

/** What the tool asks for as a change, or a sentence about what is missing. */
async function planned(
  call: Call,
  { id: conversationId, owners }: Pick<Thread, "id" | "owners">,
  { action, title, until, person }: Input,
  { personId, timeZone }: { personId: string; timeZone: string },
): Promise<Planned | string> {
  const only = (changeOf: Planned["changeOf"]) => ({ changeOf, lines: [], people: [] });
  switch (action) {
    case "rename":
      return title === undefined
        ? "Not renamed: title is missing."
        : {
            changeOf: (thread) => ({ action, title, base: thread.title }),
            lines: [{ name: "New name", value: title || "None" }],
            people: [],
          };
    case "snooze": {
      const end = instantOf(until ?? "", timeZone)?.toISOString();
      if (!end) {
        return "Not snoozed: write until like 2027-01-04T09:00, as the clocks of the person show it.";
      }
      return Date.parse(end) <= Date.now()
        ? "Not snoozed: that time has passed."
        : {
            changeOf: ({ revision: base }) => ({ action, until: end, base }),
            lines: [{ name: "Until", value: `${shownIn(end, timeZone)}, ${timeZone}` }],
            people: [],
          };
    }
    case "settle":
      return (await call.records.events.hasNewWords(conversationId, {
        conversationId: call.job.conversationId,
        step: call.step,
      }))
        ? "Not settled: a person wrote in it after your last look. Ask whether it is done."
        : only(({ revision: base }) => ({ action, base }));
    case "wake":
    case "reopen":
      return only(({ revision: base }) => ({ action: "wake", base }));
    case "assign": {
      const found = await personCalled(call, conversationId, person);
      if (typeof found === "string") {
        return found;
      }
      const { userId, name } = found;
      const before = owners.filter((one) => one.userId === personId && one.userId !== userId);
      return {
        changeOf: () => ({ action, userId }),
        lines: [
          { name: "New owner", value: name },
          ...before.map((one) => ({ name: "Instead of", value: one.name })),
        ],
        people: [userId, ...before.map((one) => one.userId)],
      };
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
      const agents = error.agents ?? [];
      return `Not settled: ${listed.format(agents)} ${agents.length === 1 ? "is" : "are"} still working on it.`;
    }
    case "invalid":
      return "Not assigned: only a thread that several people share has owners to choose.";
    default:
      throw error;
  }
}

/**
 * What a call would do now, and a way to do it. A string says why it would do nothing. A thread
 * other than its own is locked here, after the rule, because the call has the workspace for itself.
 */
async function prepare(call: Call, given: Input): Promise<Approvable | string> {
  const { records, job, run: own, agentId } = call;
  const conversationId = given.threadId ?? job.conversationId;
  const { personId } = await workOf(call);
  const { timeZone } = await records.members.clockOf(personId);
  const isElsewhere = conversationId !== job.conversationId;
  const run = isElsewhere ? await records.runs.hold(conversationId) : own;
  const thread = await records.threads.find(personId, conversationId);
  if (!run || !thread) {
    return NO_THREAD;
  }
  const about = ({ title, question }: Pick<Thread, "title" | "question">, words: string) =>
    isElsewhere ? `“${title ?? question}”: ${words}` : words;
  try {
    const plan = await planned(call, thread, given, { personId, timeZone });
    if (typeof plan === "string") {
      return plan;
    }
    if (given.action === "settle") {
      await checkSettles(records, conversationId, run, own.id);
    }
    return {
      title: titles[given.action],
      content: {
        kind: "fields",
        fields: [{ name: "Thread", value: thread.title ?? thread.question }, ...plan.lines],
      },
      plan: { ids: plan.people },
      run: async () => {
        try {
          const organizer = { actorId: agentId, userId: personId, ownRunId: own.id };
          const changed = await organize(records, organizer, conversationId, run, plan.changeOf);
          const text = about(changed, became(changed, given.action, timeZone));
          const output: Organized = { text, isDone: true };
          return { output, isDone: true };
        } catch (error) {
          return refusal(whyNot(error));
        }
      },
    };
  } catch (error) {
    return whyNot(error);
  }
}

export const organizeTools = {
  organize_thread: writes({
    setting: {
      title: "Organize threads",
      about: "Renames, snoozes, settles, reopens and assigns threads.",
    },
    // The call already holds its own thread. Alone in the workspace, it can take a second one
    // while the agent there reaches for this one.
    exclusive: ({ threadId }) => threadId !== undefined,
    description:
      "Renames, snoozes, wakes, settles, reopens or assigns a thread for everyone in it. Use it only when a person asks. Leave out threadId for this thread. title is the new name, and an empty one takes the name away. until is a local time such as 2027-01-04T09:00, in the time zone of the person you work for. person is the name of the new owner. Settling this thread takes effect when your reply ends, and a new message cancels it. A thread where an agent still works, a request is open or a person wrote something you have not seen cannot be settled, and the result says so.",
    input,
    ...prepared(prepare),
  }),
};
