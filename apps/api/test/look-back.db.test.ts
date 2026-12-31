import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { api } from "@company/shared";
import type { Budget, PickedModel } from "@company/shared";
import { beforeAll, describe, expect, it, onTestFinished } from "vite-plus/test";
import {
  modelServer,
  read,
  requestsAbout,
  say,
  setBudget,
  setPersonBudget,
  stored,
  unrestricted,
  untilBlocked,
  untilRun,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import {
  changing,
  creating,
  doing,
  later,
  lessonsIn,
  loading,
  skillsNamed,
  tell,
  undo,
} from "./learning-harness.ts";
import type { Call } from "./learning-harness.ts";
import { addAgent, addSkill, requestsOf, skillTeam, unique } from "./skill-harness.ts";
import { HOUR, inTime, organize, threadOf } from "./threads.ts";
import type { Move } from "./threads.ts";

let mira: Person;
let jay: Person;
let workspaceId: string;
let model: PickedModel;

beforeAll(async () => {
  ({ mira, jay, workspaceId, model } = await skillTeam("learner"));
  await work({ limits: { quiet: 0, lookBackSteps: 3 } });
});

const search: Call = { name: "search_pages", input: { query: "figures" } };
/** Three steps, so that the agent looks back. */
const longer = (...found: Array<Call | Array<Call>>) => doing(search, search) + later(...found);

const make = (maker: Person, kind: "private" | "public" = "public", skillIds: Array<string> = []) =>
  addAgent(maker, workspaceId, model, skillIds, kind, `Helper ${unique()}`);

async function begin(asker: Person, agentId: string, question: string, shared = true) {
  const target = { workspaceId, conversationId: randomUUID() };
  await asker.ask(api.conversations.ask, target, {
    agentId,
    shared,
    question,
    files: [],
    skills: [],
  });
  return target;
}
const isLookBack = ({ body }: { body: unknown }) =>
  (JSON.stringify(body) ?? "").includes("Look back at the thread above.");
const lookBacksAbout = (words: string) => requestsAbout(words).filter(isLookBack);

const lookBackJobs = ({ conversationId }: Target) =>
  unrestricted(
    (tx) => tx.$queryRaw<Array<{ state: string }>>`
      SELECT state::text FROM pgboss.job
      WHERE name = 'look-backs' AND data->>'conversationId' = ${conversationId}`,
  );
/** Waits until nothing more is planned for the thread. */
const settled = async (target: Target, count = 1) => {
  await expect
    .poll(async () => (await lookBackJobs(target)).map(({ state }) => state), { timeout: 30_000 })
    .toEqual(Array.from({ length: count }, () => "completed"));
};
/** Keeps the next look back about these words waiting for its model. */
function holdLookBack(words: string) {
  const { promise, resolve } = Promise.withResolvers<void>();
  modelServer.holdNext(
    (request) => isLookBack({ body: request }) && JSON.stringify(request).includes(words),
    () => promise,
  );
  // One that a failed test leaves behind would keep the worker from all that come after it.
  onTestFinished(() => {
    resolve();
  });
  return resolve;
}

describe("looking back", () => {
  it("improves the skill that was used, once, and says so in the thread", async () => {
    const name = unique();
    const agentId = await make(mira);
    const target = await begin(mira, agentId, doing(creating(name, "Sort by date.")));
    await untilRun(mira, target, "complete");
    const before = (await read(mira, target)).events.length;
    await tell(
      mira,
      target,
      longer(loading(name), changing(name, "date", "amount"), changing(name, "amount", "name")),
    );
    await settled(target);
    const { events, run } = await read(mira, target);
    expect(run.status).toBe("complete");
    expect(lessonsIn(events.slice(before))).toMatchObject([
      { name, change: { of: "skill", from: 1, to: 2 } },
    ]);
    expect(lookBacksAbout(name)).toHaveLength(2);
    const [skill] = await skillsNamed(workspaceId, name);
    expect(skill?.versions.map(({ body }) => body)).toEqual(["Sort by date.", "Sort by amount."]);

    // What came before does not count again.
    await tell(mira, target, "Thanks");
    expect(await lookBackJobs(target)).toHaveLength(1);
    // The agent never hears its own look back as words of a person.
    expect(JSON.stringify(requestsAbout("Thanks").at(-1)?.body)).not.toContain("Look back");
  });

  it("does nothing when nothing is worth keeping, also when a tool failed all along", async () => {
    const words = unique();
    const broken: Call = { name: "load_skill", input: { name: words } };
    const target = await begin(mira, await make(mira), doing(broken, broken, broken));
    const { events } = await untilRun(mira, target, "complete");
    await settled(target);
    const [asked, ...more] = lookBacksAbout(words);
    expect(more).toEqual([]);
    expect(JSON.stringify(asked?.body)).toContain(
      "that a tool, website or connection is broken or cannot do something",
    );
    expect((await read(mira, target)).events).toEqual(events);
    await expect(skillsNamed(workspaceId, words)).resolves.toEqual([]);
    await tell(mira, target, "Thanks");
    expect(await lookBackJobs(target)).toHaveLength(1);
  });

  it("happens only after longer work that nobody else has the result of", async () => {
    const name = unique();
    const found = later(creating(name, "Go"));
    const agentId = await make(mira);
    const short = await begin(mira, agentId, doing(search) + found);
    // Only Mira reads this thread, and everyone who can use the agent reads its skills.
    const own = await begin(mira, agentId, longer(creating(name, "Go")), false);
    const off = await make(mira);
    await mira.ask(api.learning.setLearns, { workspaceId, agentId: off }, { learns: false });
    const silent = await begin(mira, off, longer(creating(name, "Go")));
    const task = { title: "Figures", task: longer(creating(name, "Go")) };
    const caller = await begin(
      mira,
      agentId,
      doing({ name: "delegate", input: { tasks: [task] } }),
    );
    await expect
      .poll(async () => (await read(mira, caller)).tasks.map(({ state }) => state), {
        timeout: 30_000,
      })
      .toEqual(["complete"]);
    const child = (await read(mira, caller)).tasks[0]?.conversationId ?? "";
    for (const target of [short, own, silent]) {
      await untilRun(mira, target, "complete");
      expect(await lookBackJobs(target)).toEqual([]);
    }
    expect(await lookBackJobs({ workspaceId, conversationId: child })).toEqual([]);
    await expect(skillsNamed(workspaceId, name)).resolves.toEqual([]);
  });

  it("waits for the tasks that are still under way", async () => {
    const words = unique();
    const { promise, resolve } = Promise.withResolvers<void>();
    modelServer.holdNext(
      // The task, and not the request that hands it over.
      ({ messages: [, asked] }) =>
        String(asked?.content).includes(`Count ${words}`) &&
        !String(asked?.content).includes("Do: "),
      () => promise,
    );
    const hand = {
      name: "delegate",
      input: { tasks: [{ title: "Count", task: `Count ${words}` }] },
    };
    const target = await begin(mira, await make(mira), doing(search, search, hand));
    await untilRun(mira, target, "complete");
    expect(await lookBackJobs(target)).toEqual([]);
    resolve();
    await settled(target);
  });

  it("changes one skill, also when the model asks for two at once", async () => {
    const [first, second] = [unique(), unique()];
    const both = [creating(first, "Go"), creating(second, "Go")];
    const target = await begin(mira, await make(mira), longer(both));
    await settled(target);
    expect(lessonsIn((await read(mira, target)).events).map(({ name }) => name)).toEqual([first]);
    await expect(skillsNamed(workspaceId, second)).resolves.toEqual([]);
  });

  it("saves for the person a private agent works for", async () => {
    const name = unique();
    const agentId = await make(mira, "private");
    await mira.ask(api.agents.share, { workspaceId, agentId }, { userIds: [jay.id] });
    const target = await begin(jay, agentId, longer(creating(name, "Go")), false);
    await settled(target);
    const [skill, ...more] = await skillsNamed(workspaceId, name);
    expect(more).toEqual([]);
    expect(skill).toMatchObject({ userId: jay.id, agentId: null, createdBy: agentId });
  });

  it("never offers or calls a connected tool or reads a server skill while looking back", async () => {
    const agentId = await make(mira);
    const serverId = randomUUID();
    const params = { workspaceId, serverId };
    await mira.ask(api.toolServers.add, params, {
      name: "Mail",
      address: modelServer.origin + "/mail/skills",
      agentId: null,
      headers: {},
    });
    await mira.ask(api.toolServers.connect, params, {
      owner: { kind: "workspace" },
      returnTo: `/w/${workspaceId}/connections/mcp-servers`,
      revision: null,
      label: "Letters",
      requestId: randomUUID(),
      method: { kind: "key", key: "team-key" },
    });
    const [mail] = await mira.ask(api.toolServers.listOfAgent, { workspaceId, agentId }, null);
    const tools = mail?.accounts[0]?.tools.map((item) => ({ ...item, serverId })) ?? [];
    await mira.ask(api.toolServers.setToolsOfAgent, { workspaceId, agentId }, { base: 1, tools });
    const words = unique();
    const first = await begin(mira, agentId, words);
    await untilRun(mira, first, "complete");
    const offered = requestsOf(words)[0];
    const read = offered?.tools.find((t) => t.function.name.startsWith("mcp_read_"))?.function.name;
    const skill = /postage@[a-f0-9]+/u.exec(String(offered?.messages[0]?.content))?.[0];
    if (!read || !skill) {
      throw new Error("Missing connected tool or server skill");
    }
    const target = await begin(
      mira,
      agentId,
      longer(loading(skill), { name: read, input: { subject: words } }),
    );
    await settled(target);
    const [look] = lookBacksAbout(words);
    expect(look?.body).toMatchObject({
      tools: expect.not.arrayContaining([
        expect.objectContaining({ function: expect.objectContaining({ name: read }) }),
      ]),
    });
    expect(modelServer.mail.calls).toEqual([]);
    expect(modelServer.mail.skillReads).toEqual([]);
  });

  it("does only what belongs to it, whatever the model calls", async () => {
    const words = unique();
    const target = await begin(
      mira,
      await make(mira),
      longer(
        { name: "delegate", input: { tasks: [{ title: words, task: "Go" }] } },
        {
          name: "change_own_settings",
          input: { name: { old: "Helper", new: words }, reason: "Better" },
        },
        search,
      ),
    );
    await settled(target);
    const requests = lookBacksAbout(words);
    expect(requests).toHaveLength(4);
    expect(JSON.stringify(requests.at(-1)?.body).split("You are only looking back.")).toHaveLength(
      4,
    );
    const { tasks, actors, log } = await stored(workspaceId);
    expect(tasks.filter(({ title }) => title === words)).toEqual([]);
    expect(actors.filter(({ name }) => name === words)).toEqual([]);
    expect(
      log.filter(
        ({ conversationId, kind }) =>
          conversationId === target.conversationId && kind === "learned",
      ),
    ).toEqual([]);
  });
});

const setRule = (agentId: string, tool: string, rule: "ask" | "off") =>
  mira.ask(api.agentTools.set, { workspaceId, agentId, tool }, { rule, base: "on" });

describe("a look back and the rules of the tools", () => {
  it("does only what needs no card, and opens none", async () => {
    const [name, other] = [unique(), unique()];
    const agentId = await make(mira);
    await setRule(agentId, "create_skill", "ask");
    const { skillId } = await addSkill(mira, workspaceId, name, { body: "One." });
    await mira.ask(api.skills.setForAgent, { workspaceId, skillId, agentId }, { isOn: true });
    const target = await begin(
      mira,
      agentId,
      longer(creating(other, "Go"), changing(name, "One.", "Two.")),
    );
    await settled(target);
    const { events, requests } = await read(mira, target);
    expect(requests).toEqual([]);
    expect(lessonsIn(events).map((it) => it.name)).toEqual([name]);
    await expect(skillsNamed(workspaceId, other)).resolves.toEqual([]);
  });

  it("asks no model when it may change nothing", async () => {
    const words = unique();
    const agentId = await make(mira);
    await setRule(agentId, "create_skill", "ask");
    await setRule(agentId, "change_skill", "off");
    const target = await begin(mira, agentId, longer(creating(words, "Go")));
    await settled(target);
    expect(lookBacksAbout(words)).toEqual([]);
  });

  it("ends when an editor takes the tool away meanwhile", async () => {
    const name = unique();
    const release = holdLookBack(name);
    const agentId = await make(mira);
    const target = await begin(mira, agentId, longer(creating(name, "Go")));
    await expect.poll(() => lookBacksAbout(name).length, { timeout: 30_000 }).toBe(1);
    await setRule(agentId, "create_skill", "off");
    release();
    await settled(target);
    await expect(skillsNamed(workspaceId, name)).resolves.toEqual([]);
  });

  it("waits while a card is open, because the work goes on after it", async () => {
    const name = unique();
    const agentId = await make(mira);
    await setRule(agentId, "create_skill", "ask");
    const target = await begin(mira, agentId, doing(search, search, creating(name, "Go")));
    const { requests } = await untilRun(mira, target, "complete");
    expect(requests).toHaveLength(1);
    expect(await lookBackJobs(target)).toEqual([]);
    await mira.ask(
      api.requests.decide,
      { workspaceId, requestId: requests[0]?.id ?? "" },
      { decision: "decline", reason: null },
    );
    await settled(target);
  });

  it("does not get the note about the person", async () => {
    const [words, secret] = [unique(), `likes ${unique()}`];
    const agentId = await make(mira);
    await mira.ask(
      api.agents.saveNote,
      { workspaceId, agentId },
      { text: secret, baseRevision: 0 },
    );
    const target = await begin(mira, agentId, longer(creating(words, "Go")));
    await settled(target);
    const about = requestsAbout(words).map(({ body }) => JSON.stringify(body).includes(secret));
    expect(about.slice(0, 3)).toEqual([true, true, true]);
    expect(lookBacksAbout(words).map(({ body }) => JSON.stringify(body).includes(secret))).toEqual([
      false,
    ]);
    // The rule for everything it learns, also when a person asks.
    expect(JSON.stringify(requestsAbout(words)[0]?.body)).toContain(
      "never put anything from it into a skill, a page, an issue or your settings",
    );
  });
});

describe("a look back under way", () => {
  it("never holds up the next message, which ends it", async () => {
    const name = unique();
    const release = holdLookBack(name);
    const target = await begin(mira, await make(mira), longer(creating(name, "Go")));
    await expect.poll(() => lookBacksAbout(name).length, { timeout: 30_000 }).toBe(1);
    const { promise, resolve: answer } = Promise.withResolvers<void>();
    modelServer.holdNext(
      ({ messages }) =>
        String(messages.at(-1)?.content).includes("And now?") &&
        JSON.stringify(messages).includes(name),
      () => promise,
    );
    await say(mira, target, "And now?");
    // While the agent works on the message, and not only once it has answered.
    await expect.poll(() => lookBacksAbout(name)[0]?.isCancelled).toBe(true);
    expect((await read(mira, target)).run.status).toBe("running");
    answer();
    const { events } = await untilRun(mira, target, "complete");
    expect(events.at(-1)).toMatchObject({ kind: "step", text: "Done." });
    release();
    // The answer to the message was still longer work, so the agent looks back after that one.
    await settled(target, 2);
    await expect(skillsNamed(workspaceId, name)).resolves.toHaveLength(1);
  });

  it("ends without a word when someone undoes a lesson meanwhile", async () => {
    const name = unique();
    const target = await begin(mira, await make(mira), doing(creating(name, "Sort by weight.")));
    const [lesson] = lessonsIn((await untilRun(mira, target, "complete")).events);
    const release = holdLookBack(name);
    await tell(mira, target, longer(creating(name, "Sort by weight.")));
    await expect.poll(() => lookBacksAbout(name).length, { timeout: 30_000 }).toBe(1);
    await undo(mira, target, lesson?.position);
    release();
    await settled(target);
    const skills = await skillsNamed(workspaceId, name);
    expect(skills.map(({ archivedAt }) => archivedAt === null)).toEqual([false]);
  });

  it("ends without a word when someone writes to a teammate meanwhile", async () => {
    const name = unique();
    const release = holdLookBack(name);
    const target = await begin(mira, await make(mira), longer(creating(name, "Go")));
    await expect.poll(() => lookBacksAbout(name).length, { timeout: 30_000 }).toBe(1);
    const mention = { kind: "person", id: jay.id } as const;
    const note = { id: randomUUID(), text: "@Jay Hold off", files: [], skills: [], mention };
    await mira.ask(api.conversations.say, target, note);
    release();
    await settled(target);
    expect(lessonsIn((await read(mira, target)).events)).toEqual([]);
    await expect(skillsNamed(workspaceId, name)).resolves.toEqual([]);
  });

  it.each<Move>([{ action: "snooze", until: inTime(HOUR) }, { action: "settle" }])(
    "leaves a thread where it is after $action, also when someone undoes the lesson",
    async (move) => {
      const name = unique();
      const release = holdLookBack(name);
      const target = await begin(mira, await make(mira), longer(creating(name, "Go")));
      await expect.poll(() => lookBacksAbout(name).length, { timeout: 30_000 }).toBe(1);
      await organize(mira, target, move);
      const before = await threadOf(mira, target);
      expect(before.place.kind).not.toBe("active");
      release();
      await settled(target);
      const [lesson] = lessonsIn((await read(mira, target)).events);
      expect(lesson).toMatchObject({ name });
      await expect(threadOf(mira, target)).resolves.toEqual(before);
      await undo(mira, target, lesson?.position);
      await expect(threadOf(mira, target)).resolves.toEqual(before);
    },
  );

  it("is no news in the inbox of whoever owns the thread", async () => {
    const name = unique();
    const target = await begin(mira, await make(mira), longer(creating(name, "Go")));
    await settled(target);
    expect(lessonsIn((await read(mira, target)).events)).toHaveLength(1);
    const { news, waiting } = await mira.ask(api.inbox.list, { workspaceId }, null);
    const threads = [...news, ...waiting].map(({ thread }) => thread.id);
    expect(threads).not.toContain(target.conversationId);
  });

  it("writes nothing after a note that is saved just before", async () => {
    const name = unique();
    const release = holdLookBack(name);
    const target = await begin(mira, await make(mira), longer(creating(name, "Go")));
    await expect.poll(() => lookBacksAbout(name).length, { timeout: 30_000 }).toBe(1);
    const { conversationId } = target;
    const { run, events } = await read(mira, target);
    await unrestricted(async (tx) => {
      await tx.$executeRaw`
        SELECT 1 FROM "run" WHERE "conversation_id" = ${conversationId}::uuid FOR UPDATE`;
      release();
      // It has the answer of its model and waits for the thread.
      await untilBlocked(tx);
      await tx.event.create({
        data: {
          workspaceId,
          conversationId,
          runId: run.id,
          position: (events.at(-1)?.position ?? 0) + 1,
          kind: "note",
          words: "Hold off",
          content: {
            id: randomUUID(),
            text: "Hold off",
            files: [],
            by: mira.id,
            for: null,
            to: [jay.id],
          },
        },
      });
    });
    await settled(target);
    expect(lessonsIn((await read(mira, target)).events)).toEqual([]);
  });

  it("leaves the run it looks at as it was", async () => {
    const name = unique();
    const { skillId } = await addSkill(mira, workspaceId, name, { body: "One." });
    const found = longer(loading(name), changing(name, "One.", "Two."));
    const target = await begin(mira, await make(mira), found);
    await settled(target);
    const { events, run } = await read(mira, target);
    expect(lessonsIn(events)).toMatchObject([{ name, change: { isNew: true } }]);
    const pinned = unrestricted((tx) => tx.runSkill.count({ where: { runId: run.id, skillId } }));
    await expect(pinned).resolves.toBe(0);
  });

  it("changes no skill that nobody used", async () => {
    const name = unique();
    await addSkill(mira, workspaceId, name, { body: "One." });
    const target = await begin(mira, await make(mira), longer(changing(name, "One.", "Two.")));
    await settled(target);
    expect(lessonsIn((await read(mira, target)).events)).toEqual([]);
  });

  it("is followed until it ends, also in a thread of one person", async () => {
    /** Everything up to the end of the look back. */
    const follow = async (thread: Target) => {
      const { body } = await mira.call(api.conversations.stream, thread, null);
      let text = "";
      for await (const bytes of body ?? []) {
        text += Buffer.from(bytes).toString();
        if (text.includes('"isLookingBack":false') && text.endsWith("\n\n")) {
          break;
        }
      }
      return text.split("\n\n").filter(Boolean);
    };
    const name = unique();
    const release = holdLookBack(name);
    const agentId = await make(mira, "private");
    const target = await begin(mira, agentId, longer(creating(name, "Go")), false);
    await expect.poll(() => lookBacksAbout(name).length, { timeout: 30_000 }).toBe(1);
    expect((await read(mira, target)).isLookingBack).toBe(true);
    const followed = follow(target);
    release();
    // The lesson comes together with its end.
    expect((await followed).at(-1)).toContain('"kind":"learned"');
    expect((await read(mira, target)).isLookingBack).toBe(false);

    const words = unique();
    const releaseNothing = holdLookBack(words);
    const quiet = await begin(mira, agentId, `${words} ${longer()}`, false);
    await expect.poll(() => lookBacksAbout(words).length, { timeout: 30_000 }).toBe(1);
    const nothing = follow(quiet);
    releaseNothing();
    expect((await nothing).at(-1)).toContain('"isLookingBack":false');
  });

  it.each([
    [
      "is switched off",
      (agentId: string) =>
        mira.ask(api.learning.setLearns, { workspaceId, agentId }, { learns: false }),
    ],
    [
      "is deleted",
      (agentId: string) => mira.ask(api.agents.delete, { workspaceId, agentId }, null),
    ],
  ])("ends without a trace when the agent %s", async (_, end) => {
    const name = unique();
    const release = holdLookBack(name);
    const agentId = await make(mira);
    const target = await begin(mira, agentId, longer(creating(name, "Go")));
    await expect.poll(() => lookBacksAbout(name).length, { timeout: 30_000 }).toBe(1);
    await end(agentId);
    await expect.poll(() => lookBacksAbout(name)[0]?.isCancelled).toBe(true);
    release();
    await settled(target);
    await expect(skillsNamed(workspaceId, name)).resolves.toEqual([]);
  });

  it("ends when the person of a private agent has left", async () => {
    const team = await skillTeam("learner");
    const name = unique();
    const release = holdLookBack(name);
    const agentId = await addAgent(team.jay, team.workspaceId, team.model);
    const target = { workspaceId: team.workspaceId, conversationId: randomUUID() };
    await team.jay.ask(api.conversations.ask, target, {
      agentId,
      shared: false,
      question: longer(creating(name, "Go")),
      files: [],
      skills: [],
    });
    await expect.poll(() => lookBacksAbout(name).length, { timeout: 30_000 }).toBe(1);
    const { workspaceId: id } = team;
    await team.mira.ask(api.people.remove, { workspaceId: id, userId: team.jay.id }, null);
    release();
    await settled(target);
    await expect(skillsNamed(id, name)).resolves.toEqual([]);
  });

  it.each([
    [
      "its provider",
      (team: Awaited<ReturnType<typeof skillTeam>>, budget: Budget) =>
        setBudget(team.mira, team.workspaceId, budget),
    ],
    [
      "the person it counts for",
      (team: Awaited<ReturnType<typeof skillTeam>>, budget: Budget) =>
        setPersonBudget(team.mira, team.workspaceId, team.mira, budget),
    ],
  ])("counts in the budget of %s, and does not begin once that is used up", async (_, limit) => {
    const team = await skillTeam("learner");
    const agentId = await addAgent(team.mira, team.workspaceId, team.model, [], "public");
    const target = { workspaceId: team.workspaceId, conversationId: randomUUID() };
    const name = unique();
    await team.mira.ask(api.conversations.ask, target, {
      agentId,
      shared: true,
      question: longer(creating(name, "Go")),
      files: [],
      skills: [],
    });
    await untilRun(team.mira, target, "complete");
    await settled(target);
    const { connections } = await team.mira.ask(
      api.models.readSettings,
      { workspaceId: team.workspaceId },
      null,
    );
    // Three steps and one look back.
    expect(connections[0]?.used.usd).toBeCloseTo(4 * 0.000125, 9);
    const { usage } = await stored(team.workspaceId);
    expect(usage).toMatchObject([{ personId: team.mira.id, agentId, tokensIn: 4 * 20 }]);
    await limit(team, { unit: "usd", amount: 7 * 0.000125 });
    await say(team.mira, target, longer(changing(name, "Go", "Stop")));
    await untilRun(team.mira, target, "complete");
    await settled(target, 2);
    await sleep(200);
    expect(lookBacksAbout(name)).toHaveLength(1);
    const [skill] = await skillsNamed(team.workspaceId, name);
    expect(skill?.version).toBe(1);
  });
});

describe("two workers with the same look back", () => {
  it("ask a model once", async () => {
    const name = unique();
    const release = holdLookBack(name);
    const target = await begin(mira, await make(mira), longer(creating(name, "Go")));
    await expect.poll(() => lookBacksAbout(name).length, { timeout: 30_000 }).toBe(1);
    await unrestricted(
      (tx) => tx.$executeRaw`
        INSERT INTO pgboss.job (name, data, policy)
        SELECT name, data, policy FROM pgboss.job
        WHERE name = 'look-backs' AND data->>'conversationId' = ${target.conversationId}`,
    );
    // The second one is over at once, while the first still waits for its model.
    await expect
      .poll(async () => (await lookBackJobs(target)).map(({ state }) => state).toSorted(), {
        timeout: 30_000,
      })
      .toEqual(["active", "completed"]);
    release();
    await settled(target, 2);
    expect(lookBacksAbout(name)).toHaveLength(1);
    expect(lessonsIn((await read(mira, target)).events)).toHaveLength(1);
  });

  it("save one lesson", async () => {
    const name = unique();
    const skill = await addSkill(mira, workspaceId, name, { body: "One." });
    const target = await begin(
      mira,
      await make(mira, "public", [skill.skillId]),
      longer(changing(name, "One.", "One. Two.")),
    );
    // As if the queue had given the job to another worker too.
    await expect.poll(async () => (await lookBackJobs(target)).length, { timeout: 30_000 }).toBe(1);
    await unrestricted(
      (tx) => tx.$executeRaw`
        INSERT INTO pgboss.job (name, data, policy)
        SELECT name, data, policy FROM pgboss.job
        WHERE name = 'look-backs' AND data->>'conversationId' = ${target.conversationId}`,
    );
    await settled(target, 2);
    const { events } = await read(mira, target);
    expect(lessonsIn(events)).toHaveLength(1);
    await expect(skillsNamed(workspaceId, name)).resolves.toHaveLength(2);
  });
});
