import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { Agent, AgentInput, CreateAgentInput, PickedModel } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { z } from "zod";
import { agentIn } from "./agent-work.ts";
import {
  addPage,
  askNew,
  found,
  helperOf,
  holdAfter,
  join,
  outcome,
  person,
  pickModel,
  problem,
  read,
  replaceModel,
  requestsAbout,
  say,
  stored,
  unrestricted,
  untilBlocked,
  untilRun,
  work,
} from "./harness.ts";
import type { Person } from "./harness.ts";

let mira: Person;
let alex: Person;
let admin: Person;

beforeAll(async () => {
  [mira, alex, admin] = await Promise.all([person("Mira"), person("Alex"), person("Kim")]);
  await work();
});

/** Alex owns nothing here, so that owning a workspace never explains what Mira or Alex may do. */
async function team(model = "researcher") {
  const owner = await person("Owner");
  const workspaceId = await found(owner);
  await join(owner, workspaceId, mira);
  await join(owner, workspaceId, alex);
  await join(owner, workspaceId, admin, "admin");
  return { owner, workspaceId, model: await pickModel(owner, workspaceId, model) };
}

const payroll = (model: PickedModel | null): CreateAgentInput => ({
  skillIds: [],
  name: "Payroll",
  face: "🧮",
  instructions: "Prepare payroll. Version one.",
  model,
  access: { kind: "private" },
});

async function create(maker: Person, workspaceId: string, model: PickedModel | null) {
  const target = { workspaceId, agentId: randomUUID() };
  await maker.ask(endpoints.createAgent, target, payroll(model));
  return target;
}
type Target = Awaited<ReturnType<typeof create>>;

const readAgent = (reader: Person, target: Target) => reader.ask(endpoints.agent, target, null);
const share = (sharer: Person, target: Target, ...people: Array<Person>) =>
  sharer.ask(endpoints.shareAgent, target, { userIds: people.map(({ id }) => id) });
const unshare = (sharer: Person, target: Target, { id }: Person) =>
  sharer.call(endpoints.stopSharingAgent, { ...target, userId: id }, null);

const forSelf = ({ id }: Person) => ({ userIds: [id] });

const baseOf = ({ name, face, newest }: Agent) => ({ version: newest.number, name, face });

/** Saves on top of what the agent is now. */
async function edit(editor: Person, target: Target, change: Partial<AgentInput>) {
  const agent = await readAgent(editor, target);
  const { name, face, newest } = agent;
  const { instructions, model, skillIds } = newest;
  const input = { name, face, instructions, model, skillIds, ...change, base: baseOf(agent) };
  return editor.ask(endpoints.saveAgent, target, input);
}

/** What the model was told in every request about a question. */
const toldAbout = (question: string) =>
  requestsAbout(question).map(({ body }) => {
    const { messages } = z
      .object({ messages: z.array(z.looseObject({ role: z.string(), content: z.unknown() })) })
      .parse(body);
    return String(messages.find(({ role }) => role === "system")?.content);
  });

const threadsWith = async (asker: Person, { workspaceId, agentId }: Target) =>
  (
    await asker.ask(
      endpoints.conversations,
      { workspaceId },
      { agentId, place: "active", after: null },
    )
  ).conversations;

const versionsOf = async (workspaceId: string) =>
  (await stored(workspaceId)).runs.map(({ agentVersion }) => agentVersion);

describe.concurrent("a shared agent", () => {
  it("answers each person from the pages they can open, in threads only they see", async () => {
    const { workspaceId, owner, model } = await team();
    const target = await create(mira, workspaceId, model);
    await share(mira, target, alex);
    await addPage(mira, workspaceId, {
      title: "Payroll",
      body: "Zebra bonuses are due in May.",
      access: { kind: "selected", readerIds: [mira.id], roleIds: [] },
    });
    const asked = `Bonuses ${workspaceId.slice(0, 4)}`;
    const hers = await askNew(mira, workspaceId, `${asked} for Mira?`, target.agentId);
    const his = await askNew(alex, workspaceId, `${asked} for Alex?`, target.agentId);

    const { events, agent } = await untilRun(mira, hers, "complete");
    expect(JSON.stringify(events)).toContain("Zebra");
    expect(agent).toEqual({ id: target.agentId, kind: "private", name: "Payroll", face: "🧮" });
    expect(JSON.stringify(await untilRun(alex, his, "complete"))).not.toContain("Zebra");
    const sent = requestsAbout(`${asked} for Alex?`);
    expect(sent.length).toBeGreaterThan(1);
    expect(JSON.stringify(sent)).not.toMatch(/zebra/iu);
    expect(toldAbout(`${asked} for Alex?`)[0]).toMatch(/You work for Alex.*Prepare payroll/su);

    for (const [reader, thread] of [
      [mira, his],
      [alex, hers],
      [owner, his],
      [admin, his],
    ] as const) {
      await expect(outcome(reader.call(endpoints.conversation, thread, null))).resolves.toEqual(
        problem(404, "not_found"),
      );
    }
    const ids = async (asker: Person) => (await threadsWith(asker, target)).map(({ id }) => id);
    await expect(ids(mira)).resolves.toEqual([hers.conversationId]);
    await expect(ids(alex)).resolves.toEqual([his.conversationId]);
  });

  it("keeps its threads apart from those with another agent", async () => {
    const { workspaceId, model } = await team();
    const target = await create(mira, workspaceId, model);
    const withAgent = await askNew(mira, workspaceId, "Agent?", target.agentId);
    const withOther = await askNew(mira, workspaceId, "Other?");
    const otherId = await helperOf(mira, workspaceId);
    const { conversations } = await mira.ask(
      endpoints.conversations,
      { workspaceId },
      { agentId: otherId, place: "active", after: null },
    );
    expect(conversations.map(({ id }) => id)).toEqual([withOther.conversationId]);
    await expect(threadsWith(mira, target)).resolves.toMatchObject([
      { id: withAgent.conversationId },
    ]);
    await expect(
      outcome(
        mira.call(endpoints.ask, withAgent, {
          files: [],
          skills: [],
          agentId: otherId,
          shared: false,
          question: "Agent?",
        }),
      ),
    ).resolves.toEqual(problem(409, "already_created"));
  });

  it("stays on the version a teammate has until they update", async () => {
    const { workspaceId, model } = await team();
    const target = await create(mira, workspaceId, model);
    await share(mira, target, alex);
    await edit(mira, target, { instructions: "Prepare payroll. Version two." });

    const mark = workspaceId.slice(0, 8);
    const first = await askNew(alex, workspaceId, `Before ${mark}`, target.agentId);
    await untilRun(alex, first, "complete");
    expect(toldAbout(`Before ${mark}`).at(-1)).toContain("Version one.");
    await expect(readAgent(alex, target)).resolves.toMatchObject({
      canEdit: false,
      newest: { number: 2 },
      yours: { number: 1, instructions: "Prepare payroll. Version one." },
      shares: [],
    });
    await expect(alex.ask(endpoints.agents, { workspaceId }, null)).resolves.toMatchObject([
      { isNewer: true, canUse: true, canEdit: false, creator: { name: "Mira" } },
    ]);

    const updated = await alex.ask(endpoints.updateAgent, target, { version: 2 });
    expect(updated.yours?.number).toBe(2);
    await say(alex, first, `After ${mark}`);
    await untilRun(alex, first, "complete");
    expect(toldAbout(`After ${mark}`).at(-1)).toContain("Version two.");
    await expect(versionsOf(workspaceId)).resolves.toEqual([1, 2]);

    await expect(alex.ask(endpoints.updateAgent, target, { version: 1 })).resolves.toMatchObject({
      yours: { number: 2 },
    });
    await expect(
      outcome(alex.call(endpoints.updateAgent, target, { version: 3 })),
    ).resolves.toEqual(problem(404, "not_found"));
  });

  it("goes to new teammates on the newest version, and the others keep theirs", async () => {
    const { workspaceId, model } = await team();
    const target = await create(mira, workspaceId, model);
    await share(mira, target, alex);
    await edit(mira, target, { instructions: "Newer" });
    const { shares } = await share(mira, target, alex, admin);
    expect(shares.map(({ name, version }) => [name, version])).toEqual([
      ["Alex", 1],
      ["Kim", 2],
    ]);
  });

  it("cannot be taken by anyone it is not shared with, nor shared with oneself", async () => {
    const { workspaceId, owner, model } = await team();
    const target = await create(mira, workspaceId, model);

    for (const visitor of [owner, admin]) {
      await expect(readAgent(visitor, target)).resolves.toMatchObject({
        canEdit: true,
        yours: null,
      });
      await expect(
        outcome(visitor.call(endpoints.shareAgent, target, forSelf(visitor))),
      ).resolves.toEqual(problem(400, "invalid"));
    }
    await expect(outcome(mira.call(endpoints.shareAgent, target, forSelf(mira)))).resolves.toEqual(
      problem(400, "invalid"),
    );
    await expect(outcome(admin.call(endpoints.shareAgent, target, forSelf(mira)))).resolves.toEqual(
      problem(400, "invalid"),
    );
    await expect(outcome(alex.call(endpoints.shareAgent, target, forSelf(alex)))).resolves.toEqual(
      problem(404, "not_found"),
    );
    const nobody = { userIds: [randomUUID()] };
    await expect(outcome(mira.call(endpoints.shareAgent, target, nobody))).resolves.toEqual(
      problem(400, "invalid"),
    );
    for (const visitor of [alex, owner, admin]) {
      await expect(
        outcome(visitor.call(endpoints.updateAgent, target, { version: 1 })),
      ).resolves.toEqual(problem(404, "not_found"));
      const thread = { workspaceId, conversationId: randomUUID() };
      await expect(
        outcome(
          visitor.call(endpoints.ask, thread, {
            files: [],
            skills: [],
            agentId: target.agentId,
            shared: false,
            question: "Mine?",
          }),
        ),
      ).resolves.toEqual(problem(404, "not_found"));
    }
    await expect(alex.ask(endpoints.agents, { workspaceId }, null)).resolves.toEqual([]);

    await share(mira, target, alex);
    for (const request of [
      alex.call(endpoints.saveAgent, target, {
        ...payroll(model),
        name: "Taken",
        base: { version: 1, name: "Payroll", face: "🧮" },
      }),
      alex.call(endpoints.shareAgent, target, forSelf(admin)),
      alex.call(endpoints.restoreAgent, { ...target, number: "1" }, { base: 1 }),
      alex.call(endpoints.deleteAgent, target, null),
      unshare(alex, target, alex),
    ]) {
      await expect(outcome(request)).resolves.toEqual(problem(403, "forbidden"));
    }
  });
});

describe.concurrent("a run", () => {
  it("keeps the version it began with, also after Continue, and a follow-up takes the newest", async () => {
    const { workspaceId, owner, model } = await team("quotes-and-fails");
    const target = await create(mira, workspaceId, model);
    const mark = workspaceId.slice(0, 8);
    const thread = await askNew(mira, workspaceId, `Begin ${mark}`, target.agentId);
    await untilRun(mira, thread, "paused");
    await edit(mira, target, { instructions: "Version two." });

    const other = await replaceModel(owner, mira, thread, "researcher");
    await say(mira, thread, null, randomUUID(), other);
    await untilRun(mira, thread, "complete");
    const told = toldAbout(`Begin ${mark}`);
    expect(told.length).toBeGreaterThan(2);
    expect(told.every((text) => text.includes("Version one."))).toBe(true);

    await say(mira, thread, `Next ${mark}`);
    await untilRun(mira, thread, "complete");
    expect(toldAbout(`Next ${mark}`).at(-1)).toContain("Version two.");
    await expect(versionsOf(workspaceId)).resolves.toEqual([1, 2]);
  });

  it("keeps its version while the instructions change under it", async () => {
    const { workspaceId, model } = await team("steps-4");
    const target = await create(mira, workspaceId, model);
    const question = `Steps ${workspaceId.slice(0, 8)}`;
    const held = holdAfter(question, "step 1");
    const thread = await askNew(mira, workspaceId, question, target.agentId);
    await held.entered;
    await edit(mira, target, { instructions: "Version two." });
    held.release();
    await untilRun(mira, thread, "complete");
    const told = toldAbout(question);
    expect(told).toHaveLength(5);
    expect(new Set(told).size).toBe(1);
    expect(told[0]).toContain("Version one.");

    const steps = (await stored(workspaceId)).log.filter(({ kind }) => kind === "step");
    expect(steps[0]?.content).toMatchObject({ instructions: 25 });
  });
});

describe.concurrent("losing an agent", () => {
  it("ends a paused run too, so nothing goes on when it is shared again", async () => {
    const { workspaceId, owner, model } = await team("quotes-and-fails");
    const target = await create(mira, workspaceId, model);
    await share(mira, target, alex);
    const his = await askNew(alex, workspaceId, "His?", target.agentId);
    const hers = await askNew(mira, workspaceId, "Hers?", target.agentId);
    await untilRun(alex, his, "paused");
    await untilRun(mira, hers, "paused");
    await expect(unshare(mira, target, alex)).resolves.toMatchObject({ status: 200 });
    await share(mira, target, alex);
    await expect(read(alex, his)).resolves.toMatchObject({
      run: { status: "stopped", reason: null },
    });
    await expect(say(alex, his, null)).resolves.toMatchObject({ run: { status: "stopped" } });
    await expect(read(mira, hers)).resolves.toMatchObject({ run: { status: "paused" } });

    await owner.ask(endpoints.removeMember, { workspaceId, userId: mira.id }, null);
    const { runs } = await stored(workspaceId);
    expect(runs.map(({ conversationId }) => conversationId)).toEqual([his.conversationId]);
  });

  it("stops the teammate’s work and hides the agent and its threads, until it is shared again", async () => {
    const { workspaceId, model } = await team("steps-4");
    const target = await create(mira, workspaceId, model);
    await share(mira, target, alex);
    const question = `Long ${workspaceId}?`;
    const held = [holdAfter(question, "step 2"), holdAfter(question, "step 2")];
    const his = await askNew(alex, workspaceId, question, target.agentId);
    const hers = await askNew(mira, workspaceId, question, target.agentId);
    await Promise.all(held.map(({ entered }) => entered));
    expect((await read(alex, his)).events).toHaveLength(2);

    await expect(unshare(mira, target, alex)).resolves.toMatchObject({ status: 200 });
    for (const request of [
      alex.call(endpoints.conversation, his, null),
      alex.call(endpoints.say, his, { files: [], skills: [], id: randomUUID(), text: "More" }),
      alex.call(endpoints.agent, target, null),
      alex.call(endpoints.agentVersions, target, null),
    ]) {
      await expect(outcome(request)).resolves.toEqual(problem(404, "not_found"));
    }
    await expect(threadsWith(alex, target)).resolves.toEqual([]);
    const { runs } = await stored(workspaceId);
    expect(
      Object.fromEntries(runs.map(({ conversationId, status }) => [conversationId, status])),
    ).toMatchObject({ [his.conversationId]: "stopped" });
    await expect(read(mira, hers)).resolves.toMatchObject({ run: { status: "running" } });

    await share(mira, target, alex);
    await expect(read(alex, his)).resolves.toMatchObject({ run: { status: "stopped" } });
  });

  it("ends with the membership, and the agents a person made stay with the others", async () => {
    const { workspaceId, owner, model } = await team("silent");
    const target = await create(mira, workspaceId, model);
    await share(mira, target, alex);
    await askNew(mira, workspaceId, "Long?", target.agentId);
    const his = await askNew(alex, workspaceId, "Long too?", target.agentId);

    await owner.ask(endpoints.removeMember, { workspaceId, userId: mira.id }, null);
    await expect(threadsWith(alex, target)).resolves.toMatchObject([{ id: his.conversationId }]);
    await expect(readAgent(alex, target)).resolves.toMatchObject({
      creator: { name: "Mira" },
      yours: { number: 1, by: "Mira" },
    });
    await owner.ask(endpoints.removeMember, { workspaceId, userId: alex.id }, null);
    const { conversations, runs, agents } = await stored(workspaceId);
    expect([conversations, runs]).toEqual([[], []]);
    expect(agents).toMatchObject([{ id: target.agentId, shares: [] }]);
  });

  it("lets nothing begin while sharing stops", async () => {
    const { workspaceId, model } = await team();
    const target = await create(mira, workspaceId, model);
    await share(mira, target, alex);
    const [asked, stopped] = await unrestricted(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "agent" WHERE "id" = ${target.agentId}::uuid FOR UPDATE`;
      const stopping = unshare(mira, target, alex);
      await untilBlocked(tx);
      const thread = { workspaceId, conversationId: randomUUID() };
      const asking = alex.call(endpoints.ask, thread, {
        files: [],
        skills: [],
        agentId: target.agentId,
        shared: false,
        question: "Now?",
      });
      await untilBlocked(tx, 2);
      return [asking, stopping] as const;
    }).then((requests) => Promise.all(requests));
    expect(stopped.status).toBe(200);
    expect([asked.status, await asked.text()]).toEqual(problem(404, "not_found"));
    expect((await stored(workspaceId)).runs).toEqual([]);
  });

  it("deletes everyone’s threads with it, and keeps the name of a deleted agent", async () => {
    const { workspaceId, model } = await team("silent");
    const target = await create(mira, workspaceId, model);
    await share(mira, target, alex);
    const { id: pageId } = await addPage(mira, workspaceId);
    const his = await askNew(alex, workspaceId, "Long?", target.agentId);
    await (await agentIn(his)).edit(pageId, { old: "Salaries", new: "By the agent" });
    await askNew(mira, workspaceId, "Long too?", target.agentId);

    await mira.ask(endpoints.deleteAgent, target, null);
    await expect(outcome(alex.call(endpoints.conversation, his, null))).resolves.toEqual(
      problem(404, "not_found"),
    );
    const { conversations, runs, log, agents } = await stored(workspaceId);
    expect([conversations, runs, log, agents]).toEqual([[], [], [], []]);

    const page = await alex.ask(endpoints.page, { workspaceId, pageId }, null);
    expect(page.lastEdit).toMatchObject({ by: { name: "Payroll", face: "🧮" }, thread: null });
    const history = await alex.ask(endpoints.pageRevisions, { workspaceId, pageId }, null);
    expect(history.map(({ by }) => by.name)).toEqual(["Payroll", "Mira"]);
    // Its ID stays taken, so nobody can write under its name.
    await expect(
      outcome(alex.call(endpoints.createAgent, target, payroll(model))),
    ).resolves.toEqual(problem(409, "already_created"));
  });
});

describe.concurrent("the model of an agent", () => {
  it("is never replaced silently once it was removed", async () => {
    const { workspaceId, owner, model } = await team("works");
    const target = await create(mira, workspaceId, model);
    const next = await pickModel(owner, workspaceId, "researcher");
    const { connectionId, model: name } = model;
    await owner.ask(endpoints.removeModel, { workspaceId, connectionId }, { name });

    await expect(readAgent(mira, target)).resolves.toMatchObject({ newest: { model: null } });
    const thread = { workspaceId, conversationId: randomUUID() };
    const input = {
      files: [],
      skills: [],
      agentId: target.agentId,
      shared: false,
      question: "Which model?",
    };
    await expect(outcome(mira.call(endpoints.ask, thread, input))).resolves.toEqual(
      problem(409, "model_removed"),
    );
    expect((await stored(workspaceId)).conversations).toEqual([]);
    await expect(mira.ask(endpoints.ask, thread, { ...input, model: next })).resolves.toMatchObject(
      { model: next },
    );
    await expect(readAgent(mira, target)).resolves.toMatchObject({ newest: { model: null } });
  });

  it("is the one of the version a teammate has", async () => {
    const { workspaceId, owner, model } = await team("works");
    const target = await create(mira, workspaceId, model);
    await share(mira, target, alex);
    const next = await pickModel(owner, workspaceId, "researcher");
    await edit(mira, target, { model: next });
    const [his, hers] = [
      await askNew(alex, workspaceId, "His?", target.agentId),
      await askNew(mira, workspaceId, "Hers?", target.agentId),
    ];
    await expect(read(alex, his)).resolves.toMatchObject({ model });
    await expect(read(mira, hers)).resolves.toMatchObject({ model: next });
  });

  it("has to exist when it is chosen", async () => {
    const { workspaceId } = await team();
    const target = { workspaceId, agentId: randomUUID() };
    const gone = { connectionId: randomUUID(), model: "gone" };
    await expect(outcome(mira.call(endpoints.createAgent, target, payroll(gone)))).resolves.toEqual(
      problem(409, "model_removed"),
    );
    expect((await stored(workspaceId)).agents).toEqual([]);
  });
});

describe.concurrent("editing an agent", () => {
  it("creates it once, also when the request arrives twice", async () => {
    const { workspaceId, model } = await team();
    const target = { workspaceId, agentId: randomUUID() };
    const send = (input = payroll(model), maker = mira) =>
      outcome(maker.call(endpoints.createAgent, target, input));
    const [first, again] = await Promise.all([send(), send()]);
    expect(first).toEqual(again);
    expect(first[0]).toBe(200);
    await expect(send({ ...payroll(model), name: "Other" })).resolves.toEqual(
      problem(409, "already_created"),
    );
    await expect(send(payroll(model), alex)).resolves.toEqual(problem(409, "already_created"));
    const { agents } = await stored(workspaceId);
    expect(agents.map(({ versions }) => versions.length)).toEqual([1]);
  });

  it("refuses the second of two edits from the same start, and repeats nothing", async () => {
    const { workspaceId, model } = await team();
    const target = await create(mira, workspaceId, model);
    const base = baseOf(await readAgent(mira, target));
    const input = { ...payroll(model), base };
    const [one, other] = await Promise.all([
      mira.call(endpoints.saveAgent, target, { ...input, instructions: "By Mira" }),
      admin.call(endpoints.saveAgent, target, { ...input, instructions: "By Kim" }),
    ]);
    expect(new Set([one.status, other.status])).toEqual(new Set([200, 409]));
    const winner = one.ok ? "By Mira" : "By Kim";
    // Sent again after the answer was lost.
    await mira.ask(endpoints.saveAgent, target, { ...input, instructions: winner });
    const versions = await mira.ask(endpoints.agentVersions, target, null);
    expect(versions.map(({ number, instructions }) => [number, instructions])).toEqual([
      [2, winner],
      [1, "Prepare payroll. Version one."],
    ]);
  });

  it("renames it for everyone at once, without a new version", async () => {
    const { workspaceId, model } = await team();
    const target = await create(mira, workspaceId, model);
    await share(mira, target, alex);
    const before = baseOf(await readAgent(mira, target));
    await edit(mira, target, { name: "Salaries", face: "💶" });
    await expect(alex.ask(endpoints.agents, { workspaceId }, null)).resolves.toMatchObject([
      { name: "Salaries", face: "💶", isNewer: false },
    ]);
    await expect(
      outcome(
        admin.call(endpoints.saveAgent, target, {
          ...payroll(model),
          name: "Wages",
          base: before,
        }),
      ),
    ).resolves.toEqual(problem(409, "changed_elsewhere"));
  });

  it("restores an old version as a new one", async () => {
    const { workspaceId, model } = await team();
    const target = await create(mira, workspaceId, model);
    await edit(mira, target, { instructions: "Worse" });
    const restore = (base: number) =>
      mira.call(endpoints.restoreAgent, { ...target, number: "1" }, { base });
    await expect(outcome(restore(1))).resolves.toEqual(problem(409, "changed_elsewhere"));
    expect((await restore(2)).status).toBe(200);
    expect((await restore(2)).status).toBe(200);
    const versions = await mira.ask(endpoints.agentVersions, target, null);
    expect(versions.map(({ number, instructions }) => [number, instructions])).toEqual([
      [3, "Prepare payroll. Version one."],
      [2, "Worse"],
      [1, "Prepare payroll. Version one."],
    ]);
    await expect(
      outcome(mira.call(endpoints.restoreAgent, { ...target, number: "9" }, { base: 3 })),
    ).resolves.toEqual(problem(404, "not_found"));
  });

  it("takes one emoji as a face", async () => {
    const { workspaceId, model } = await team();
    const send = async (face: string) => {
      const target = { workspaceId, agentId: randomUUID() };
      const input = { ...payroll(model), face };
      return (await mira.call(endpoints.createAgent, target, input)).status;
    };
    await expect(Promise.all(["👩🏽‍💻", "🇦🇹", "❤️"].map(send))).resolves.toEqual([200, 200, 200]);
    await expect(Promise.all(["", "a", "🧮🧮", "1"].map(send))).resolves.toEqual([
      400, 400, 400, 400,
    ]);
  });
});
