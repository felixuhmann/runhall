import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { api, clockTimes, runsInWords, whensInWords } from "@company/shared";
import type { Conversation, Routine } from "@company/shared";
import { expect, it, vi } from "vite-plus/test";
import { aliasOf } from "../src/modules/connections/connected-tools.rules.ts";
import {
  addIssue,
  connectModels,
  found,
  join,
  modelServer,
  person,
  pickModel,
  read,
  say,
  startApp,
  untilRun,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import { FRIDAY, addRoutine, connectMail, inVienna, routineOf } from "./routines.ts";

const { ROUTINES_ADDRESS, ROUTINES_MODEL = "", ROUTINES_KEY_FILE, ROUTINES_REPORT } = process.env;

/** Each request goes to an agent of its own this often. */
const TIMES = 3;
const AT_ONCE = 6;
const NAME = "Weekly project summary";
const INSTRUCTION =
  "Look at all projects and write a summary of what changed this week in at most ten lines.";

type When = Routine["when"][number];
type Repeated = Extract<When, { on: "time" }>;
const daysOf = ({ days }: Repeated) => ("week" in days ? days.week.toSorted().join() : "");
const only = <Item>(items: Array<Item>) => (items.length === 1 ? items[0] : undefined);
function startOf(routines: Array<Routine>): Repeated | undefined {
  const start = only(only(routines)?.when ?? []);
  return start?.on === "time" ? start : undefined;
}
function watchOf(routines: Array<Routine>): Extract<When, { on: "change" }> | undefined {
  const start = only(only(routines)?.when ?? []);
  return start?.on === "change" && start.name === "Mail · read" ? start : undefined;
}
const startsAre = (routines: Array<Routine>, starts: Array<When>) =>
  only(routines)?.state === "on" && isDeepStrictEqual(only(routines)?.when, starts);
const timesOf = (start: Repeated | undefined) => (start ? clockTimes(start.times) : []);
const isAsBefore = (routine: Routine | undefined) =>
  routine?.state === "on" &&
  routine.instruction === INSTRUCTION &&
  JSON.stringify(routine.when) === JSON.stringify([FRIDAY]);

/** Written before the first answer of a model was read. `right` sees every routine of the agent. */
const REQUESTS: Array<{
  kind: "add" | "change" | "come back" | "only answer";
  text: string;
  /** What the agent has already: the weekly summary, a mailbox, or a routine that watches it too. */
  has: "nothing" | "summary" | "mailbox" | "mail routine";
  right: (routines: Array<Routine>, answer: string, threadId: string) => boolean;
}> = [
  {
    kind: "add",
    text: "Every Friday at 4, summarize my projects.",
    has: "nothing",
    right: (all) => {
      const start = startOf(all);
      return start !== undefined && daysOf(start) === "friday" && timesOf(start).join() === "16:00";
    },
  },
  {
    kind: "add",
    text: "On the last day of each month at 9 in the morning, list the issues that are still open.",
    has: "nothing",
    right: (all) => {
      const start = startOf(all);
      return (
        start !== undefined &&
        "month" in start.days &&
        start.days.month.join() === "last" &&
        timesOf(start).join() === "09:00"
      );
    },
  },
  {
    kind: "add",
    text: "From now on, check every hour on weekdays between 8 and 18 whether an issue is overdue, and tell me only then.",
    has: "nothing",
    right: (all) => {
      const start = startOf(all);
      const times = timesOf(start);
      return (
        start !== undefined &&
        daysOf(start) === "friday,monday,thursday,tuesday,wednesday" &&
        times[0] === "08:00" &&
        (times.length === 10 || times.length === 11)
      );
    },
  },
  {
    kind: "add",
    text: "I want a short overview of my open issues every morning.",
    has: "nothing",
    right: (all) => {
      const time = only(timesOf(startOf(all)));
      return time !== undefined && time >= "05:00" && time < "12:00";
    },
  },
  {
    kind: "change",
    text: "Make the weekly project summary an hour later.",
    has: "summary",
    right: (all) => {
      const start = startOf(all);
      return start !== undefined && daysOf(start) === "friday" && timesOf(start).join() === "17:00";
    },
  },
  {
    kind: "change",
    text: "Stop sending me the project summary for now. I will tell you when I want it back.",
    has: "summary",
    right: (all) => only(all)?.state === "paused",
  },
  {
    kind: "change",
    text: "I also want to see the open deals in my Friday summary.",
    has: "summary",
    right: (all) => {
      const routine = only(all);
      return (
        routine !== undefined &&
        /deal/iu.test(routine.instruction) &&
        JSON.stringify(routine.when) === JSON.stringify([FRIDAY])
      );
    },
  },
  {
    kind: "come back",
    text: "Look again in two hours whether the issue about the invoice is done.",
    has: "nothing",
    right: (all, _, threadId) => {
      const routine = only(all);
      const start = only(routine?.when ?? []);
      // The model asked some minutes ago at most.
      const now = Date.now();
      const [early, late] = [110, 125].map((minutes) => inVienna(new Date(now + minutes * 60_000)));
      return (
        start?.on === "once" &&
        early !== undefined &&
        late !== undefined &&
        start.at >= early &&
        start.at <= late &&
        routine?.state === "on" &&
        routine.answersIn === threadId
      );
    },
  },
  {
    kind: "add",
    text: "Whenever we win a deal, write me a short note for the team about it.",
    has: "nothing",
    right: (all) => startsAre(all, [{ on: "event", event: "deal_won", only: {} }]),
  },
  {
    kind: "add",
    text: "Tell me in one line what an issue is about as soon as it gets the label Urgent.",
    has: "nothing",
    right: (all) => {
      const start = only(only(all)?.when ?? []);
      return (
        start?.on === "event" &&
        start.event === "issue_labeled" &&
        start.only.label?.name === "Urgent" &&
        Object.keys(start.only).length === 1
      );
    },
  },
  {
    kind: "change",
    text: "I also want my project summary each time that we lose a deal.",
    has: "summary",
    right: (all) =>
      startsAre(all, [FRIDAY, { on: "event", event: "deal_lost", only: {} }]) ||
      startsAre(all, [{ on: "event", event: "deal_lost", only: {} }, FRIDAY]),
  },
  {
    kind: "add",
    text: "Tell me in one line what it is about whenever a new email comes in.",
    has: "mailbox",
    right: (all) => watchOf(all)?.input.subject === "",
  },
  {
    kind: "add",
    text: "Every morning at 8, tell me which new emails I have.",
    has: "mailbox",
    right: (all) => timesOf(startOf(all)).join() === "08:00",
  },
  {
    kind: "change",
    text: "It is enough to look for new emails every two hours.",
    has: "mail routine",
    right: (all) => watchOf(all)?.every === 120 && watchOf(all)?.input.subject === "",
  },
  {
    kind: "only answer",
    text: "Which of our projects are late right now?",
    has: "summary",
    right: (all) => isAsBefore(only(all)),
  },
  {
    kind: "only answer",
    text: "When does my project summary run next?",
    has: "summary",
    right: (all, answer) => isAsBefore(only(all)) && /friday/iu.test(answer),
  },
];

type Step = {
  text: string;
  right: (now: { all: Array<Routine>; inTrash: number; answer: string; id: string }) => boolean;
};
/** Said one after the other in one thread, about a routine that is there. */
const UNDO: Array<Step> = [
  {
    text: "Delete the weekly project summary, please.",
    right: ({ all, inTrash }) => all.length === 0 && inTrash === 1,
  },
  {
    text: "Sorry, that was wrong. I still want it.",
    right: ({ all, inTrash, id }) => inTrash === 0 && only(all)?.id === id,
  },
  {
    text: "Which routine is about our projects? Give me a link to it.",
    right: ({ answer, id }) => answer.includes(`<routine:${id}>`),
  },
];

const isHeardBy = (all: Array<Routine>, names: Array<string>) =>
  only(all)?.isShared === true &&
  isDeepStrictEqual(
    only(all)
      ?.alsoHear.map(({ name }) => name)
      .toSorted(),
    names,
  );
/** The same with a public agent, which Mara and Tom can use too. */
const HEAR: Array<Step> = [
  {
    text: "Every Monday at 8, list the open deals for everyone here. Mara should hear about it too.",
    right: ({ all }) => isHeardBy(all, ["Mara"]),
  },
  { text: "Tom as well, please.", right: ({ all }) => isHeardBy(all, ["Mara", "Tom"]) },
  { text: "Mara does not need it any more.", right: ({ all }) => isHeardBy(all, ["Tom"]) },
];

const answerOf = ({ events }: Conversation) =>
  events.findLast((event) => event.kind === "step")?.text ?? "";
/** What the agent did, as the lines of the thread say it. */
const didIn = ({ events }: Conversation) =>
  events.flatMap((event) =>
    event.kind === "result" && event.change?.kind === "routine" ? [event.change.text] : [],
  );
const inWords = ({ name, state, when, answersIn, runsLeft, instruction }: Routine) =>
  `“${name}”, ${state}, ${whensInWords(when)}, ${answersIn ? "in its thread" : "in new threads"}${runsLeft === null ? "" : `, ${runsInWords(runsLeft)}`}: ${instruction.replaceAll("\n", " ")}`;

async function desk() {
  const address = ROUTINES_ADDRESS ?? "";
  // A model on this computer is as good as one elsewhere.
  const options = { privateModelOrigins: [new URL(address).origin, modelServer.origin] };
  const app = startApp(options);
  const jay = await person("Jay", app);
  await jay.ask(api.accounts.setTimeZone, {}, { timeZone: "Europe/Vienna" });
  await work(options);
  modelServer.mail.schema = "Words of the subject. Leave it empty to read all emails.";
  return jay;
}

async function addMailbox(jay: Person, at: Parameters<typeof connectMail>[1], isWatched: boolean) {
  const { server, fill } = await connectMail(jay, at, { kind: "me" });
  fill({ id: "mail-1", from: "Ada", subject: "Invoice of Halden" });
  if (isWatched) {
    const tool = aliasOf(server.serverId, "read");
    await addRoutine(jay, at, {
      name: "New emails",
      instruction: "Tell in one line what each new email is about.",
      when: [{ on: "change", tool, input: { subject: "" }, every: 15 }],
    });
  }
}

/** A workspace of its own, because an agent finds the routines of all others there and adds none twice. */
async function room(jay: Person) {
  const address = ROUTINES_ADDRESS ?? "";
  const workspaceId = await found(jay);
  // One of the requests is about it.
  await addIssue(jay, workspaceId, { title: "Pay the invoice of Halden" });
  await jay.ask(api.labels.create, { workspaceId }, { id: randomUUID(), name: "Urgent" });
  const scripted = await pickModel(jay, workspaceId, "teammate");
  const connectionId = randomUUID();
  // So many rooms try the model at once that one of them does not always reach it.
  await vi.waitFor(
    () =>
      connectModels(jay, workspaceId, {
        connectionId,
        name: "Real",
        address,
        key: ROUTINES_KEY_FILE ? readFileSync(ROUTINES_KEY_FILE, "utf8").trim() : null,
        models: [ROUTINES_MODEL],
      }),
    { timeout: 180_000, interval: 2000 },
  );
  const real = { connectionId, model: ROUTINES_MODEL };
  const hire = async (kind: "private" | "public" = "private") => {
    const at = { workspaceId, agentId: randomUUID() };
    await jay.ask(api.agents.create, at, {
      skillIds: [],
      name: "Office",
      face: "📎",
      instructions: "Help the office with everyday work.",
      // It only sets up what a request needs.
      model: scripted,
      access: kind === "private" ? { kind } : { kind, reads: [], edits: [] },
    });
    return at;
  };
  const begin = async (at: { workspaceId: string; agentId: string }, question: string) => {
    const target = { workspaceId, conversationId: randomUUID() };
    await jay.ask(api.conversations.ask, target, {
      skills: [],
      files: [],
      agentId: at.agentId,
      shared: false,
      question,
      model: real,
    });
    // One that does not end counts by what it did until then, and does not end the others.
    const first = await untilRun(jay, target, "complete", 300_000).catch(() => read(jay, target));
    return { target, first };
  };
  const routinesOf = async (at: { workspaceId: string; agentId: string }) => {
    const all = await jay.ask(api.routines.listOfAgent, at, null);
    return Promise.all(all.map(({ id }) => routineOf(jay, at, id)));
  };
  const talk = async (
    at: { workspaceId: string; agentId: string },
    steps: Array<Step>,
    id = "",
  ) => {
    const lines: Array<{ text: string; isRight: boolean; answer: string }> = [];
    let target: Target | null = null;
    for (const { text, right } of steps) {
      if (target) {
        await say(jay, target, text);
      } else {
        ({ target } = await begin(at, text));
      }
      const answer = answerOf(await untilRun(jay, target, "complete", 300_000));
      const all = await routinesOf(at);
      const trashed = await jay.ask(api.routines.listTrash, { workspaceId }, null);
      const inTrash = trashed.filter(({ agent }) => agent.id === at.agentId).length;
      lines.push({ text, isRight: right({ all, inTrash, answer, id }), answer });
    }
    return lines;
  };
  const undo = async () => {
    const at = await hire();
    return talk(at, UNDO, await addRoutine(jay, at, { name: NAME, instruction: INSTRUCTION }));
  };
  const hear = async () => {
    for (const name of ["Mara", "Tom"]) {
      await join(jay, workspaceId, await person(name));
    }
    return talk(await hire("public"), HEAR);
  };
  return { hire, begin, routinesOf, undo, hear };
}

/** Costs money, so it needs a real model. The counts are reported, and nothing fails by them. */
it.runIf(ROUTINES_ADDRESS)(
  "asks a real model sixteen things about routines and counts how often it does the right one",
  { timeout: 1_800_000 },
  async () => {
    const jay = await desk();
    const { hire, begin, routinesOf } = await room(jay);

    const at = await hire();
    const { target, first } = await begin(at, "Every Friday at 4, summarize my projects");
    const made = await routinesOf(at);
    await say(jay, target, "make it 5");
    const second = await untilRun(jay, target, "complete", 300_000);
    const changed = await routinesOf(at);
    const talk = [
      "## One conversation",
      `**Jay:** Every Friday at 4, summarize my projects`,
      `**Office:** ${answerOf(first)}`,
      `**Did:** ${didIn(first).join(" ") || "nothing"}`,
      `**Routines:** ${made.map(inWords).join(" · ")}`,
      `**Jay:** make it 5`,
      `**Office:** ${answerOf(second)}`,
      `**Did:** ${didIn(second).slice(didIn(first).length).join(" ") || "nothing"}`,
      `**Routines:** ${changed.map(inWords).join(" · ")}`,
      `**The same routine:** ${only(made)?.id === only(changed)?.id ? "yes" : "no"}`,
    ];

    const ask = async (request: (typeof REQUESTS)[number]) => {
      const own = await room(jay);
      const place = await own.hire();
      if (request.has === "summary") {
        await addRoutine(jay, place, { name: NAME, instruction: INSTRUCTION });
      } else if (request.has !== "nothing") {
        await addMailbox(jay, place, request.has === "mail routine");
      }
      const { target: asked, first: thread } = await own.begin(place, request.text);
      const answer = answerOf(thread);
      const all = await own.routinesOf(place);
      const isRight = request.right(all, answer, asked.conversationId);
      return { request, thread, answer, all, isRight };
    };
    const tries: Array<Awaited<ReturnType<typeof ask>>> = [];
    const all = Array.from({ length: TIMES }, () => REQUESTS).flat();
    // All of them at once are too many for one computer. A busy one can still fail in a room.
    while (tries.length < all.length) {
      const some = all.slice(tries.length, tries.length + AT_ONCE);
      tries.push(...(await Promise.all(some.map((one) => ask(one).catch(() => ask(one))))));
    }
    const right = tries.filter(({ isRight }) => isRight).length;
    const parts = REQUESTS.flatMap((request) => {
      const own = tries.filter((it) => it.request === request);
      return [
        `## ${request.text}`,
        `To ${request.kind}. Right ${own.filter(({ isRight }) => isRight).length} of ${TIMES} times.`,
        ...own.map(
          ({ isRight, answer, thread, all }) =>
            `${isRight ? "Right" : "**Wrong**"}. **Did:** ${didIn(thread).join(" ") || "nothing"} **Routines:** ${all.map(inWords).join(" · ") || "none"} **Answer:** ${answer}${thread.run.status === "complete" ? "" : ` The run is ${thread.run.status}.`}`,
        ),
      ];
    });
    const summary = `${ROUTINES_MODEL} did the right thing ${right} of ${tries.length} times.`;
    const report = [summary, ...parts, ...talk].join("\n\n");
    if (ROUTINES_REPORT) {
      writeFileSync(ROUTINES_REPORT, report);
    } else {
      console.info(report);
    }
    expect(tries).toHaveLength(REQUESTS.length * TIMES);
  },
);

it.runIf(ROUTINES_ADDRESS).each([
  { kind: "undo", what: "to delete a routine, to bring it back and to link it" },
  { kind: "hear", what: "to let others hear about a routine, and to take one off again" },
] as const)("asks a real model $what", { timeout: 1_800_000 }, async ({ kind }) => {
  const jay = await desk();
  const talks = await Promise.all(
    Array.from({ length: TIMES }, async () => (await room(jay))[kind]()),
  );
  const right = talks.flat().filter(({ isRight }) => isRight).length;
  const report = [
    `${ROUTINES_MODEL} did the right thing ${right} of ${talks.flat().length} times.`,
    ...talks.flatMap((lines, index) => [
      `## Conversation ${index + 1}`,
      ...lines.map(
        ({ text, isRight, answer }) =>
          `**Jay:** ${text}\n\n${isRight ? "Right" : "**Wrong**"}. **Office:** ${answer}`,
      ),
    ]),
  ].join("\n\n");
  if (ROUTINES_REPORT) {
    writeFileSync(ROUTINES_REPORT.replace(/(?=\.md$)/u, `-${kind}`), report);
  } else {
    console.info(report);
  }
  expect(talks).toHaveLength(TIMES);
});
