import { endpoints } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { agentIn } from "./agent-work.ts";
import { askPerson, calls, cards, decide, jay, MONTH, onlyCard, owner, team } from "./cards.ts";
import { holdAnswer, outcome, problem, untilRun } from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import { organize } from "./threads.ts";

/** In the list of agents and on the page of this one. */
async function stateFor(who: Person, workspaceId: string, agentId: string) {
  const [listed, { state }] = await Promise.all([
    who.ask(endpoints.agents, { workspaceId }, null),
    who.ask(endpoints.agent, { workspaceId, agentId }, null),
  ]);
  expect(listed.find(({ id }) => id === agentId)?.state).toBe(state);
  return state;
}

const changesFor = (who: Person, workspaceId: string, agentId: string) =>
  who.ask(endpoints.agentChanges, { workspaceId, agentId }, null);
const write = async (target: Target, title: string) =>
  (await (await agentIn(target)).write({ title, body: "Costs" })).page?.id ?? "";

describe.concurrent("an agent", () => {
  it("works during a run, waits with an open card, and is idle after both", async () => {
    const { workspaceId, agentId, ask, create } = await team();
    const other = await create("Finance");
    const state = (who = jay, agent = agentId) => stateFor(who, workspaceId, agent);
    await expect(state()).resolves.toBe("idle");
    const asking = await ask(calls(askPerson(MONTH)));
    const card = await onlyCard(asking);
    await expect(state()).resolves.toBe("waiting");
    // Work in another thread goes on, whatever waits here.
    const held = holdAnswer("the ledger of autumn");
    const working = await ask("Task about the ledger of autumn");
    await held.entered;
    await expect(state()).resolves.toBe("working");
    await expect(state(jay, other)).resolves.toBe("idle");
    held.release();
    await untilRun(owner, working, "complete");
    await expect(state()).resolves.toBe("waiting");
    await decide(jay, asking, card, { decision: "answer", answers: ["May"] });
    await cards(asking);
    await expect(state()).resolves.toBe("idle");
  });

  it("waits with a paused run until someone settles its thread", async () => {
    const { workspaceId, agentId, ask } = await team();
    const target = await ask("Task Pause here");
    await untilRun(owner, target, "paused");
    await expect(stateFor(jay, workspaceId, agentId)).resolves.toBe("waiting");
    await organize(jay, target, { action: "settle" });
    await expect(stateFor(jay, workspaceId, agentId)).resolves.toBe("idle");
  });

  it("shows nothing of a thread that someone cannot open", async () => {
    const { workspaceId, agentId, ask } = await team();
    const target = await ask(calls(askPerson(MONTH)), agentId, owner, false);
    await onlyCard(target);
    await expect(stateFor(owner, workspaceId, agentId)).resolves.toBe("waiting");
    await expect(stateFor(jay, workspaceId, agentId)).resolves.toBe("idle");
  });
});

describe.concurrent("what an agent changed", () => {
  it("shows once for each page, the last first, to those who can open it", async () => {
    const { workspaceId, agentId, ask } = await team();
    const finished = async (shared: boolean) => {
      const target = await ask("Task about costs", agentId, owner, shared);
      await untilRun(owner, target, "complete");
      return target;
    };
    const [open, own] = [await finished(true), await finished(false)];
    const thread = ({ conversationId }: Target) => ({ agentId, conversationId });
    const report = await write(open, "Report");
    const wages = await write(own, "Wages");
    const plans = await write(own, "Plans");
    const gone = await write(open, "Gone");
    await (await agentIn(open)).edit(report, { old: "Costs", new: "All costs" });
    await owner.ask(
      endpoints.setPageAccess,
      { workspaceId, pageId: wages },
      {
        access: { kind: "selected", readerIds: [owner.id], roleIds: [] },
        base: { kind: "everyone" },
      },
    );
    await owner.ask(endpoints.trashPage, { workspaceId, pageId: gone }, null);
    // What a person changes is not the agent's, but the title is the one the page has now.
    const page = await owner.ask(endpoints.page, { workspaceId, pageId: report }, null);
    await owner.ask(
      endpoints.savePage,
      { workspaceId, pageId: report },
      { title: "May report", body: page.body, baseRevision: page.revision },
    );

    const at = expect.any(String);
    await expect(changesFor(owner, workspaceId, agentId)).resolves.toEqual([
      { page: { id: report, title: "May report" }, at, thread: thread(open) },
      { page: { id: plans, title: "Plans" }, at, thread: thread(own) },
      { page: { id: wages, title: "Wages" }, at, thread: thread(own) },
    ]);
    // Jay can open the page, but not the thread that wrote it.
    await expect(changesFor(jay, workspaceId, agentId)).resolves.toEqual([
      { page: { id: report, title: "May report" }, at, thread: thread(open) },
      { page: { id: plans, title: "Plans" }, at, thread: null },
    ]);
  });

  it("shows only what a private agent did for whoever looks", async () => {
    const { workspaceId, ask, create } = await team();
    const mine = await create("Mine", { kind: "private" });
    await owner.ask(endpoints.shareAgent, { workspaceId, agentId: mine }, { userIds: [jay.id] });
    const finished = async (who: Person) => {
      const target = await ask("Task about costs", mine, who, false);
      await untilRun(who, target, "complete");
      return target;
    };
    const [hers, his] = [await finished(owner), await finished(jay)];
    const both = await write(his, "Both");
    // Newer than everything of Jay, so it would also take the five places.
    await (await agentIn(hers)).edit(both, { old: "Costs", new: "All costs" });
    for (const title of ["One", "Two", "Three", "Four", "Five"]) {
      await write(hers, title);
    }
    const at = expect.any(String);
    await expect(changesFor(jay, workspaceId, mine)).resolves.toEqual([
      {
        page: { id: both, title: "Both" },
        at,
        thread: { agentId: mine, conversationId: his.conversationId },
      },
    ]);
    const shown = await changesFor(owner, workspaceId, mine);
    expect(shown.map(({ page }) => page.title)).toEqual(["Five", "Four", "Three", "Two", "One"]);
  });

  it("ends after five pages, and is not told to someone who cannot see the agent", async () => {
    const { workspaceId, ask, create } = await team();
    const mine = await create("Mine", { kind: "private" });
    const target = await ask("Task about costs", mine, owner, false);
    await untilRun(owner, target, "complete");
    for (const title of ["One", "Two", "Three", "Four", "Five", "Six"]) {
      await write(target, title);
    }
    const changes = await changesFor(owner, workspaceId, mine);
    expect(changes.map(({ page }) => page.title)).toEqual(["Six", "Five", "Four", "Three", "Two"]);
    await expect(
      outcome(jay.call(endpoints.agentChanges, { workspaceId, agentId: mine }, null)),
    ).resolves.toEqual(problem(404, "not_found"));
  });
});
