import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import { expect, it, vi } from "vite-plus/test";
import {
  allow,
  askAgain,
  calls,
  cards,
  decide,
  delegate,
  jay,
  onlyCard,
  owner,
  team,
  untilSaid,
} from "./cards.ts";
import {
  holdAnswer,
  addPage,
  read,
  requestsAbout,
  say,
  stored,
  unrestricted,
  untilBlocked,
  untilRun,
} from "./harness.ts";

it.each(["ask", "on"] as const)(
  "counts a decision for the same call that the model was already writing, with the tool on %s",
  async (rule) => {
    const { ask, setRule, workspaceId } = await team();
    await setRule("ask");
    const words = `Wait 100 ${randomUUID()}`;
    const same = calls(delegate(words));
    const target = await ask(same);
    const card = await onlyCard(target);
    const held = holdAnswer(words);
    await say(owner, target, same);
    try {
      await held.entered;
      if (rule === "on") {
        await setRule("on", "ask");
      }
      await decide(jay, target, card, { decision: "decline", reason: "Not this month." });
    } finally {
      held.release();
    }
    await untilSaid(target, "Not this month.");
    expect((await read(owner, target)).requests).toMatchObject([{ state: "declined" }]);
    expect((await stored(workspaceId)).tasks).toEqual([]);
    // What it calls after it knows is a new call.
    await say(owner, target, same);
    await vi.waitFor(async () => {
      const { requests, tasks } = await read(owner, target);
      expect(requests.length + tasks.length).toBe(2);
    }, 15_000);
  },
);

it("never asks about an agent it cannot reach", async () => {
  const { ask, setRule } = await team();
  await setRule("ask");
  const target = await ask(calls(delegate("Wait 100", "4c6d2f0e-6f0c-4d0e-9d3b-0a4a3c1f7e11")));
  await untilRun(owner, target, "complete");
  await expect(cards(target, 0)).resolves.toEqual([]);
});

it("hands nothing over when the agent on the card is another one by now", async () => {
  const { ask, setRule, create, workspaceId } = await team();
  await setRule("ask");
  const lawyer = await create("Lawyer");
  const target = await ask(calls(delegate("Wait 100", lawyer)));
  const card = await onlyCard(target);
  const { face, newest } = await owner.ask(endpoints.agent, { workspaceId, agentId: lawyer }, null);
  await owner.ask(
    endpoints.saveAgent,
    { workspaceId, agentId: lawyer },
    {
      skillIds: [],
      name: "Marketing",
      face,
      instructions: "Write a post.",
      model: newest.model ?? { connectionId: "", model: "" },
      base: { version: 1, name: "Lawyer", face },
    },
  );
  await allow(jay, target, card);
  await untilRun(owner, target, "complete");
  await untilSaid(target, "Nothing was changed.");
  expect((await stored(workspaceId)).tasks).toEqual([]);
  await expect(read(owner, target)).resolves.toMatchObject({
    requests: [{ state: "allowed", isDone: false }],
  });
});

it("keeps Off when someone takes back an allowance at the same moment", async () => {
  const { ask, setRule, workspaceId, agentId } = await team();
  await setRule("ask");
  const target = await ask(calls(delegate("Wait 100")));
  const card = await onlyCard(target);
  await allow(jay, target, card, "always");
  await untilSaid(target, "allowed call");
  const ruleNow = async () =>
    (await owner.ask(endpoints.agentTools, { workspaceId, agentId }, null)).find(
      ({ tool }) => tool === "delegate",
    )?.rule ?? "on";
  const base = await ruleNow();
  const changes = await unrestricted(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "agent_tool_rule" WHERE "workspace_id" = ${workspaceId}::uuid FOR UPDATE`;
    const off = setRule("off", base);
    await untilBlocked(tx);
    const again = askAgain(jay, target, card);
    await untilBlocked(tx, 2);
    return [off, again];
  });
  await Promise.all(changes);
  await expect(ruleNow()).resolves.toBe("off");
});

it("leaves no allowance beside Off when both are chosen at the same moment", async () => {
  const { ask, setRule, workspaceId } = await team();
  await setRule("ask");
  const target = await ask(calls(delegate("Wait 100")));
  const card = await onlyCard(target);
  const changes = await unrestricted(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "agent_tool_rule" WHERE "workspace_id" = ${workspaceId}::uuid FOR UPDATE`;
    const off = setRule("off", "ask");
    await untilBlocked(tx);
    const allowed = allow(jay, target, card, "always");
    await untilBlocked(tx, 2);
    return [off, allowed];
  });
  await Promise.all(changes);
  await expect(stored(workspaceId)).resolves.toMatchObject({
    toolRules: [{ rule: "off" }],
    toolGrants: [],
  });
});

const added = (pageId: string) => ({
  name: "edit_page",
  input: { pageId, edits: [{ old: "", new: "approved text" }] },
});

it.each(["Off", "Ask again"] as const)(
  "has %s wait until a call under way is saved",
  async (which) => {
    const { ask, agentId, setRule, workspaceId } = await team();
    await setRule("ask", "on", agentId, "edit_page");
    const { id } = await addPage(owner, workspaceId, { title: "Report", body: "Draft" });
    const target = await ask(calls(added(id)));
    const card = await onlyCard(target);
    const body = async () =>
      (await owner.ask(api.pages.read, { workspaceId, pageId: id }, null)).body;
    if (which === "Ask again") {
      await allow(jay, target, card, "always");
      await untilSaid(target, "Saved the page");
    }
    const before = await body();
    const [changed] = await unrestricted(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "page" WHERE "id" = ${id}::uuid FOR UPDATE`;
      if (which === "Off") {
        await allow(jay, target, card);
      } else {
        await say(owner, target, calls(added(id)));
      }
      await untilBlocked(tx);
      const change =
        which === "Off" ? setRule("off", "ask", agentId, "edit_page") : askAgain(jay, target, card);
      await untilBlocked(tx, 2);
      return [change];
    });
    await changed;
    // Whoever chose it sees from here on that nothing more changes.
    const after = `${before}\napproved text`;
    await expect(body()).resolves.toBe(after);
    await untilRun(owner, target, "complete");
    await say(owner, target, calls(added(id)));
    await untilRun(owner, target, "complete");
    await expect(body()).resolves.toBe(after);
  },
);

it("hands over to the agent it compared with the card, and a change of that one waits", async () => {
  const { ask, setRule, create, workspaceId, agentId } = await team();
  await setRule("ask");
  const lawyer = await create("Lawyer");
  const address = { workspaceId, agentId: lawyer };
  const { name, face, newest } = await owner.ask(endpoints.agent, address, null);
  const words = `Wait 100 ${randomUUID()}`;
  const target = await ask(calls(delegate(words, lawyer)));
  const card = await onlyCard(target);
  const held = holdAnswer(words);
  await say(owner, target, "How is it going?");
  await held.entered;
  await allow(jay, target, card);
  // Stops the worker inside the query that looks for its recipients. The policy is always true.
  await unrestricted(async (tx) => {
    await tx.$executeRaw`CREATE FUNCTION looking() RETURNS boolean LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_advisory_xact_lock(4801); RETURN true; END $$`;
    await tx.$executeRawUnsafe(`CREATE POLICY looking ON "agent_version" AS RESTRICTIVE FOR SELECT
      USING (CASE WHEN current_query() LIKE '%ORDER BY n.name%' AND scope_agent() = '${agentId}'
        AND agent_id = '${lawyer}' THEN looking() ELSE true END)`);
  });
  try {
    const [saved] = await unrestricted(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(4801)`;
      held.release();
      await untilBlocked(tx);
      const save = owner.ask(endpoints.saveAgent, address, {
        skillIds: [],
        name: "Marketing",
        face,
        instructions: "Write a post.",
        model: newest.model ?? { connectionId: "", model: "" },
        base: { version: 1, name, face },
      });
      await untilBlocked(tx, 2);
      return [save];
    });
    await expect(saved).resolves.toMatchObject({ name: "Marketing" });
  } finally {
    held.release();
    await unrestricted((tx) => tx.$executeRaw`DROP FUNCTION looking() CASCADE`);
  }
  await untilSaid(target, "to Lawyer");
  const { runs, tasks } = await stored(workspaceId);
  expect(tasks).toHaveLength(1);
  expect(runs.find((it) => it.conversationId === tasks[0]?.conversationId)).toMatchObject({
    agentVersion: 1,
  });
});

it("writes no page when the one above it gets another name while the call waits", async () => {
  const { ask, agentId, setRule, workspaceId } = await team();
  await setRule("ask", "on", agentId, "write_page");
  const { id: parentId } = await addPage(owner, workspaceId, { title: "Reports", body: "" });
  const input = { title: "May", body: "", parentId, readers: "everyone" };
  const target = await ask(calls({ name: "write_page", input }));
  const card = await onlyCard(target);
  await unrestricted(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "page" WHERE "id" = ${parentId}::uuid FOR UPDATE`;
    await allow(jay, target, card);
    await untilBlocked(tx);
    await tx.pageRevision.updateMany({ where: { pageId: parentId }, data: { title: "Drafts" } });
  });
  await untilSaid(target, "but it did not run.");
  const pages = await owner.ask(api.pages.list, { workspaceId }, null);
  expect(pages.map(({ title }) => title)).not.toContain("May");
});

it("makes an allowed call before the next model request, also when that is almost sent", async () => {
  const { ask, setRule } = await team();
  await setRule("ask");
  const words = `Wait 100 ${randomUUID()}`;
  const held = holdAnswer(words);
  const target = await ask(calls(delegate(words)));
  try {
    await held.entered;
    await unrestricted(async (tx) => {
      // The worker looks for the model after it saved the card and before it asks it.
      await tx.$executeRaw`LOCK TABLE "model_connection" IN ACCESS EXCLUSIVE MODE`;
      held.release();
      await untilBlocked(tx);
      const [card] = (await read(owner, target)).requests;
      await allow(jay, target, { id: card?.id ?? "" });
    });
  } finally {
    held.release();
  }
  await vi.waitFor(async () => {
    const thread = await read(owner, target);
    expect(thread.requests).toMatchObject([{ state: "allowed", isDone: true }]);
    expect(thread.run.status).toBe("complete");
  }, 15_000);
  // The task has the words too, but not the calls.
  const sent = requestsAbout(words)
    .map(({ body }) => JSON.stringify(body) ?? "")
    .filter((it) => it.includes("Calls:"));
  expect(sent[1]).toContain("Handed over");
});
