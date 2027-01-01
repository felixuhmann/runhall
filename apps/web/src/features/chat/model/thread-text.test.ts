import { describe, expect, it } from "vite-plus/test";
import {
  mira,
  question,
  search,
  step,
  first,
  conversation,
  threadOf,
  at,
} from "./conversations.fixtures.ts";
import { howItBegan, interruptionOf } from "./thread-text.ts";
import { turnsOf } from "./turns.ts";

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

describe("what a run of a routine began with", () => {
  const began = {
    position: 1,
    kind: "routine" as const,
    routine: { id: "77777777-6f0c-4d0e-9d3b-0a4a3c1f7e11", name: "Late issues" },
    text: "Tell which issues are late.",
    at: "2027-01-08T15:00:00.000Z",
    startedBy: "time" as const,
    isBack: false,
    happened: null,
    news: null,
    lateAt: null,
  };
  const happened = {
    event: "deal_won" as const,
    at: "2020-01-08T11:59:00.000Z",
    by: "Mira",
    subject: { kind: "deal" as const, id: "88888888-6f0c-4d0e-9d3b-0a4a3c1f7e11", name: "Fair" },
    from: null,
    to: null,
    text: null,
  };

  it("is its time, a person or what happened", () => {
    expect(howItBegan(began)).toBe("Started by itself");
    expect(howItBegan({ ...began, isBack: true })).toBe("Came back by itself");
    expect(howItBegan({ ...began, startedBy: "hand" })).toBe("Started by hand");
    expect(howItBegan({ ...began, happened })).toBe("Started when Mira won the deal Fair");
    expect(howItBegan({ ...began, news: 2 })).toBe("Started because 2 things are new");
  });

  it("says when it is late, before what happened", () => {
    const late = { ...began, lateAt: "2020-01-08T12:00:00.000Z" };
    expect(howItBegan(late)).toMatch(/^Started late · Wed 8 Jan, \d\d:\d\d$/u);
    expect(howItBegan({ ...late, happened })).toMatch(
      /^Started late · Wed 8 Jan, \d\d:\d\d · Mira won the deal Fair$/u,
    );
  });
});
