import type { Change, CommandOutcome, Conversation } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { mergeConversation, mergeResponse } from "./merge.ts";
import { nameFor, latestAnswer, messagesOf, writerIn } from "./messages.ts";
import { activityOf, interruptionOf } from "./thread-text.ts";
import { turnsOf } from "./turns.ts";
import { changeName, commandName, troubleOf } from "./work-text.ts";
import { attachedIn, summaryOf, withoutOldLooks } from "./work.ts";

const mira = "aaaaaaaa-6f0c-4d0e-9d3b-0a4a3c1f7e11";
const jay = "bbbbbbbb-6f0c-4d0e-9d3b-0a4a3c1f7e11";
const question = {
  position: 1,
  kind: "question" as const,
  for: null,
  delegateTo: null,
  text: "Why?",
  files: [],
  by: mira,
  skills: [],
};
const search = { kind: "search" as const, query: "launch", found: 1, inSales: 0 };
type Draft = NonNullable<Conversation["run"]["draft"]>;
const step = (position: number, reply: Partial<Pick<Draft, "text" | "lookups">>) => ({
  position,
  kind: "step" as const,
  text: "",
  lookups: [],
  ...reply,
});
const first: Conversation["run"] = {
  id: "11111111-6f0c-4d0e-9d3b-0a4a3c1f7e11",
  status: "running",
  claim: 1,
  waitsForDevice: false,
  reason: null,
  draft: null,
  used: null,
};
const second = { ...first, id: "22222222-6f0c-4d0e-9d3b-0a4a3c1f7e11" };
const conversation = (
  events: Conversation["events"],
  run: Partial<Conversation["run"]> = {},
): Conversation => ({
  id: "4d1c5a4e-6f0c-4d0e-9d3b-0a4a3c1f7e11",
  agent: {
    id: "5e2d1c4a-6f0c-4d0e-9d3b-0a4a3c1f7e11",
    name: "Helper",
    face: "🤖",
    kind: "private",
  },
  tasks: [],
  requests: [],
  shared: false,
  names: {},
  model: null,
  device: null,
  events,
  earlier: [],
  isLookingBack: false,
  run: { ...first, ...run },
});
const threadOf = (it: Conversation) => turnsOf(it)[0];

describe("merging an update", () => {
  const steps = [step(2, { lookups: [search] }), step(3, { text: "Done" })];

  it("keeps every event once and in order, whichever arrives first", () => {
    const all = conversation([question, ...steps]);
    const old = conversation([question]);
    const news = conversation(steps);
    expect(mergeConversation(undefined, all)).toEqual(all);
    expect(mergeConversation(old, news)).toEqual(all);
    expect(mergeConversation(news, old)).toEqual(all);
    expect(mergeConversation(all, news)).toEqual(all);
  });

  it("keeps the names of everyone who wrote, because an update names only its own authors", () => {
    const old = { ...conversation([question]), shared: true, names: { [mira]: "Mira" } };
    const news = { ...conversation(steps), shared: true, names: { [jay]: "Jay" } };
    expect(mergeConversation(old, news)).toMatchObject({
      shared: true,
      names: { [mira]: "Mira", [jay]: "Jay" },
    });
  });

  it("leaves a run that is under way to its stream, because a response can be late", () => {
    const draft = { text: "", lookups: [], doing: "retrying" as const, command: null };
    const streamed = conversation([question], { draft });
    const late = conversation([question, ...steps]);
    expect(mergeResponse(streamed, late)).toEqual({ ...late, run: streamed.run });
    const paused = conversation([question], { status: "paused", reason: "model_failed" });
    expect(mergeResponse(paused, late)).toEqual(late);
    expect(mergeResponse(undefined, late)).toEqual(late);
  });

  it("never goes back to a run that has ended", () => {
    const ended = conversation([question, ...steps], { status: "complete" });
    const followed = {
      ...conversation([question, ...steps, { ...question, position: 4 }]),
      earlier: [ended.run],
      run: second,
    };
    const late = conversation([question]);
    expect(mergeConversation(followed, late)).toEqual(followed);
    expect(mergeResponse(followed, late)).toEqual(followed);
    expect(mergeResponse(late, followed)).toEqual(followed);
    expect(mergeResponse(ended, late)).toEqual(ended);
    expect(mergeResponse(late, ended)).toEqual(ended);
    // The stream leaves out earlier runs that have not changed.
    const news = conversation([step(5, {})], { ...second, draft: null });
    expect(mergeConversation(followed, news)).toMatchObject({ earlier: [ended.run], run: second });
  });
});

describe("a thread", () => {
  const looked = step(2, { lookups: [search] });

  it("shows the last step of a complete run as the answer", () => {
    const events = [question, looked, step(3, { text: "Because." })];
    expect(threadOf(conversation(events, { status: "complete" }))).toMatchObject({
      question: "Why?",
      entries: [looked],
      answer: "Because.",
      partial: undefined,
    });
  });

  it("shows text without a tool call as an answer in progress", () => {
    const run = { draft: { text: "Bec", lookups: [], doing: null, command: null } };
    expect(threadOf(conversation([question, looked], run))).toMatchObject({
      entries: [looked],
      partial: "Bec",
    });
  });

  it("shows a step in progress below the finished ones", () => {
    const draft = {
      text: "Let me look.",
      lookups: [{ ...search, found: null }],
      doing: null,
      command: null,
    };
    const thread = threadOf(conversation([question, looked], { draft }));
    expect(thread?.entries).toEqual([looked, { ...draft, kind: "step" }]);
    expect(thread?.partial).toBeUndefined();
  });

  it("shows what was learned with its question, and who took it back later on", () => {
    const change = { of: "settings" as const, nameBefore: "Office", from: 1, to: 2 };
    const lesson = (position: number) => ({
      position,
      kind: "learned" as const,
      name: "Office",
      reason: "Asked",
      change,
    });
    const answer = step(4, { text: "Because." });
    const undone = { position: 8, kind: "undone" as const, lesson: 3, by: jay };
    // The second one came from a look back, after the answer.
    const events = [question, looked, lesson(3), answer, lesson(5)];
    const later = [{ ...question, position: 6 }, step(7, { text: "Fine." }), undone];
    const [one, two] = turnsOf({
      ...conversation([...events, ...later], { id: second.id, status: "complete" }),
      earlier: [{ ...first, status: "complete" }],
    });
    expect(one).toMatchObject({ entries: [looked], answer: "Because." });
    expect(one?.learned).toEqual([
      { ...lesson(3), undoneBy: jay },
      { ...lesson(5), undoneBy: null },
    ]);
    expect(two).toMatchObject({ entries: [], answer: "Fine.", learned: [] });
  });

  it("keeps each question with its own steps and answer", () => {
    const events = [
      question,
      looked,
      step(3, { text: "Because." }),
      {
        position: 4,
        kind: "question" as const,
        for: null,
        delegateTo: null,
        text: "Who decided?",
        by: mira,
        files: [],
        skills: [],
      },
      step(5, { lookups: [search] }),
      { position: 6, kind: "stopped" as const, change: null, text: "It was" },
      {
        position: 7,
        kind: "question" as const,
        for: null,
        delegateTo: null,
        text: "Well?",
        by: mira,
        files: [],
        skills: [],
      },
    ];
    const complete = { ...first, status: "complete" as const };
    const stopped = { ...second, status: "stopped" as const };
    const latest = { ...first, id: "33333333-6f0c-4d0e-9d3b-0a4a3c1f7e11" };
    expect(
      turnsOf({ ...conversation(events), earlier: [complete, stopped], run: latest }),
    ).toMatchObject([
      { run: complete, question: "Why?", entries: [looked], answer: "Because." },
      { run: stopped, question: "Who decided?", answer: undefined, partial: "It was" },
      { run: latest, question: "Well?", entries: [], answer: undefined, partial: undefined },
    ]);
  });

  it("keeps what Stop cut off", () => {
    const stopped = { position: 3, kind: "stopped" as const, change: null, text: "Bec" };
    expect(
      threadOf(conversation([question, looked, stopped], { status: "stopped" })),
    ).toMatchObject({ answer: undefined, partial: "Bec" });
  });
});

describe("a long thread", () => {
  const message = {
    position: 3,
    kind: "message" as const,
    for: null,
    delegateTo: null,
    skills: [],
    text: "Only this year",
    files: [],
    by: mira,
  };
  const summary = { position: 5, kind: "summary" as const, text: "So far", upTo: 4 };
  const steps = [2, 4, 6].map((position) => step(position, { lookups: [search] }));
  const [one, two, three] = steps;
  const events = [question, ...steps, message, summary].toSorted((a, b) => a.position - b.position);

  it("shows messages in their place, and how many steps a summary stands for", () => {
    expect(threadOf(conversation(events))?.entries).toEqual([
      one,
      message,
      two,
      { kind: "summary", text: "So far", count: 2 },
      three,
    ]);
  });

  it("shows the answer of the last step before the limit, until the run goes on", () => {
    const answered = [...events, step(7, { text: "Mostly." })];
    const paused = { status: "paused", reason: "too_many_steps" } as const;
    expect(threadOf(conversation(answered, paused))?.answer).toBe("Mostly.");
    expect(threadOf(conversation(answered))?.answer).toBeUndefined();
    expect(threadOf(conversation(answered))?.entries.at(-1)).toMatchObject({ text: "Mostly." });
  });

  it("names the call that was repeated", () => {
    const run = { ...first, status: "paused", reason: "repeated_call" } as const;
    const [turn] = turnsOf(conversation(events, run));
    expect(turn && interruptionOf(turn)?.text).toBe(
      "It did the same thing 20 times in a row. Searching for “launch”. What it found so far stays here.",
    );
  });

  it("names the provider without a budget left, and offers the way around it", () => {
    const [turn] = turnsOf(
      conversation([question], {
        status: "paused",
        reason: { kind: "budget_used_up", provider: "Hosted" },
      }),
    );
    expect(turn && interruptionOf(turn)?.text).toMatch(
      /^Hosted has used its budget for this month\. .* If another provider is available, you can pick one of its models\./u,
    );
  });

  it("offers no other model when the person has no budget left", () => {
    const [turn] = turnsOf(
      conversation([question], {
        status: "paused",
        reason: { kind: "weekly_budget_used_up", person: "Sam" },
      }),
    );
    expect(turn && interruptionOf(turn)?.text).toMatch(/^Sam has used .* on Monday\.$/u);
  });
});

const at = (draft: Omit<Draft, "doing"> | null, doing: Draft["doing"] = null) =>
  activityOf(conversation([], { draft: draft && { ...draft, doing } }).run);

const empty = { text: "", lookups: [], command: null };

describe("the activity", () => {
  it("names what happens now and stays the same while text arrives", () => {
    expect(at(null)).toBe("Thinking");
    expect(at({ ...empty, lookups: [{ ...search, found: null }] })).toBe("Searching for “launch”");
    for (const text of ["Bec", "Because"]) {
      expect(at({ ...empty, text })).toBe("Writing the answer");
    }
  });

  it("names the report that it reads by its period and owner", () => {
    const report = { kind: "report" as const, filter: ["This quarter", "Jay"], isDone: false };
    expect(at({ ...empty, lookups: [report] })).toBe(
      "Reading the sales report · This quarter, Jay",
    );
  });

  it("says when the model does not answer and when earlier steps are summarized", () => {
    expect(at(empty, "retrying")).toBe("The model is not answering. Trying again");
    expect(at(empty, "summarizing")).toBe("Summarizing earlier steps");
  });

  it("names a command by its first line, or says that its computer waits for another", () => {
    const running = { id: "2-1", command: "make test\nmake", output: "", isWaiting: false };
    expect(at({ ...empty, command: running })).toBe("Running make test…");
    expect(at({ ...empty, command: { ...running, isWaiting: true } })).toBe(
      "Waiting until another computer is asleep",
    );
  });
});

const ran = (position: number, id: string, outcome: CommandOutcome) => ({
  position,
  kind: "result" as const,
  change: { kind: "command" as const, id, command: "make", outcome },
});
const nameOf = (outcome: CommandOutcome, command = "make") =>
  changeName({ kind: "command", id: "2-1", command, outcome }, null, "Forma Studio");

const messages = (events: Parameters<typeof conversation>[0], run = {}) =>
  messagesOf(turnsOf(conversation(events, run)));
const endingOf = (run: Parameters<typeof conversation>[1]) => {
  const [turn] = turnsOf(conversation([question, step(2, { lookups: [search] })], run));
  return turn && interruptionOf(turn);
};

describe("the messages of a conversation", () => {
  const before = step(2, { lookups: [search] });
  const after = step(4, { lookups: [search, search] });
  const added = {
    position: 3,
    kind: "message" as const,
    for: null,
    delegateTo: null,
    skills: [],
    text: "Only this year",
    files: [],
    by: mira,
  };

  it("puts what someone adds between the work before and after it", () => {
    const events = [question, before, added, after, step(5, { text: "Because." })];
    expect(messages(events, { status: "complete" })).toMatchObject([
      { role: "user", text: "Why?" },
      { role: "assistant", work: [before], text: "" },
      { role: "user", text: "Only this year" },
      { role: "assistant", work: [after], text: "Because.", ending: { answer: "Because." } },
    ]);
  });

  it("shows what a run of a routine began with where a question would stand", () => {
    const began = {
      position: 1,
      kind: "routine" as const,
      routine: { id: "77777777-6f0c-4d0e-9d3b-0a4a3c1f7e11", name: "Late issues" },
      text: "Tell which issues are late.",
      at: "2027-01-08T15:00:00.000Z",
      startedBy: "time" as const,
      isBack: false,
      lateAt: null,
    };
    expect(messages([began, step(2, { text: "None." })], { status: "complete" })).toMatchObject([
      { role: "user", text: "", began },
      { role: "assistant", text: "None.", ending: { answer: "None." } },
    ]);
  });

  it("shows a routine that came back below what was said before", () => {
    const back = {
      position: 3,
      kind: "routine" as const,
      routine: { id: "77777777-6f0c-4d0e-9d3b-0a4a3c1f7e11", name: "Look again" },
      text: "Is it paid?",
      at: "2027-01-08T15:00:00.000Z",
      startedBy: "time" as const,
      lateAt: null,
      isBack: true,
    };
    const events = [question, step(2, { text: "Not yet." }), back, step(4, { text: "It is." })];
    const turns = turnsOf({
      ...conversation(events, { status: "complete" }),
      earlier: [{ ...first, status: "complete" }],
      run: { ...second, status: "complete" },
    });
    expect(messagesOf(turns)).toMatchObject([
      { role: "user", text: question.text },
      { role: "assistant", text: "Not yet." },
      { role: "user", text: "", began: back },
      { role: "assistant", text: "It is.", ending: { answer: "It is." } },
    ]);
  });

  it("says who wrote what, and puts a word to a teammate where it was said", () => {
    const note = (position: number) => ({
      position,
      kind: "note" as const,
      for: null,
      files: [],
      text: "@Mira see this",
      by: jay,
      to: [mira],
    });
    const events = [question, before, note(3), step(4, { text: "Because." }), note(5)];
    expect(messages(events, { status: "complete" })).toMatchObject([
      { role: "user", text: "Why?", by: mira },
      { role: "assistant", work: [before], text: "" },
      { role: "user", text: "@Mira see this", by: jay, to: [mira] },
      { role: "assistant", text: "Because." },
      { role: "user", text: "@Mira see this", by: jay, to: [mira] },
    ]);
  });

  it("shows a thread that opens with words for a teammate, and the question after them", () => {
    const note = (position: number) => ({
      position,
      kind: "note" as const,
      for: null,
      files: [],
      text: "@Mira see this",
      by: jay,
      to: [mira],
    });
    const opening = { id: "opening", status: "complete" as const };
    expect(messages([note(1), note(2)], opening)).toEqual([
      {
        id: "opening-1",
        role: "user",
        text: "@Mira see this",
        files: [],
        by: jay,
        for: null,
        to: [mira],
      },
      {
        id: "opening-2",
        role: "user",
        text: "@Mira see this",
        files: [],
        by: jay,
        for: null,
        to: [mira],
      },
    ]);
    const events = [note(1), note(2), { ...question, position: 3 }, step(4, { text: "Because." })];
    const asked = {
      ...conversation(events, { status: "complete" }),
      earlier: [{ ...first, ...opening }],
    };
    expect(messagesOf(turnsOf(asked))).toMatchObject([
      { id: "opening-1" },
      { id: "opening-2" },
      { role: "user", text: "Why?", by: mira },
      { role: "assistant", text: "Because." },
    ]);
  });

  it("goes on below the answer once someone decided, and shows nothing else for a card", () => {
    const requestId = "44444444-6f0c-4d0e-9d3b-0a4a3c1f7e11";
    const decided = (position: number, runId: string) => ({
      position,
      kind: "decided" as const,
      runId,
      requestId,
    });
    const events = [
      question,
      before,
      { position: 3, kind: "result" as const, change: null },
      // This one came while the first run was still at work.
      decided(4, first.id),
      step(5, { text: "It waits." }),
      decided(6, second.id),
      { position: 7, kind: "result" as const, change: null },
      step(8, { text: "Done." }),
    ];
    const complete = { ...first, status: "complete" as const };
    const went = {
      ...conversation(events),
      earlier: [complete],
      run: { ...second, status: "complete" as const },
    };
    expect(messagesOf(turnsOf(went))).toMatchObject([
      { role: "user", text: "Why?" },
      { id: first.id, role: "assistant", work: [before], text: "It waits." },
      { id: second.id, role: "assistant", work: [], text: "Done." },
    ]);
  });

  it("keeps the answer of a finished task whose card was closed with Stop", () => {
    const events = [
      question,
      before,
      { position: 3, kind: "result" as const, change: null },
      step(4, { text: "It waits." }),
    ];
    expect(threadOf(conversation(events, { status: "stopped" }))?.answer).toBe("It waits.");
  });

  it("says where it paused, also when nothing was added", () => {
    const continued = {
      position: 3,
      kind: "continued" as const,
      delegateTo: null,
      files: [],
      skills: [],
      by: mira,
      reason: "model_failed" as const,
      text: null,
    };
    expect(messages([question, before, continued])).toMatchObject([
      { role: "user" },
      { role: "assistant", work: [before], continued: { reason: "model_failed", by: mira } },
      { role: "assistant", work: [], text: "" },
    ]);
  });

  it("names whoever continued to everyone else, and says You to the one who did", () => {
    const authors = { me: mira, names: { [mira]: "Mira Klein", [jay]: "Jay Patel" } };
    expect(nameFor(mira, authors)).toBe("You");
    expect(nameFor(jay, authors)).toBe("Jay Patel");
    expect(nameFor(jay, undefined)).toBe("You");
  });

  it.each([
    // After the step limit the last step is an answer, and the words stand below it.
    ["the step limit", "too_many_steps", "user"],
    ["a budget", { kind: "budget_used_up", provider: "Hosted" }, "assistant"],
  ] as const)(
    "keeps Continue with the run that is paused for %s when words for a teammate follow",
    (_, reason, last) => {
      const note = {
        position: 3,
        kind: "note" as const,
        for: null,
        files: [],
        text: "@Mira thanks",
        by: jay,
        to: [mira],
      };
      const shown = messages([question, step(2, { text: "So far." }), note], {
        status: "paused",
        reason,
      });
      expect(shown.at(-1)?.role).toBe(last);
      expect(latestAnswer(shown)).toMatchObject({
        role: "assistant",
        ending: { run: { status: "paused", reason } },
      });
    },
  );

  it("shows going on without the computer as one line, and no end of the work before", () => {
    const company = {
      position: 3,
      kind: "company" as const,
      runId: second.id,
      by: mira,
      device: "Mira's MacBook",
      model: "large",
    };
    const thread: Conversation = {
      ...conversation([question, step(2, { text: "So far." }), company]),
      earlier: [{ ...first, status: "stopped" }],
      run: second,
    };
    const turns = turnsOf(thread);
    expect(turns.map((turn) => interruptionOf(turn))).toEqual([null, null]);
    expect(messagesOf(turns)).toMatchObject([
      { role: "user", text: question.text },
      { role: "assistant" },
      { role: "user", text: "", company: "large" },
      { role: "assistant", ending: { run: second } },
    ]);
  });

  it("shows that a question left the computer below it, and the work before keeps its end", () => {
    const next = { ...question, position: 3, text: "And now?" };
    const company = {
      position: 4,
      kind: "company" as const,
      runId: second.id,
      by: mira,
      device: "Mira's MacBook",
      model: "large",
    };
    const turns = turnsOf({
      ...conversation([question, step(2, { text: "Done." }), next, company]),
      earlier: [{ ...first, status: "stopped" }],
      run: second,
    });
    expect(turns.map((turn) => interruptionOf(turn)?.title)).toEqual(["Stopped", undefined]);
    expect(messagesOf(turns).slice(2)).toMatchObject([
      { role: "user", text: "And now?" },
      { role: "user", text: "", company: "large" },
      { role: "assistant", ending: { run: second } },
    ]);
  });

  it("gives every message its own ID, which stays when more happens", () => {
    const ids = messages([question, before, added]).map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(messages([question, before, added, after]).map(({ id }) => id)).toEqual(ids);
  });

  it("sums the work up", () => {
    const page = { id: first.id, title: "Launch plan" };
    const read = { kind: "read" as const, page, isDone: true };
    expect(summaryOf([before])).toBe("Searched once");
    expect(
      summaryOf([step(2, { lookups: [search, read] }), step(3, { lookups: [search, read] })]),
    ).toBe("Searched 2 times and read 1 page");
    const change = { kind: "organized" as const, text: "Settled.", isDone: true };
    const organized = { kind: "result" as const, position: 4, change };
    expect(summaryOf([organized])).toBe("Organized a thread");
    expect(summaryOf([{ ...organized, change: { ...change, isDone: false } }])).toBe(
      "Worked on this",
    );
    expect(summaryOf([before, step(3, { lookups: [read] }), organized])).toBe(
      "Searched once, read 1 page, and organized a thread",
    );
    const report = { kind: "report" as const, filter: ["This quarter"], isDone: true };
    expect(summaryOf([step(2, { lookups: [report, report] })])).toBe("Read the sales report");
    const issue = { number: 12, key: "FOR-12", title: "Checkout is late" };
    const looked = [
      { kind: "issues" as const, query: "checkout", filter: [], found: 1 },
      { kind: "issue" as const, issue, isDone: true },
    ];
    const saved = (did: "created" | "changed", isSaved = true) => ({
      kind: "result" as const,
      position: 4,
      change: { kind: "issue" as const, did, text: "Saved.", issue: isSaved ? issue : null },
    });
    expect(
      summaryOf([
        step(3, { lookups: looked }),
        saved("created"),
        saved("changed"),
        saved("changed", false),
      ]),
    ).toBe("Searched once, read 1 issue, created 1 issue, and changed 1 issue");
    expect(summaryOf([saved("changed", false)])).toBe("Worked on this");
    const project = { id: first.id, name: "App", kind: "project" as const };
    const planned = (did: "created" | "changed" | "posted", isSaved = true) => ({
      kind: "result" as const,
      position: 4,
      change: {
        kind: "project" as const,
        did,
        text: "Saved.",
        project: isSaved ? project : null,
      },
    });
    const opened = [
      { kind: "projects" as const, of: "project" as const, query: null, filter: [], found: 1 },
      { kind: "project" as const, of: "project" as const, project, isDone: true },
    ];
    expect(
      summaryOf([
        step(3, { lookups: opened }),
        planned("created"),
        planned("changed"),
        planned("posted"),
        planned("posted"),
        planned("created", false),
      ]),
    ).toBe(
      "Searched once, read 1 project, created 1 project, changed 1 project, and posted an update on 1 project",
    );
    expect(summaryOf([{ kind: "summary", text: "So far", count: 2 }])).toBe("Worked on this");
  });

  it("names what was changed, and whom a note is about", () => {
    const page = { id: first.id, title: "Launch plan", readers: "everyone" as const };
    const wrote = { kind: "page" as const, isNew: true, page };
    const readers = { people: ["Jay"], roles: ["Finance"] };
    const changed = { ...wrote, isNew: false, page: { ...page, readers } };
    const nobody = { ...wrote, page: { ...page, readers: { people: [], roles: [] } } };
    const refused = { ...changed, page: null };
    const note = { kind: "note" as const, about: mira, isSaved: true };
    const results = [wrote, changed, refused, note].map((change, index) => ({
      position: index + 3,
      kind: "result" as const,
      call: 0,
      text: "",
      change,
    }));
    expect(summaryOf([step(2, { lookups: [search] }), ...results])).toBe(
      "Searched once, wrote 1 page, and updated a note",
    );
    expect(results.map(({ change }) => changeName(change, null, "Forma Studio"))).toEqual([
      "Wrote Launch plan · Everyone at Forma Studio",
      "Changed Launch plan · Shared with Finance and Jay",
      "Could not change a page",
      "Updated its note about you",
    ]);
    expect(changeName(nobody, null, "Forma Studio")).toBe(
      "Wrote Launch plan · Only the owner and roles that read every page",
    );
    expect(changeName({ ...note, isSaved: false }, "Jay", "Forma Studio")).toBe(
      "Did not change its note about Jay",
    );
  });

  it("shows each command once, as it stands now, and what came of it", () => {
    const file = { id: first.id, name: "report.csv", size: 3 };
    const events = [
      question,
      ran(3, "2-1", { kind: "running" }),
      ran(4, "2-2", { kind: "not_run", problem: "lost" }),
      ran(5, "2-1", { kind: "ended", exitCode: 0 }),
      { position: 6, kind: "result" as const, change: { kind: "file" as const, file } },
      {
        position: 7,
        kind: "result" as const,
        change: { kind: "file_failed" as const, path: "b.csv" },
      },
    ];
    const [turn] = turnsOf(conversation(events, { status: "complete" }));
    const work = messagesOf(turn ? [turn] : []).flatMap((it) =>
      it.role === "assistant" ? it.work : [],
    );
    expect(withoutOldLooks(work)).toEqual(events.slice(2));
    expect(summaryOf(work)).toBe(
      "Ran 1 command, could not run 1 command, attached 1 file, and could not attach 1 file",
    );
    expect(attachedIn(work)).toEqual([file]);

    const command = { id: "2-1", command: "make", output: "half", isWaiting: false };
    const draft = { text: "", lookups: [], doing: null, command };
    const [under] = turnsOf(conversation(events.slice(0, 2), { draft }));
    expect(under?.entries.at(-1)).toEqual({ kind: "running", command });
    expect(under?.partial).toBeFalsy();
  });

  it("keeps the command that Stop ended, as the last look at it", () => {
    const { change } = ran(4, "2-1", { kind: "stopped", because: "asked" });
    const stopped = { position: 4, kind: "stopped" as const, text: "", change };
    const events = [question, ran(3, "2-1", { kind: "running" }), stopped];
    const [turn] = turnsOf(conversation(events, { status: "stopped" }));
    const work = messagesOf(turn ? [turn] : []).flatMap((it) =>
      it.role === "assistant" ? it.work : [],
    );
    expect(withoutOldLooks(work)).toEqual([{ position: 4, kind: "result", change }]);
  });

  it("says how each command ended", () => {
    expect(nameOf({ kind: "running" })).toBe("Running make");
    expect(commandName("make", undefined)).toBe("Started make");
    expect(nameOf({ kind: "ended", exitCode: 0 })).toBe("Ran make");
    expect(nameOf({ kind: "ended", exitCode: 2 })).toBe("Ran make · Failed with exit code 2");
    expect(nameOf({ kind: "stopped", because: "asked" })).toBe("Ran make · Stopped");
    expect(nameOf({ kind: "not_run", problem: null })).toBe("Did not run make");
    expect(nameOf({ kind: "unknown", problem: null })).toBe(
      "Sent make · What came of it is unknown",
    );
    expect(nameOf({ kind: "ended", exitCode: 0 }, "x".repeat(100))).toBe(`Ran ${"x".repeat(80)}…`);
    expect(troubleOf({ kind: "not_run", problem: "lost" })).toContain("are gone");
    expect(troubleOf({ kind: "unknown", problem: null })).toBeNull();
  });

  it("says how a question ended without an answer", () => {
    expect(endingOf({ status: "complete" })).toBeNull();
    expect(endingOf({ status: "stopped" })).toEqual({
      title: "Stopped",
      text: "What it found so far stays here.",
    });
    expect(endingOf({ status: "paused", reason: "model_failed" })?.title).toBe("Paused");
  });
});

const threads = (query: string | null, found: number | null = 2) => ({
  kind: "threads" as const,
  query,
  found,
  hasMore: false,
});

const done = (position: number, change: Change) => ({
  kind: "result" as const,
  position,
  change,
});

describe("what agents do in other threads", () => {
  const research = "cccccccc-6f0c-4d0e-9d3b-0a4a3c1f7e11";
  const thread = { id: second.id, title: "Supplier prices", agentId: research };
  const looked = (isDone = true) => ({
    kind: "thread" as const,
    thread: isDone ? thread : null,
    isDone,
  });
  const wrote = (isNew: boolean, to: typeof thread | null = thread) => ({
    kind: "thread" as const,
    isNew,
    thread: to,
  });
  it("sums it up and says what happens now", () => {
    const work = [
      step(2, { lookups: [search, threads("prices"), looked(), looked()] }),
      ...[wrote(false), wrote(false), wrote(true), wrote(false, null)].map((it) => done(3, it)),
    ];
    expect(summaryOf(work)).toBe(
      "Searched 2 times, read 1 thread, wrote to 1 thread, and started 1 thread",
    );
    expect(at({ command: null, text: "", lookups: [threads("prices", null)] })).toBe(
      "Searching threads for “prices”",
    );
    expect(at({ command: null, text: "", lookups: [threads(null, null)] })).toBe(
      "Looking through threads",
    );
    expect(at({ command: null, text: "", lookups: [looked(false)] })).toBe("Opening a thread");
  });

  it.each([
    [wrote(false), "Wrote to “Supplier prices”"],
    [wrote(true), "Started “Supplier prices”"],
    [wrote(false, null), "Could not write to a thread"],
    [wrote(true, null), "Could not start a thread"],
  ])("names what became of a call", (change, name) => {
    expect(changeName(change, null, "Forma")).toBe(name);
  });

  it("keeps for whom an agent wrote, and that its note is for nobody", () => {
    const words = { by: research, for: mira, text: "June is ready." };
    const events: Conversation["events"] = [
      { position: 1, kind: "question", delegateTo: null, files: [], skills: [], ...words },
      step(2, { text: "Thanks." }),
      { position: 3, kind: "note", to: [], files: [], ...words },
    ];
    expect(messages(events, { status: "complete" })).toMatchObject([
      { role: "user", by: research, for: mira },
      { role: "assistant", text: "Thanks." },
      { role: "user", by: research, for: mira, to: [] },
    ]);
  });
});

it("shows which tasks came back where the agent speaks again, also in the middle of its work", () => {
  const taskId = "cccccccc-6f0c-4d0e-9d3b-0a4a3c1f7e11";
  const back = {
    kind: "results" as const,
    done: [{ taskId, state: "complete" as const, files: [] }],
  };
  const thread = conversation(
    [
      question,
      step(2, {}),
      { kind: "result", position: 3, change: null },
      step(4, { text: "Asked." }),
      { ...back, runId: second.id, position: 5, waiting: [] },
      step(6, { lookups: [search] }),
      { ...back, runId: second.id, position: 7, waiting: [{ taskId, state: "paused" as const }] },
      step(8, { text: "Together." }),
    ],
    { ...second, status: "complete" },
  );
  thread.earlier = [{ ...first, status: "complete" }];
  const messages = messagesOf(turnsOf(thread));
  expect(messages.map((it) => it.text)).toEqual(["Why?", "Asked.", "", "", "", "Together."]);
  expect(messages.map((it) => (it.role === "user" ? it.results?.position : undefined))).toEqual([
    undefined,
    undefined,
    5,
    undefined,
    7,
    undefined,
  ]);
});

it("accepts Stop on a finished caller with open tasks", () => {
  const saved = conversation([question], { status: "complete" });
  const update = conversation([question], { status: "stopped" });
  expect(mergeResponse(saved, update).run.status).toBe("stopped");
  expect(mergeConversation(update, saved).run.status).toBe("stopped");
});

it("shows what became of a thread that the agent organized, and no other result", () => {
  const change = { kind: "organized" as const, text: "Renamed to “May payroll”.", isDone: true };
  const thread = conversation([
    question,
    { kind: "result", change, position: 2 },
    { kind: "result", change: null, position: 3 },
  ]);
  const work = messagesOf(turnsOf(thread)).flatMap((it) => ("work" in it ? it.work : []));
  expect(work).toEqual([{ kind: "result", position: 2, change }]);
});

describe("a thread that was shared from a private one", () => {
  const copied = (position: number, more: object = {}) => ({
    position,
    kind: "copied" as const,
    text: `Message ${position}`,
    by: mira,
    for: null,
    isAnswer: false,
    at: "2026-12-01T09:00:00.000Z",
    files: [],
    sharedBy: mira,
    ...more,
  });
  const note = {
    position: 3,
    kind: "note" as const,
    text: "Have a look.",
    by: mira,
    for: null,
    to: [jay],
    files: [],
  };
  const shared = [copied(1), copied(2, { isAnswer: true }), note];

  it("shows the history as one message, before what teammates write", () => {
    const messages = messagesOf(turnsOf(conversation(shared, { status: "complete" })));
    expect(messages).toMatchObject([
      { role: "user", text: "", history: [{ position: 1 }, { position: 2 }] },
      { role: "user", text: "Have a look.", by: mira, to: [jay] },
    ]);
    expect(latestAnswer(messages)).toBeUndefined();
  });

  it("keeps it apart from the first question", () => {
    const turns = turnsOf({
      ...conversation([
        ...shared,
        { ...question, position: 4, by: jay },
        step(5, { text: "Done" }),
      ]),
      earlier: [{ ...first, status: "complete" }],
      run: { ...second, status: "complete" },
    });
    expect(messagesOf(turns).map(({ role, text }) => [role, text])).toEqual([
      ["user", ""],
      ["user", "Have a look."],
      ["user", "Why?"],
      ["assistant", "Done"],
    ]);
  });
});

it("names whom an agent worked for", () => {
  const names = { [mira]: "Mira", [jay]: "Helper" };
  expect(writerIn(names, { by: mira, for: null })).toBe("Mira");
  expect(writerIn(names, { by: jay, for: mira })).toBe("Helper, working for Mira");
});

const savedCustomer = (did: "created" | "changed", kind: "company" | "contact", id: string) => ({
  kind: "customer" as const,
  did,
  text: "Saved.",
  customer: { kind, id, name: "Northstar" },
});

describe("what agents do with customers", () => {
  const northstar = { id: first.id, name: "Northstar" };
  const ren = { id: second.id, name: "Ren Ito" };
  const looked = { kind: "customers" as const, query: null, filter: ["Prospect"], found: null };
  const read = { kind: "customer" as const, isDone: true };

  it("sums it up, with each company and contact once", () => {
    const item = { kind: "company" as const, ...northstar };
    const work = [
      step(2, {
        lookups: [
          { ...looked, of: "company" },
          { ...read, of: "company", customer: northstar },
          { ...read, of: "contact", customer: ren },
          { ...read, of: "contact", customer: { ...ren, id: first.id } },
        ],
      }),
      ...[
        savedCustomer("created", "contact", ren.id),
        savedCustomer("changed", "company", northstar.id),
        savedCustomer("changed", "company", northstar.id),
        { ...savedCustomer("changed", "contact", ren.id), customer: null },
        { kind: "label" as const, text: "Created it.", isDone: true },
        { kind: "trash" as const, did: "trashed" as const, text: "Moved it.", item },
        { kind: "trash" as const, did: "restored" as const, text: "No.", item: null },
      ].map((it) => done(3, it)),
    ];
    expect(summaryOf(work)).toBe(
      "Searched once, read 1 company, read 2 contacts, created 1 contact, changed 1 company, created 1 label, and moved 1 item to Trash",
    );
  });

  it.each([
    [{ ...looked, of: "company" as const }, "Looking through companies · Prospect"],
    [
      { ...looked, of: "contact" as const, query: "ren", filter: [] },
      "Searching contacts for “ren”",
    ],
    [{ ...read, of: "company" as const, customer: null, isDone: false }, "Opening a company"],
  ])("says what happens now", (lookup, says) => {
    expect(at({ command: null, text: "", lookups: [lookup] })).toBe(says);
  });
});
