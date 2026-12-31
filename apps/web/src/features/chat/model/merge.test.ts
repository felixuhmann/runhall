import { describe, expect, it } from "vite-plus/test";
import {
  mira,
  jay,
  question,
  search,
  step,
  second,
  conversation,
} from "./conversations.fixtures.ts";
import { mergeConversation, mergeResponse } from "./merge.ts";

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

it("accepts Stop on a finished caller with open tasks", () => {
  const saved = conversation([question], { status: "complete" });
  const update = conversation([question], { status: "stopped" });
  expect(mergeResponse(saved, update).run.status).toBe("stopped");
  expect(mergeConversation(update, saved).run.status).toBe("stopped");
});
