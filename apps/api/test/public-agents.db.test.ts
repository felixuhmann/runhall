import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { api, conversation as conversationContract } from "@company/shared";
import type { AgentRoles, CreateAgentInput, PickedModel } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import {
  addPage,
  askingHelper,
  found,
  holdAfter,
  jobsOf,
  join,
  outcome,
  person,
  pickModel,
  problem,
  read,
  requestsAbout,
  say,
  refusedBy,
  setBudget,
  stored,
  unrestricted,
  untilRun,
  work,
} from "./harness.ts";
import type { Person } from "./harness.ts";

let jay: Person;
let alex: Person;
let kim: Person;

beforeAll(async () => {
  [jay, alex, kim] = await Promise.all([person("Jay"), person("Alex"), person("Kim")]);
  await work();
});

/**
 * Jay is in Finance, Alex has no role and Kim is an admin without one. None of them owns the
 * workspace, because its owner reads every page.
 */
async function team(model = "researcher") {
  const owner = await person("Mira");
  const workspaceId = await found(owner);
  await join(owner, workspaceId, jay);
  await join(owner, workspaceId, alex);
  await join(owner, workspaceId, kim, "admin");
  const finance = await addRole(owner, workspaceId, "Finance", [jay]);
  return { owner, workspaceId, finance, model: await pickModel(owner, workspaceId, model) };
}

const saveRole = (
  owner: Person,
  workspaceId: string,
  roleId: string,
  name: string,
  members: Array<Person>,
  unrestricted = false,
) =>
  owner.ask(
    api.people.saveReadRole,
    { workspaceId, roleId },
    { name, unrestricted, memberIds: members.map(({ id }) => id) },
  );

async function addRole(
  owner: Person,
  workspaceId: string,
  name: string,
  members: Array<Person>,
  unrestricted = false,
) {
  const roleId = randomUUID();
  await saveRole(owner, workspaceId, roleId, name, members, unrestricted);
  return roleId;
}

const recipient = (who: Person) => ({ kind: "person" as const, id: who.id });
const noteFor = (
  from: Person,
  thread: Thread,
  to: Person,
  text: string,
  id: string = randomUUID(),
) =>
  from.ask(api.conversations.say, thread, {
    id,
    text,
    files: [],
    skills: [],
    mention: recipient(to),
  });

const byNumber = (one: unknown, other: unknown) => Number(one) - Number(other);

const refused = (people: Array<string>) => [409, JSON.stringify({ error: "not_a_reader", people })];

const NO_ROLES: AgentRoles = { reads: [], edits: [] };

const helpdesk = (model: PickedModel | null, roles: Partial<AgentRoles>, name = "Helpdesk") => ({
  name,
  face: "🛟",
  instructions: "Answer questions about money. Version one.",
  model,
  skillIds: [],
  access: { kind: "public" as const, reads: [], edits: [], ...roles },
});

async function create(
  maker: Person,
  workspaceId: string,
  model: PickedModel | null,
  roles: Partial<AgentRoles> = {},
  name?: string,
) {
  const target = { workspaceId, agentId: randomUUID() };
  await maker.ask(api.agents.create, target, helpdesk(model, roles, name));
  return target;
}
type Target = Awaited<ReturnType<typeof create>>;

async function start(
  asker: Person,
  { workspaceId, agentId }: Target,
  question: string,
  shared: boolean,
) {
  const thread = { workspaceId, conversationId: randomUUID() };
  await asker.ask(api.conversations.ask, thread, {
    files: [],
    skills: [],
    agentId,
    shared,
    question,
  });
  return thread;
}
type Thread = Awaited<ReturnType<typeof start>>;

const message = z.looseObject({ role: z.string(), content: z.unknown() });
/** The messages of every model request about a question, as text. */
const sentAbout = (question: string) =>
  requestsAbout(question).map(({ body }) =>
    z
      .object({ messages: z.array(message) })
      .parse(body)
      .messages.map(({ role, content }) => ({ role, text: String(content) })),
  );

const threadsWith = async (asker: Person, { workspaceId, agentId }: Target) =>
  (await asker.ask(api.threads.list, { workspaceId }, { agentId, place: "active", after: null }))
    .conversations;

const usable = async (asker: Person, workspaceId: string) =>
  (await asker.ask(api.agents.list, { workspaceId }, null))
    .filter(({ canUse }) => canUse)
    .map(({ name }) => name)
    .toSorted();

async function* follow(asker: Person, { workspaceId, conversationId }: Thread) {
  const response = await asker.send(
    "GET",
    `/api/workspaces/${workspaceId}/conversations/${conversationId}/stream`,
  );
  expect(response.status).toBe(200);
  let buffer = "";
  for await (const bytes of response.body ?? []) {
    buffer += Buffer.from(bytes).toString();
    const messages = buffer.split("\n\n");
    buffer = messages.pop() ?? "";
    for (const text of messages) {
      const [, data = ""] = /^data: (.*)\nid: \d+$/u.exec(text) ?? [];
      yield conversationContract.parse(JSON.parse(data));
    }
  }
}

/** Everything a person can try on an agent and one of its threads. */
const attempts = (asker: Person, target: Target, thread: Thread) => [
  asker.call(api.agents.read, target, null),
  asker.call(api.agents.listVersions, target, null),
  asker.call(
    api.conversations.ask,
    { ...thread, conversationId: randomUUID() },
    { files: [], skills: [], agentId: target.agentId, shared: true, question: "May I?" },
  ),
  asker.call(api.conversations.read, thread, null),
  asker.call(api.conversations.say, thread, {
    files: [],
    skills: [],
    id: randomUUID(),
    text: "More",
  }),
  asker.call(api.runs.stop, thread, { runId: randomUUID() }),
  asker.call(api.conversations.readStepResults, { ...thread, position: "2" }, null),
  asker.send(
    "GET",
    `/api/workspaces/${thread.workspaceId}/conversations/${thread.conversationId}/stream`,
  ),
];

describe.concurrent("a public agent", () => {
  it("answers everyone who may use it from the pages its own roles open", async () => {
    const { workspaceId, owner, finance, model } = await team();
    const everything = await addRole(owner, workspaceId, "Everything", [jay], true);
    await addPage(owner, workspaceId, {
      title: "Payroll",
      body: "Zebra bonuses are due in May.",
      access: { kind: "selected", readerIds: [], roleIds: [finance] },
    });
    // Alex and Jay can open this one themselves. No agent reads it for them.
    await addPage(owner, workspaceId, {
      title: "Bonuses of Alex and Jay",
      body: "Okapi bonuses are due in June.",
      access: { kind: "selected", readerIds: [alex.id, jay.id], roleIds: [] },
    });
    const [withFinance, withoutRole, withEverything] = [
      await create(owner, workspaceId, model, { reads: [finance] }, "Finance desk"),
      await create(owner, workspaceId, model, {}, "Front desk"),
      await create(owner, workspaceId, model, { reads: [everything] }, "Archive"),
    ];
    await expect(usable(jay, workspaceId)).resolves.toEqual([
      "Archive",
      "Finance desk",
      "Front desk",
    ]);
    await expect(usable(alex, workspaceId)).resolves.toEqual(["Front desk"]);
    await expect(usable(kim, workspaceId)).resolves.toEqual(["Front desk"]);

    const tag = workspaceId.slice(0, 4);
    let questions = 0;
    /** Which of the two pages the model was shown, and what it was told first. */
    const asked = async (asker: Person, target: Target, shared: boolean) => {
      questions += 1;
      // Ten runs ask at the same time, and only the question tells their requests apart.
      const question = `Bonuses ${tag} ${questions}?`;
      const thread = await start(asker, target, question, shared);
      const { events } = await untilRun(asker, thread, "complete");
      const sent = JSON.stringify(sentAbout(question));
      const shown = ["Zebra", "Okapi"].filter((word) => sent.includes(word));
      // The person sees nothing that the model was not shown.
      const seen = ["Zebra", "Okapi"].filter((word) => JSON.stringify(events).includes(word));
      expect(seen.filter((word) => !shown.includes(word))).toEqual([]);
      return { shown, told: sentAbout(question)[0]?.[0]?.text };
    };
    const cases = [
      [jay, withFinance, ["Zebra"]],
      [owner, withFinance, ["Zebra"]],
      [jay, withoutRole, []],
      [alex, withoutRole, []],
      [jay, withEverything, ["Zebra", "Okapi"]],
    ] as const;
    await Promise.all(
      [true, false].flatMap((shared) =>
        cases.map(async ([asker, target, shown]) => {
          await expect(asked(asker, target, shared)).resolves.toMatchObject({ shown });
        }),
      ),
    );
    const { told } = await asked(jay, withFinance, true);
    expect(told).toMatch(/You are "Finance desk".*your own access.*Several people.*Version one/su);
    // It names who asked only for their clock.
    expect(told?.replace("that of Jay, for whom you work now", "")).not.toMatch(/Jay|Mira/u);
    const alone = await asked(jay, withFinance, false);
    expect(alone.told).toMatch(/Only Jay writes in this thread/u);

    for (const target of [withFinance, withEverything]) {
      for (const asker of [alex, kim]) {
        const refused = asker.call(
          api.conversations.ask,
          { workspaceId, conversationId: randomUUID() },
          {
            files: [],
            skills: [],
            agentId: target.agentId,
            shared: true,
            question: `Bonuses ${tag} refused?`,
          },
        );
        await expect(outcome(refused)).resolves.toEqual(problem(404, "not_found"));
      }
    }
    expect(requestsAbout(`Bonuses ${tag} refused?`)).toEqual([]);
  });

  it("looks the same as none to someone without its roles", async () => {
    const { workspaceId, finance, model } = await team();
    const target = await create(jay, workspaceId, model, { reads: [finance] });
    const thread = await start(jay, target, "Is anyone there?", true);
    await untilRun(jay, thread, "complete");
    const nothing = [
      { workspaceId, agentId: randomUUID() },
      { workspaceId, conversationId: randomUUID() },
    ] as const;
    const real = await Promise.all(attempts(alex, target, thread).map(outcome));
    expect(real).toEqual(await Promise.all(attempts(alex, ...nothing).map(outcome)));
    expect(real).toEqual(real.map(() => problem(404, "not_found")));
    await expect(threadsWith(alex, target)).resolves.toEqual([]);
    const { agents, conversations } = await stored(workspaceId);
    expect([agents.length, conversations.length]).toEqual([1, 1]);
  });

  it("shows an Only me thread to its person alone, and tells nobody else what it says", async () => {
    const { workspaceId, owner, finance, model } = await team();
    await saveRole(owner, workspaceId, finance, "Finance", [jay, alex]);
    const target = await create(jay, workspaceId, model, { reads: [finance] });
    const secret = `Okapi ${workspaceId.slice(0, 6)}`;
    const mine = await start(jay, target, `${secret}, only for me?`, false);
    // The list has the latest activity first, so the first run ends before the second begins.
    await untilRun(jay, mine, "complete");
    const ours = await start(jay, target, "Zebra, for all of us?", true);
    await untilRun(jay, ours, "complete");

    for (const other of [alex, kim, owner]) {
      const tried = await Promise.all(
        [
          other.call(api.conversations.read, mine, null),
          other.call(api.conversations.say, mine, {
            files: [],
            skills: [],
            id: randomUUID(),
            text: "More",
          }),
          other.call(api.runs.stop, mine, { runId: randomUUID() }),
          other.call(api.conversations.readStepResults, { ...mine, position: "2" }, null),
          other.send(
            "GET",
            `/api/workspaces/${workspaceId}/conversations/${mine.conversationId}/stream`,
          ),
        ].map(outcome),
      );
      expect(tried).toEqual(tried.map(() => problem(404, "not_found")));
    }
    const ids = async (asker: Person) => (await threadsWith(asker, target)).map(({ id }) => id);
    await expect(ids(jay)).resolves.toEqual([ours.conversationId, mine.conversationId]);
    await expect(ids(alex)).resolves.toEqual([ours.conversationId]);
    await expect(ids(owner)).resolves.toEqual([ours.conversationId]);
    await expect(threadsWith(jay, target)).resolves.toMatchObject([
      { shared: true, starter: "Jay", isYours: true },
      { shared: false, starter: "Jay", isYours: true },
    ]);
    await expect(threadsWith(alex, target)).resolves.toMatchObject([
      { shared: true, starter: "Jay", isYours: false },
    ]);

    const question = `What did Jay ask ${workspaceId.slice(0, 6)}?`;
    await say(alex, ours, question);
    await untilRun(alex, ours, "complete");
    expect(sentAbout(question).length).toBeGreaterThan(0);
    expect(JSON.stringify(sentAbout(question))).not.toContain(secret);
    expect(JSON.stringify(await read(alex, ours))).not.toContain(secret);
  });

  it("puts what two people write at once into one run, with their names, in one order", async () => {
    const { workspaceId, owner, finance, model } = await team("steps-2");
    const target = await create(owner, workspaceId, model, { reads: [finance] });
    const tag = workspaceId;
    const thread = await start(jay, target, `First ${tag}`, true);
    await untilRun(jay, thread, "complete");

    const [hers, his] = [`From Mira ${tag}`, `From Jay ${tag}`];
    const held = holdAfter(tag, "Done");
    await Promise.all([say(owner, thread, hers), say(jay, thread, his)]);
    held.release();
    const seen = await untilRun(owner, thread, "complete");
    expect(await read(jay, thread)).toEqual(seen);
    const { runs } = await stored(workspaceId);
    expect(runs).toHaveLength(2);
    await expect(jobsOf(thread)).resolves.toHaveLength(2);

    expect(seen.names).toEqual({ [jay.id]: "Jay", [owner.id]: "Mira" });
    const written = seen.events.flatMap((event) =>
      event.kind === "question" || event.kind === "message"
        ? [`${seen.names[event.by]}: ${event.text}`]
        : [],
    );
    expect(written).toHaveLength(3);
    expect(new Set(written)).toEqual(
      new Set([`Jay: First ${tag}`, `Mira: ${hers}`, `Jay: ${his}`]),
    );
    const last = sentAbout(hers).findLast((messages) => JSON.stringify(messages).includes(his));
    expect(last?.filter(({ role }) => role === "user").map(({ text }) => text)).toEqual(written);
  });

  it("starts nothing for a message to a teammate, and shows it to the model later", async () => {
    const { workspaceId, owner, finance, model } = await team();
    const target = await create(owner, workspaceId, model, { reads: [finance] });
    const tag = workspaceId.slice(0, 6);
    const thread = await start(jay, target, `First ${tag}`, true);
    await untilRun(jay, thread, "complete");
    const before = sentAbout(tag).length;

    const id = randomUUID();
    const note = `@Jay can you check ${tag}?`;
    for (const _ of [1, 2]) {
      await expect(noteFor(owner, thread, jay, note, id)).resolves.toMatchObject({
        run: { status: "complete" },
        events: expect.arrayContaining([
          expect.objectContaining({ kind: "note", text: note, by: owner.id, to: [jay.id] }),
        ]),
      });
    }
    const { runs, log } = await stored(workspaceId);
    expect([runs.length, log.filter(({ kind }) => kind === "note").length]).toEqual([1, 1]);
    await expect(jobsOf(thread)).resolves.toHaveLength(1);
    expect(sentAbout(tag)).toHaveLength(before);
    // Not a teammate, so it is for the agent.
    await say(jay, thread, `@nobody and ${tag}`);
    await untilRun(jay, thread, "complete");
    const users = sentAbout(tag)
      .at(-1)
      ?.filter(({ role }) => role === "user")
      .map(({ text }) => text);
    expect(users).toEqual([`Jay: First ${tag}`, `Mira to Jay: ${note}`, `Jay: @nobody and ${tag}`]);

    const alone = await start(jay, target, `Alone ${tag}`, false);
    await untilRun(jay, alone, "complete");
    await say(jay, alone, "@Mira is not here");
    await expect(untilRun(jay, alone, "complete")).resolves.toMatchObject({
      events: expect.arrayContaining([
        expect.objectContaining({ kind: "question", text: "@Mira is not here" }),
      ]),
    });
  });

  it("uses only the chosen ID even when two people have the same name", async () => {
    const { workspaceId, owner, model } = await team();
    const other = await person("Jay");
    await join(owner, workspaceId, other);
    const target = await create(owner, workspaceId, model);
    const text = "@Jay please look";
    const thread = await start(owner, target, text, true);
    const first = await untilRun(owner, thread, "complete");
    expect(first.events[0]).toMatchObject({ kind: "question", delegateTo: null });
    const id = randomUUID();
    const result = await noteFor(owner, thread, other, text, id);
    expect(result.events.at(-1)).toMatchObject({ kind: "note", to: [other.id] });
    for (const mention of [recipient(jay), undefined]) {
      await expect(
        outcome(
          owner.call(api.conversations.say, thread, { id, text, files: [], skills: [], mention }),
        ),
      ).resolves.toEqual(problem(409, "already_created"));
    }
    await expect(jobsOf(thread)).resolves.toHaveLength(1);
  });

  it("opens with words for a teammate, without work, and answers the first question after", async () => {
    const { workspaceId, owner, finance, model } = await team();
    const target = await create(owner, workspaceId, model, { reads: [finance] });
    const tag = workspaceId.slice(0, 6);
    const thread = { workspaceId, conversationId: randomUUID() };
    const note = `@Jay about ${tag}`;
    const input = {
      agentId: target.agentId,
      shared: true,
      question: note,
      files: [],
      skills: [],
      mention: recipient(jay),
    };
    for (const _ of [1, 2]) {
      await expect(owner.ask(api.conversations.ask, thread, input)).resolves.toMatchObject({
        shared: true,
        run: { status: "complete", used: { usd: null, tokens: 0 } },
        earlier: [],
        events: [{ position: 1, kind: "note", text: note, by: owner.id, to: [jay.id] }],
      });
    }
    await expect(
      outcome(
        owner.call(api.conversations.ask, thread, {
          ...input,
          mention: undefined,
          question: `Bonuses ${tag}?`,
        }),
      ),
    ).resolves.toEqual(problem(409, "already_created"));
    await expect(jobsOf(thread)).resolves.toEqual([]);
    expect(requestsAbout(tag)).toEqual([]);
    await expect(threadsWith(jay, target)).resolves.toMatchObject([
      { id: thread.conversationId, question: note, status: "complete", starter: "Mira" },
    ]);
    // More words for a teammate join the same run, which stays what it is.
    await noteFor(jay, thread, owner, `@Mira yes ${tag}`);
    await expect(read(jay, thread)).resolves.toMatchObject({ run: { status: "complete" } });
    await expect(jobsOf(thread)).resolves.toEqual([]);

    await say(jay, thread, `Bonuses ${tag}?`);
    const { earlier, events } = await untilRun(jay, thread, "complete");
    expect(earlier).toHaveLength(1);
    expect(events.map(({ kind }) => kind).slice(0, 3)).toEqual(["note", "note", "question"]);
    await expect(jobsOf(thread)).resolves.toHaveLength(1);
    const users = sentAbout(tag)
      .at(-1)
      ?.flatMap(({ role, text }) => (role === "user" ? [text] : []));
    expect(users).toEqual([
      `Mira to Jay: ${note}`,
      `Jay to Mira: @Mira yes ${tag}`,
      `Jay: Bonuses ${tag}?`,
    ]);

    // Alone, nobody else reads it, so it is a question.
    const alone = { workspaceId, conversationId: randomUUID() };
    await jay.ask(api.conversations.ask, alone, { ...input, shared: false, mention: undefined });
    await expect(untilRun(jay, alone, "complete")).resolves.toMatchObject({
      events: expect.arrayContaining([expect.objectContaining({ kind: "question", text: note })]),
    });
  });

  it("refuses words for someone who cannot open the thread, and names them", async () => {
    const { workspaceId, owner, finance, model } = await team();
    const [inside, outside] = await Promise.all([person("Ana Rivera"), person("Ana Berg")]);
    await join(owner, workspaceId, inside);
    await join(owner, workspaceId, outside);
    await saveRole(owner, workspaceId, finance, "Finance", [jay, inside]);
    const target = await create(owner, workspaceId, model, { reads: [finance] });
    const tag = workspaceId.slice(0, 6);
    // Alex and Ana Berg are not in Finance. Nothing is stored, and nobody is picked instead.
    const opening = { workspaceId, conversationId: randomUUID() };
    const input = { agentId: target.agentId, shared: true, files: [], skills: [] };
    for (const [question, who] of [
      [`@Alex about ${tag}`, alex],
      [`@Ana about ${tag}`, outside],
      [`@ana berg about ${tag}`, outside],
    ] as const) {
      await expect(
        outcome(
          jay.call(api.conversations.ask, opening, { ...input, question, mention: recipient(who) }),
        ),
      ).resolves.toEqual(refused([who === alex ? "Alex" : "Ana Berg"]));
    }
    await expect(threadsWith(jay, target)).resolves.toEqual([]);

    const thread = await start(jay, target, `First ${tag}`, true);
    await untilRun(jay, thread, "complete");
    const before = sentAbout(tag).length;
    const id = randomUUID();
    await expect(
      outcome(
        jay.call(api.conversations.say, thread, {
          id,
          files: [],
          skills: [],
          mention: recipient(outside),
          text: `@Ana look ${tag}`,
        }),
      ),
    ).resolves.toEqual(refused(["Ana Berg"]));
    await expect(read(jay, thread)).resolves.toMatchObject({ run: { status: "complete" } });
    expect((await read(jay, thread)).events.filter(({ kind }) => kind === "note")).toEqual([]);
    expect(sentAbout(tag)).toHaveLength(before);
    // The ID of the one who can read it goes through, also under the same ID.
    await expect(
      noteFor(jay, thread, inside, `@Ana Rivera look ${tag}`, id),
    ).resolves.toMatchObject({
      events: expect.arrayContaining([expect.objectContaining({ kind: "note", to: [inside.id] })]),
    });
    // The owner reads every page, so words for her always arrive.
    await noteFor(jay, thread, owner, `@Mira and you ${tag}`);
    await expect(jobsOf(thread)).resolves.toHaveLength(1);
  });

  it("opens with words for a teammate when the budget is used up, and asks for it at the question", async () => {
    const { workspaceId, owner, model } = await team("steps-1");
    const target = await create(owner, workspaceId, model);
    const tag = workspaceId.slice(0, 6);
    await untilRun(owner, await start(owner, target, `Spend ${tag}`, true), "complete");
    await setBudget(owner, workspaceId, { unit: "usd", amount: 0.000001 });
    await expect(
      outcome(
        jay.call(
          api.conversations.ask,
          { workspaceId, conversationId: randomUUID() },
          {
            agentId: target.agentId,
            shared: true,
            question: `More ${tag}?`,
            files: [],
            skills: [],
          },
        ),
      ),
    ).resolves.toEqual(refusedBy());
    const thread = { workspaceId, conversationId: randomUUID() };
    await expect(
      jay.ask(api.conversations.ask, thread, {
        files: [],
        agentId: target.agentId,
        shared: true,
        skills: [],
        mention: recipient(owner),
        question: `@Mira an idea ${tag}`,
      }),
    ).resolves.toMatchObject({ model, run: { status: "complete" }, events: [{ kind: "note" }] });
    await expect(
      outcome(
        jay.call(api.conversations.say, thread, {
          id: randomUUID(),
          text: `And ${tag}?`,
          files: [],
          skills: [],
        }),
      ),
    ).resolves.toEqual(refusedBy());
    await setBudget(owner, workspaceId, null);
    await say(jay, thread, `And ${tag}?`);
    await untilRun(jay, thread, "complete");
  });

  it("is shared or only for one person from its first question on", async () => {
    const { workspaceId, model } = await team();
    const target = await create(jay, workspaceId, model);
    const thread = { workspaceId, conversationId: randomUUID() };
    const input = {
      files: [],
      skills: [],
      agentId: target.agentId,
      shared: true,
      question: "Shared?",
    };
    await jay.ask(api.conversations.ask, thread, input);
    await expect(jay.ask(api.conversations.ask, thread, input)).resolves.toMatchObject({
      shared: true,
    });
    for (const again of [
      jay.call(api.conversations.ask, thread, { ...input, shared: false }),
      alex.call(api.conversations.ask, thread, input),
    ]) {
      await expect(outcome(again)).resolves.toEqual(problem(409, "already_created"));
    }
    const withPrivate = { workspaceId, conversationId: randomUUID() };
    await expect(
      outcome(
        jay.call(api.conversations.ask, withPrivate, {
          ...(await askingHelper(jay, workspaceId, "Private?")),
          shared: true,
        }),
      ),
    ).resolves.toEqual(problem(400, "invalid"));
  });
});

describe.concurrent("a run of a public agent", () => {
  it("goes on as the agent when the person who began it loses the role", async () => {
    const { workspaceId, owner, finance, model } = await team("steps-4");
    const target = await create(owner, workspaceId, model, { reads: [finance] });
    const [first, second] = ["step 1", "step 3"].map((it) =>
      holdAfter(`Shared ${workspaceId}`, it),
    );
    const apart = holdAfter(`Alone ${workspaceId}`, "step 3");
    const shared = await start(jay, target, `Shared ${workspaceId}`, true);
    const alone = await start(jay, target, `Alone ${workspaceId}`, false);
    const seen = [];
    for await (const { run } of follow(jay, shared)) {
      seen.push(run.status);
      first?.release();
      if (seen.length === 2) {
        await saveRole(owner, workspaceId, finance, "Finance", []);
      }
    }
    expect(seen.at(-1)).toBe("running");
    const tried = await Promise.all(attempts(jay, target, shared).map(outcome));
    expect(tried).toEqual(tried.map(() => problem(404, "not_found")));
    await expect(outcome(jay.call(api.conversations.read, alone, null))).resolves.toEqual(
      problem(404, "not_found"),
    );
    second?.release();
    apart.release();

    await expect(untilRun(owner, shared, "complete")).resolves.toMatchObject({
      names: { [jay.id]: "Jay" },
    });
    await saveRole(owner, workspaceId, finance, "Finance", [jay]);
    await expect(untilRun(jay, alone, "complete")).resolves.toMatchObject({ shared: false });
    await expect(jobsOf(shared)).resolves.toMatchObject([{ state: "completed" }]);
  });

  it("finishes when its person leaves, and their Only me thread goes with them", async () => {
    const { workspaceId, owner, finance, model } = await team("steps-4");
    const target = await create(owner, workspaceId, model, { reads: [finance] });
    const held = holdAfter(`Shared ${workspaceId}`, "step 2");
    holdAfter(`Alone ${workspaceId}`, "step 2");
    const shared = await start(jay, target, `Shared ${workspaceId}`, true);
    const alone = await start(jay, target, `Alone ${workspaceId}`, false);
    let running = false;
    for await (const { events, run } of follow(jay, shared)) {
      if (events.some((event) => event.position > 1)) {
        running = run.status === "running";
        await owner.ask(api.people.remove, { workspaceId, userId: jay.id }, null);
        break;
      }
    }
    expect(running).toBe(true);
    held.release();
    const { conversations } = await stored(workspaceId);
    expect(conversations.map(({ id }) => id)).toEqual([shared.conversationId]);
    await expect(untilRun(owner, shared, "complete")).resolves.toMatchObject({
      names: { [jay.id]: "Jay" },
      run: { status: "complete" },
    });
    await vi.waitFor(() => expect(jobsOf(alone)).resolves.toMatchObject([{ state: "completed" }]));
    await expect(threadsWith(owner, target)).resolves.toMatchObject([
      { id: shared.conversationId, starter: "Jay" },
    ]);
    await say(owner, shared, "And then?");
    await expect(untilRun(owner, shared, "complete")).resolves.toMatchObject({
      names: { [jay.id]: "Jay", [owner.id]: "Mira" },
      earlier: [{ status: "complete" }],
    });
  });

  it("no longer finds a page once the agent has lost the role that opened it", async () => {
    const { workspaceId, owner, finance, model } = await team("steps-5");
    const target = await create(owner, workspaceId, model, { reads: [finance] });
    const page = await addPage(owner, workspaceId, {
      title: "Every step",
      body: "Zebra bonuses at step 1, step 2, step 3, step 4 and step 5.",
      access: { kind: "selected", readerIds: [], roleIds: [finance] },
    });
    const question = `Which steps ${workspaceId}?`;
    const held = holdAfter(question, "step 2");
    const thread = await start(jay, target, question, true);
    await held.entered;
    // Kim is an admin without Finance, and gives the agent no role at all.
    await kim.ask(api.agents.setRoles, target, {
      ...NO_ROLES,
      base: { reads: [finance], edits: [] },
    });
    held.release();
    await untilRun(jay, thread, "complete");
    const results = sentAbout(question)
      .at(-1)
      ?.filter(({ role }) => role === "tool")
      .map(({ text }) => text.includes(page.id));
    expect(results).toHaveLength(5);
    expect([results?.[0], results?.at(-1)]).toEqual([true, false]);
    await expect(read(alex, thread)).resolves.toMatchObject({ run: { status: "complete" } });
  });

  it("ends an open stream for someone who loses the role while nothing runs", async () => {
    const { workspaceId, owner, finance, model } = await team();
    const target = await create(owner, workspaceId, model, { reads: [finance] });
    const thread = await start(jay, target, "Anything?", true);
    await untilRun(jay, thread, "complete");
    const seen = [];
    for await (const { events } of follow(jay, thread)) {
      seen.push(events.length);
      if (seen.length === 1) {
        await say(owner, thread, "Something new");
      }
      if (events.some((event) => event.kind === "question" && event.by === owner.id)) {
        await saveRole(owner, workspaceId, finance, "Finance", []);
      }
    }
    expect(seen.length).toBeGreaterThan(1);
  });

  it("ends a quiet stream soon after its reader signed out", async () => {
    const { workspaceId, owner, model } = await team();
    const target = await create(owner, workspaceId, model);
    const thread = await start(owner, target, "Anything?", true);
    await untilRun(owner, thread, "complete");
    let signedOut = 0;
    for await (const _ of follow(owner, thread)) {
      await owner.send("POST", "/api/auth/sign-out", {});
      signedOut = Date.now();
    }
    expect(Date.now() - signedOut).toBeLessThan(5000);
  });

  it("ends a stream soon after its reader signed out, also while the model says nothing", async () => {
    const { workspaceId, owner, model } = await team("silent");
    const target = await create(owner, workspaceId, model);
    const thread = await start(owner, target, `Slowly ${workspaceId}`, true);
    let signedOut = 0;
    for await (const { run } of follow(owner, thread)) {
      if (run.status === "running" && signedOut === 0) {
        // The model never says a word, so nothing changes from here on.
        await sleep(1500);
        await owner.send("POST", "/api/auth/sign-out", {});
        signedOut = Date.now();
      }
    }
    expect(signedOut).toBeGreaterThan(0);
    expect(Date.now() - signedOut).toBeLessThan(3000);
    await jay.ask(api.runs.stop, thread, { runId: (await read(jay, thread)).run.id });
  });

  it("follows a quiet thread, and sends only what is new after some looks at nothing", async () => {
    const { workspaceId, owner, model } = await team();
    const target = await create(owner, workspaceId, model);
    const thread = await start(owner, target, "Anything?", true);
    await untilRun(owner, thread, "complete");
    const stream = follow(jay, thread);
    const first = await stream.next();
    // Two looks find nothing before the next words arrive.
    await sleep(4500);
    await noteFor(owner, thread, jay, "@Jay look");
    const second = await stream.next();
    await stream.return(undefined);
    expect([first.value?.events.length, second.value?.events]).toEqual([
      3,
      [expect.objectContaining({ position: 4, kind: "note" })],
    ]);
  });
});

describe.concurrent("the roles of a public agent", () => {
  it("are changed by admins and by people with a role that edits it, not by whoever made it", async () => {
    const { workspaceId, owner, finance, model } = await team();
    const editors = await addRole(owner, workspaceId, "Editors", [jay]);
    const target = await create(alex, workspaceId, model, { edits: [editors] });
    const agent = (reader: Person) => reader.ask(api.agents.read, target, null);
    await expect(agent(alex)).resolves.toMatchObject({
      access: { kind: "public", reads: [], edits: [editors] },
      creator: { name: "Alex" },
      canEdit: false,
      canUse: true,
      shares: [],
    });
    const { newest } = await agent(alex);
    const saved = (editor: Person, instructions: string) =>
      editor.call(api.agents.save, target, {
        skillIds: [],
        name: "Helpdesk",
        face: "🛟",
        instructions,
        model,
        base: { version: 1, name: "Helpdesk", face: "🛟" },
      });
    for (const refused of [
      saved(alex, "Mine."),
      alex.call(api.agents.setRoles, target, { ...NO_ROLES, base: NO_ROLES }),
      alex.call(api.agents.restore, { ...target, number: "1" }, { base: newest.number }),
      alex.call(api.agents.delete, target, null),
      alex.call(api.agents.share, target, { userIds: [kim.id] }),
    ]) {
      await expect(outcome(refused)).resolves.toEqual(problem(403, "forbidden"));
    }
    expect((await saved(jay, "Version two.")).status).toBe(200);
    // Editors give any role, also one they are not in. Jay edits it afterwards and cannot ask it.
    const legal = await addRole(owner, workspaceId, "Legal", []);
    await expect(
      jay.ask(api.agents.setRoles, target, {
        reads: [legal, finance],
        edits: [editors],
        base: { reads: [], edits: [editors] },
      }),
    ).resolves.toMatchObject({ canEdit: true, canUse: false, yours: null });
    await expect(usable(alex, workspaceId)).resolves.toEqual([]);
    await expect(outcome(alex.call(api.agents.read, target, null))).resolves.toEqual(
      problem(404, "not_found"),
    );
    await expect(
      kim.ask(api.agents.setRoles, target, {
        ...NO_ROLES,
        base: { reads: [legal, finance], edits: [editors] },
      }),
    ).resolves.toMatchObject({ canEdit: true, canUse: true });
    await expect(outcome(saved(jay, "Version three."))).resolves.toEqual(problem(403, "forbidden"));
    await expect(
      outcome(jay.call(api.agents.share, target, { userIds: [alex.id] })),
    ).resolves.toEqual(problem(403, "forbidden"));
    await expect(
      outcome(kim.call(api.agents.share, target, { userIds: [alex.id] })),
    ).resolves.toEqual(problem(400, "invalid"));

    const { events } = await stored(workspaceId);
    expect(events.filter(({ kind }) => kind === "agent.roles_changed")).toMatchObject([
      { actorId: jay.id, detail: { agentId: target.agentId, reads: [legal, finance] } },
      { actorId: kim.id, detail: { agentId: target.agentId, reads: [], edits: [] } },
    ]);
  });

  it("are saved by one of two editors who chose at once, and the other hears of it", async () => {
    const { workspaceId, owner, finance, model } = await team();
    const legal = await addRole(owner, workspaceId, "Legal", []);
    const target = await create(owner, workspaceId, model);
    const save = (editor: Person, reads: Array<string>, base = NO_ROLES) =>
      outcome(editor.call(api.agents.setRoles, target, { reads, edits: [], base }));
    const answers = await Promise.all([save(owner, [finance]), save(kim, [legal])]);
    expect(answers.map(([status]) => status).toSorted(byNumber)).toEqual([200, 409]);
    expect(answers.find(([status]) => status === 409)).toEqual(problem(409, "changed_elsewhere"));
    const { access } = await owner.ask(api.agents.read, target, null);
    expect(access).toMatchObject({ edits: [] });
    const [kept] = access.kind === "public" ? access.reads : [];
    // Saving the same again is no conflict, and naming what is there now saves over it.
    expect((await save(kim, [kept ?? ""]))[0]).toBe(200);
    expect((await save(kim, [finance, legal], { reads: [kept ?? ""], edits: [] }))[0]).toBe(200);
    const { events } = await stored(workspaceId);
    expect(events.filter(({ kind }) => kind === "agent.roles_changed")).toHaveLength(2);
  });

  it("never come to a private agent, and no agent changes its kind", async () => {
    const { workspaceId, owner, finance, model } = await team();
    const desk = await create(owner, workspaceId, model, { reads: [finance] });
    const mine = { workspaceId, agentId: randomUUID() };
    await owner.ask(api.agents.create, mine, {
      ...helpdesk(model, {}),
      access: { kind: "private" },
    });
    const kindOf = async (target: typeof mine) =>
      (await owner.ask(api.agents.read, target, null)).access.kind;
    const roles = { reads: [finance], edits: [], base: NO_ROLES };
    await expect(outcome(owner.call(api.agents.setRoles, mine, roles))).resolves.toEqual(
      problem(400, "invalid"),
    );
    // Editing takes the rest of what creating does, so someone could send the access too.
    for (const [target, kind] of [
      [desk, "private"],
      [mine, "public"],
    ] as const) {
      const { name, face, newest } = await owner.ask(api.agents.read, target, null);
      const edit = {
        ...helpdesk(model, {}),
        instructions: "Version two.",
        access: { kind, reads: [], edits: [] },
        base: { version: newest.number, name, face },
      };
      await owner.ask(api.agents.save, target, edit);
      await expect(
        unrestricted(async (tx) => {
          await tx.$executeRaw`SET LOCAL ROLE company_app`;
          await tx.$executeRaw`UPDATE "agent" SET "kind" = ${kind}::agent_kind WHERE "id" = ${target.agentId}::uuid`;
        }),
      ).rejects.toThrow("permission denied");
    }
    await expect(Promise.all([kindOf(desk), kindOf(mine)])).resolves.toEqual(["public", "private"]);
  });

  it("are part of what a repeated creation has to say again", async () => {
    const { workspaceId, owner, finance, model } = await team();
    const target = { workspaceId, agentId: randomUUID() };
    const said = helpdesk(model, { reads: [finance, finance] });
    const make = (input: CreateAgentInput) => outcome(owner.call(api.agents.create, target, input));
    expect((await make(said))[0]).toBe(200);
    expect((await make(said))[0]).toBe(200);
    for (const other of [
      helpdesk(model, {}),
      helpdesk(model, { reads: [finance], edits: [finance] }),
      { ...said, access: { kind: "private" as const } },
    ]) {
      await expect(make(other)).resolves.toEqual(problem(409, "already_created"));
    }
    await expect(owner.ask(api.agents.read, target, null)).resolves.toMatchObject({
      access: { kind: "public", reads: [finance], edits: [] },
    });
  });

  it("let an admin without them edit the agent, and the next run uses what they saved", async () => {
    const { workspaceId, owner, finance } = await team();
    const model = await pickModel(owner, workspaceId, "obeys");
    const target = await create(jay, workspaceId, model, { reads: [finance] });
    await expect(kim.ask(api.agents.read, target, null)).resolves.toMatchObject({
      canEdit: true,
      canUse: false,
      yours: null,
    });
    await kim.ask(api.agents.save, target, {
      skillIds: [],
      name: "Helpdesk",
      face: "🛟",
      instructions: "Say “Saved by Kim.”",
      model,
      base: { version: 1, name: "Helpdesk", face: "🛟" },
    });
    await expect(
      outcome(
        kim.call(
          api.conversations.ask,
          { workspaceId, conversationId: randomUUID() },
          { files: [], skills: [], agentId: target.agentId, shared: true, question: "Kim?" },
        ),
      ),
    ).resolves.toEqual(problem(404, "not_found"));
    const thread = await start(jay, target, "What now?", true);
    await expect(untilRun(jay, thread, "complete")).resolves.toMatchObject({
      events: [{ kind: "question" }, { kind: "step", text: "Saved by Kim." }],
    });
  });

  it("have to leave the agent to whoever saves them", async () => {
    const { workspaceId, owner, finance, model } = await team();
    const editors = await addRole(owner, workspaceId, "Editors", [alex]);
    const elsewhere = await addRole(owner, await found(owner), "Finance", []);
    for (const roles of [
      { reads: [finance] },
      { reads: [randomUUID()] },
      { reads: [elsewhere] },
      { edits: [elsewhere] },
    ]) {
      const refused = alex.call(
        api.agents.create,
        { workspaceId, agentId: randomUUID() },
        helpdesk(model, roles),
      );
      await expect(outcome(refused)).resolves.toEqual(problem(400, "invalid"));
    }
    await expect(stored(workspaceId)).resolves.toMatchObject({ agents: [] });
    // With a role that edits it, Alex keeps an agent that he cannot ask.
    const target = await create(alex, workspaceId, model, { reads: [finance], edits: [editors] });
    await expect(alex.ask(api.agents.read, target, null)).resolves.toMatchObject({
      canEdit: true,
      canUse: false,
    });
    for (const roles of [
      { reads: [finance], edits: [] },
      { reads: [elsewhere], edits: [editors] },
      { reads: [], edits: [randomUUID()] },
    ]) {
      const base = { reads: [finance], edits: [editors] };
      await expect(
        outcome(alex.call(api.agents.setRoles, target, { ...roles, base })),
      ).resolves.toEqual(problem(400, "invalid"));
    }
    await expect(alex.ask(api.agents.read, target, null)).resolves.toMatchObject({
      access: { reads: [finance], edits: [editors] },
    });
    const mine = { workspaceId, agentId: randomUUID() };
    await alex.ask(api.agents.create, mine, {
      ...helpdesk(model, {}),
      access: { kind: "private" },
    });
    await expect(
      outcome(alex.call(api.agents.setRoles, mine, { ...NO_ROLES, base: NO_ROLES })),
    ).resolves.toEqual(problem(400, "invalid"));
  });

  it("keep a role from being deleted, and the answer names the agents", async () => {
    const { workspaceId, owner, finance, model } = await team();
    const editors = await addRole(owner, workspaceId, "Editors", [jay]);
    const [reading, edited] = [
      await create(jay, workspaceId, model, { reads: [finance] }, "Payroll desk"),
      await create(jay, workspaceId, model, { edits: [editors, finance] }, "Front desk"),
    ];
    const remove = (roleId: string) =>
      owner.call(api.people.deleteReadRole, { workspaceId, roleId }, null);
    await expect(outcome(remove(finance))).resolves.toEqual([
      409,
      JSON.stringify({ error: "role_held", agents: ["Front desk", "Payroll desk"] }),
    ]);
    await expect(outcome(remove(editors))).resolves.toEqual([
      409,
      JSON.stringify({ error: "role_held", agents: ["Front desk"] }),
    ]);
    await owner.ask(api.agents.setRoles, edited, {
      ...NO_ROLES,
      base: { reads: [], edits: [editors, finance] },
    });
    await owner.ask(api.agents.delete, reading, null);
    expect((await remove(finance)).status).toBe(200);
    expect((await remove(editors)).status).toBe(200);
    await expect(stored(workspaceId)).resolves.toMatchObject({ roles: [] });
  });

  it("read every page when one of them does", async () => {
    const { workspaceId, owner, model } = await team();
    const everything = await addRole(owner, workspaceId, "Everything", [alex], true);
    const page = await addPage(owner, workspaceId, {
      title: "Board",
      body: "Zebra minutes.",
      access: { kind: "selected", readerIds: [owner.id], roleIds: [] },
    });
    // The role opens every page to Alex too, like to the owner.
    await expect(
      alex.ask(api.pages.read, { workspaceId, pageId: page.id }, null),
    ).resolves.toMatchObject({ title: "Board" });
    await expect(
      outcome(jay.call(api.pages.read, { workspaceId, pageId: page.id }, null)),
    ).resolves.toEqual(problem(404, "not_found"));
    const target = await create(alex, workspaceId, model, { reads: [everything] });
    const thread = await start(alex, target, `Minutes ${workspaceId.slice(0, 4)}?`, true);
    expect(JSON.stringify(await untilRun(alex, thread, "complete"))).toContain("Zebra");
    await expect(usable(jay, workspaceId)).resolves.toEqual([]);

    await saveRole(owner, workspaceId, everything, "Everything", [alex], false);
    await expect(
      outcome(alex.call(api.pages.read, { workspaceId, pageId: page.id }, null)),
    ).resolves.toEqual(problem(404, "not_found"));
    await say(alex, thread, `Minutes again ${workspaceId.slice(0, 4)}?`);
    const { events } = await untilRun(alex, thread, "complete");
    expect(events.at(-1)).toMatchObject({ kind: "step", text: "The pages do not say." });
  });
});
