import { randomUUID } from "node:crypto";
import { inScope } from "@company/db";
import { api, endpoints } from "@company/shared";
import type { ActivityTarget, AgentAccess, Company, Deal, LogActivityInput } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { allow } from "./cards.ts";
import {
  db,
  found,
  holdAfter,
  join,
  outcome,
  person,
  pickModel,
  problem,
  read,
  refusedFor,
  requestsAbout,
  say,
  setPersonBudget,
  stored,
  untilBlocked,
  untilRun,
} from "./harness.ts";
import type { Person } from "./harness.ts";

let mira: Person;
let jay: Person;
let sam: Person;

beforeAll(async () => {
  [mira, jay, sam] = await Promise.all([person("Mira"), person("Jay Liu"), person("Sam")]);
});

type Place = ActivityTarget & { workspaceId: string; name: string };
const inAddress = ({ workspaceId, id }: Place) => ({ workspaceId, dealId: id, companyId: id });
const see = (who: Person, at: Place): Promise<Company | Deal> =>
  at.kind === "deal"
    ? who.ask(endpoints.deal, inAddress(at), null)
    : who.ask(endpoints.company, inAddress(at), null);
const write = (
  who: Person,
  { workspaceId, kind, id: about }: Place,
  body: string,
  { id = randomUUID(), parentId = null }: { id?: string; parentId?: string | null } = {},
) =>
  who.call(
    api.salesActivity.log,
    { workspaceId },
    { kind: "comment", id, about: { kind, id: about }, parentId, body },
  );
async function writeWell(...given: Parameters<typeof write>) {
  expect((await write(...given)).status).toBe(200);
}
const isAnswered = async (request: Promise<Response>) => (await request).status;
function said({ activity }: Company | Deal) {
  const lines: Array<Company["activity"][number] | Deal["activity"][number]> = activity;
  return lines.flatMap((line) => (line.kind === "comment" ? [line, ...line.replies] : []));
}
const named = (id: string) => `<agent:${id}>`;
/** A message that the scripted model follows, one call in each step. */
const calls = (...steps: Array<{ name: string; input: object }>) =>
  `Calls: ${JSON.stringify(steps.map((step) => [step]))}`;
/** The first request to the model with these words. */
const sentAbout = (words: string) => JSON.stringify(requestsAbout(words)[0]?.body);
const comment = ({ kind, id }: ActivityTarget, text: string) => ({
  name: "log_activity",
  input: { kind: "comment", on: kind, id, text },
});

const PUBLIC: AgentAccess = { kind: "public", reads: [], edits: [] };
const PRIVATE: AgentAccess = { kind: "private" };
const KINDS = ["deal", "company"] as const;

async function team() {
  const workspaceId = await found(mira);
  await join(mira, workspaceId, jay);
  await join(mira, workspaceId, sam);
  const create = async (
    maker: Person,
    name: string,
    model: string | null = "follows",
    access = PUBLIC,
  ) => {
    const agentId = randomUUID();
    await maker.ask(
      endpoints.createAgent,
      { workspaceId, agentId },
      {
        name,
        access,
        skillIds: [],
        face: "🦊",
        instructions: "Help.",
        model: model === null ? null : await pickModel(mira, workspaceId, model),
      },
    );
    return agentId;
  };
  const { stages } = await mira.ask(endpoints.deals, { workspaceId }, null);
  const addCompany = async (name = "Northstar"): Promise<Place> => {
    const id = randomUUID();
    const rest = { website: null, about: null, ownerId: null, labelIds: [] };
    await mira.ask(
      endpoints.createCompany,
      { workspaceId },
      { ...rest, id, name, relationship: "prospect" },
    );
    return { workspaceId, kind: "company", id, name };
  };
  const addDeal = async (name = "Customer portal"): Promise<Place> => {
    const { id: companyId } = await addCompany();
    const id = randomUUID();
    await mira.ask(
      endpoints.createDeal,
      { workspaceId },
      {
        id,
        name,
        companyId,
        description: "",
        stageId: stages[0]?.id ?? "",
        ownerId: null,
        once: null,
        monthly: null,
        closesOn: null,
        source: null,
        sentById: null,
        contactIds: [],
        labelIds: [],
      },
    );
    return { workspaceId, kind: "deal", id, name };
  };
  const add = (kind: Place["kind"] = "deal") => (kind === "deal" ? addDeal() : addCompany());
  /** The threads of a deal or a company as they are stored, with what people wrote in them. */
  const threadsOf = async ({ id: about }: Place) => {
    const { conversations, log } = await stored(workspaceId);
    return conversations
      .filter(({ dealId, companyId }) => [dealId, companyId].includes(about))
      .map(({ id, agentId, privateTo }) => ({
        target: { workspaceId, conversationId: id },
        agentId,
        privateTo,
        words: log.flatMap((event) =>
          event.conversationId === id && ["question", "message"].includes(event.kind)
            ? [event.words]
            : [],
        ),
      }));
  };
  const onlyThread = async (at: Place) => {
    const threads = await threadsOf(at);
    expect(threads).toHaveLength(1);
    return threads[0]!;
  };
  const inbox = (who: Person) => who.ask(endpoints.inbox, { workspaceId }, null);
  const trash = (at: Place) =>
    mira.ask(
      at.kind === "deal" ? endpoints.trashDeal : endpoints.trashCompany,
      inAddress(at),
      null,
    );
  const restore = async (at: Place) => {
    await (at.kind === "deal"
      ? mira.ask(endpoints.restoreDeal, inAddress(at), null)
      : mira.ask(endpoints.restoreCompany, inAddress(at), null));
  };
  /** Everything that a refusal could leave behind. */
  const everything = async () => {
    const { deals, companies, conversations, runs, log } = await stored(workspaceId);
    return { deals, companies, conversations, runs, log };
  };
  return {
    workspaceId,
    create,
    add,
    threadsOf,
    onlyThread,
    inbox,
    trash,
    restore,
    everything,
  };
}

describe.concurrent("an agent on a deal or a company", () => {
  it.each(KINDS)("starts in one shared thread and answers on the %s", async (kind) => {
    const { create, add, onlyThread } = await team();
    const cleo = await create(mira, "Cleo");
    const at = await add(kind);
    const id = randomUUID();
    await writeWell(jay, at, `${named(cleo)} ${calls(comment(at, "The figures are ready."))}`, {
      id,
    });
    const { target, privateTo } = await onlyThread(at);
    expect(privateTo).toBeNull();
    await untilRun(jay, target, "complete");
    await writeWell(sam, at, `And ${named(cleo)}, ask <person:${jay.id}>.`, { parentId: id });
    const { words } = await onlyThread(at);
    expect(words[0]).toMatch(
      new RegExp(`^Comment on the ${kind} “${at.name}”:\n\n@Cleo Calls:`, "u"),
    );
    expect(words.slice(1)).toEqual([
      `Reply on the ${kind} “${at.name}”:\n\nAnd @Cleo, ask @Jay Liu.`,
    ]);
    await untilRun(jay, target, "complete");
    const done = await see(sam, at);
    expect(done.threads).toMatchObject([
      { id: target.conversationId, status: "complete", agent: { id: cleo, name: "Cleo" } },
    ]);
    expect(said(done).find(({ by }) => by.name === "Cleo")).toMatchObject({
      body: "The figures are ready.",
      thread: { agentId: cleo },
    });
    await expect(jay.ask(endpoints.thread, target, null)).resolves.toMatchObject({
      title: `Work on ${at.name}`,
      issueNumber: null,
      sales: { kind, id: at.id, name: at.name },
      shared: true,
    });
  });

  it.each(KINDS)("gets instructions for the %s there and nowhere else", async (kind) => {
    const { create, add, onlyThread, workspaceId } = await team();
    const cleo = await create(mira, "Cleo", "works");
    const at = await add(kind);
    const [words, elsewhere] = [`Look ${randomUUID()}`, `Look ${randomUUID()}`];
    await writeWell(jay, at, `${named(cleo)} ${words}`);
    await untilRun(jay, (await onlyThread(at)).target, "complete");
    const target = { workspaceId, conversationId: randomUUID() };
    const question = { agentId: cleo, shared: true, question: elsewhere, files: [], skills: [] };
    await jay.ask(endpoints.ask, target, question);
    await untilRun(jay, target, "complete");
    expect(sentAbout(words)).toContain(`This thread is the work on the ${kind} <${kind}:${at.id}>`);
    expect(sentAbout(elsewhere)).not.toContain("This thread is the work on");
  });

  it("gets a call that names it too, once", async () => {
    const { workspaceId, create, add, onlyThread } = await team();
    const cleo = await create(mira, "Cleo", "works");
    const { kind, id: about, ...at } = await add();
    const call: LogActivityInput = {
      kind: "call",
      id: randomUUID(),
      about: { kind, id: about },
      day: "2026-12-03",
      contactIds: [],
      body: `Asks for a pilot. ${named(cleo)}, what would it cost?`,
    };
    await jay.ask(api.salesActivity.log, { workspaceId }, call);
    await jay.ask(api.salesActivity.log, { workspaceId }, call);
    expect((await onlyThread({ ...at, kind, id: about })).words).toEqual([
      "Call on the deal “Customer portal”:\n\nAsks for a pilot. @Cleo, what would it cost?",
    ]);
  });

  it("tells its person of a result once, also when it flags the same", async () => {
    const { create, add, onlyThread, inbox } = await team();
    const cleo = await create(mira, "Cleo");
    const at = await add();
    const flag = { name: "flag_result", input: { line: "The portal is ready" } };
    await writeWell(jay, at, `${named(cleo)} ${calls(comment(at, "Ready."), flag)}`);
    await untilRun(jay, (await onlyThread(at)).target, "complete");
    const { news, sales } = await inbox(jay);
    expect({ news, heard: sales.flatMap(({ items }) => items) }).toMatchObject({
      news: [],
      heard: [{ kind: "comment", text: "Ready.", by: { name: "Cleo" } }],
    });
  });

  it("of one person shows everyone what it wrote, and only that person where", async () => {
    const { create, add, onlyThread, workspaceId } = await team();
    const scout = await create(jay, "Scout", "follows", PRIVATE);
    const at = await add();
    const words = `Private ${randomUUID()}`;
    await writeWell(jay, at, `${named(scout)} ${calls(comment(at, "It is ready."))}`);
    const { target, privateTo } = await onlyThread(at);
    expect(privateTo).toBe(jay.id);
    await untilRun(jay, target, "complete");
    await say(jay, target, words);
    const seen = await see(sam, at);
    expect(seen.threads).toEqual([]);
    expect(said(seen).find(({ by }) => by.name === "Scout")).toMatchObject({
      body: "It is ready.",
      thread: null,
    });
    expect(JSON.stringify(seen)).not.toContain(target.conversationId);
    expect((await see(jay, at)).threads).toMatchObject([{ id: target.conversationId }]);
    const missing = problem(404, "not_found");
    await expect(outcome(sam.call(endpoints.conversation, target, null))).resolves.toEqual(missing);
    // Sam gets a thread of their own once Jay shares the agent.
    await jay.ask(endpoints.shareAgent, { workspaceId, agentId: scout }, { userIds: [sam.id] });
    await writeWell(sam, at, `${named(scout)} and for me?`);
    const threads = async (who: Person) => (await see(who, at)).threads.map(({ id }) => id);
    const [ofSam] = await threads(sam);
    expect(ofSam).toBeDefined();
    expect(await threads(jay)).toEqual([target.conversationId]);
    expect(ofSam).not.toBe(target.conversationId);
  });

  it("hears nothing of a changed comment, or of one that an agent writes", async () => {
    const { create, add, threadsOf, workspaceId } = await team();
    const [cleo, scout] = [await create(mira, "Cleo"), await create(mira, "Scout")];
    const at = await add();
    const activityId = randomUUID();
    await writeWell(jay, at, "Ask someone.", { id: activityId });
    await jay.ask(
      api.salesActivity.change,
      { workspaceId, activityId },
      { kind: "comment", body: `Ask ${named(scout)}.` },
    );
    const target = { workspaceId, conversationId: randomUUID() };
    await jay.ask(endpoints.ask, target, {
      agentId: cleo,
      shared: true,
      files: [],
      skills: [],
      question: calls(comment(at, "@Scout, please look."), comment(at, `${named(scout)}, please.`)),
    });
    await untilRun(jay, target, "complete");
    expect(said(await see(jay, at)).map(({ body }) => body)).toEqual([
      `Ask ${named(scout)}.`,
      "@Scout, please look.",
    ]);
    await expect(threadsOf(at)).resolves.toEqual([]);
  });

  it("is told once, however often the same comment arrives", async () => {
    const { create, add, onlyThread, everything } = await team();
    const [cleo, scout] = [await create(mira, "Cleo", "works"), await create(mira, "Scout")];
    const at = await add();
    const id = randomUUID();
    await writeWell(jay, at, `${named(cleo)} look`, { id });
    await untilRun(jay, (await onlyThread(at)).target, "complete");
    const before = await everything();
    await writeWell(jay, at, `${named(cleo)} look`, { id });
    // The ID is known, so what else the words name now does not matter.
    await writeWell(jay, at, `${named(scout)} instead`, { id });
    await expect(everything()).resolves.toEqual(before);
  });

  it("leaves everything as it was when one of them cannot start", async () => {
    const { workspaceId, create, add, everything, trash } = await team();
    const cleo = await create(mira, "Cleo", "works");
    const bare = await create(mira, "Bare", null);
    const hidden = await create(mira, "Hidden", "works", PRIVATE);
    const gone = await create(mira, "Gone", "works");
    await mira.ask(endpoints.deleteAgent, { workspaceId, agentId: gone }, null);
    const [at, trashed] = [await add(), await add("company")];
    await trash(trashed);
    // What Jay uses here is more than their budget later.
    const spent = { workspaceId, conversationId: randomUUID() };
    const question = { agentId: cleo, shared: true, question: "Hello", files: [], skills: [] };
    await jay.ask(endpoints.ask, spent, question);
    await untilRun(jay, spent, "complete");
    const before = await everything();
    for (const agentId of [hidden, gone, randomUUID()]) {
      await expect(
        outcome(write(jay, at, `${named(cleo)} and ${named(agentId)}, look.`)),
      ).resolves.toEqual(problem(400, "invalid"));
    }
    await expect(outcome(write(jay, at, `${named(bare)} look.`))).resolves.toEqual(
      problem(409, "model_removed"),
    );
    await expect(outcome(write(jay, trashed, `${named(cleo)} look.`))).resolves.toEqual(
      problem(404, "not_found"),
    );
    await setPersonBudget(mira, workspaceId, jay, { unit: "usd", amount: 0.0001 });
    await expect(outcome(write(jay, at, `${named(cleo)} look.`))).resolves.toEqual(refusedFor(jay));
    await expect(everything()).resolves.toEqual(before);
    // Without an agent the same comment is saved.
    await writeWell(jay, at, "Look.");
  });

  it.each(KINDS)("keeps its thread while the %s is in Trash, and flags there", async (kind) => {
    const { create, add, onlyThread, trash, restore, inbox } = await team();
    const cleo = await create(mira, "Cleo");
    const at = await add(kind);
    await writeWell(jay, at, `${named(cleo)} look`);
    const { target } = await onlyThread(at);
    await untilRun(jay, target, "complete");
    const linked = async () => (await jay.ask(endpoints.thread, target, null)).sales;
    expect(await linked()).toMatchObject({ id: at.id });
    await trash(at);
    expect(await linked()).toBeNull();
    const words = `Still there ${randomUUID()}`;
    const flag = { name: "flag_result", input: { line: "It is ready" } };
    await say(jay, target, `${words} ${calls(comment(at, "Ready."), flag)}`);
    await untilRun(jay, target, "complete");
    expect(sentAbout(words)).not.toContain("This thread is the work on");
    const { news, sales } = await inbox(jay);
    expect(sales).toEqual([]);
    expect(news.flatMap(({ items }) => items)).toMatchObject([
      { kind: "flagged", line: "It is ready" },
    ]);
    await restore(at);
    expect(await linked()).toMatchObject({ id: at.id });
    await writeWell(jay, at, `${named(cleo)} go on`);
    expect((await onlyThread(at)).target).toEqual(target);
  });
});

describe("several people at once", () => {
  it("share one thread, while its agent comments there", { timeout: 240_000 }, async () => {
    const { workspaceId, create, add, onlyThread } = await team();
    const cleo = await create(mira, "Cleo");
    for (let round = 1; round <= 20; round += 1) {
      const at = await add(KINDS[round % 2]);
      const both = (what: string) =>
        Promise.all(
          [jay, sam].map((who) => {
            const text = `${what} ${who.name}`;
            return isAnswered(write(who, at, `${named(cleo)} ${text} ${calls(comment(at, text))}`));
          }),
        );
      expect(await both("First")).toEqual([200, 200]);
      // Cleo works on these by now, and comments between the next ones.
      expect(await both("Second")).toEqual([200, 200]);
      const { target, words } = await onlyThread(at);
      const who = words.map((text) => /@Cleo (\w+ \w+)/u.exec(text)?.[1]);
      expect(who).toHaveLength(4);
      expect(new Set(who.slice(0, 2))).toEqual(new Set(["First Jay", "First Sam"]));
      expect(new Set(who.slice(2))).toEqual(new Set(["Second Jay", "Second Sam"]));
      await untilRun(jay, target, "complete");
    }
    // After a deadlock another worker would take a run over.
    expect(new Set((await stored(workspaceId)).runs.map(({ claim }) => claim))).toEqual(
      new Set([1]),
    );
  });

  it("name agents in any order, new ones and known ones", { timeout: 120_000 }, async () => {
    const { create, add, threadsOf } = await team();
    const cleo = await create(mira, "Cleo", "works");
    const scout = await create(mira, "Scout", "works");
    for (let round = 1; round <= 10; round += 1) {
      const at = await add(KINDS[round % 2]);
      const statuses = await Promise.all([
        isAnswered(write(jay, at, `${named(cleo)} ${named(scout)}`)),
        isAnswered(write(sam, at, `${named(scout)} ${named(cleo)}`)),
      ]);
      expect(statuses).toEqual([200, 200]);
      const threads = await threadsOf(at);
      expect(threads.map(({ words }) => words.length)).toEqual([2, 2]);
    }
  });

  it("reach an agent at the moment when it comments", async () => {
    const { workspaceId, create, add, onlyThread } = await team();
    const cleo = await create(mira, "Cleo");
    const at = await add();
    const text = `Report ${randomUUID()}`;
    const held = holdAfter(text, text);
    await writeWell(jay, at, `${named(cleo)} ${calls(comment(at, text))}`);
    await held.entered;
    const { waiting } = await inScope(db, { userId: mira.id, workspaceId }, async (tx) => {
      await tx.$queryRaw`
        SELECT 1 FROM "deal"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${at.id}::uuid FOR UPDATE`;
      const written = isAnswered(write(sam, at, `${named(cleo)} and me?`));
      await untilBlocked(tx, 1);
      held.release();
      await vi.waitFor(() => untilBlocked(tx, 2), { timeout: 15_000 });
      return { waiting: written };
    });
    expect(await waiting).toBe(200);
    const { target, words } = await onlyThread(at);
    expect(words).toHaveLength(2);
    await untilRun(jay, target, "complete");
    expect((await stored(workspaceId)).runs.map(({ claim }) => claim)).toEqual([1]);
    expect(said(await see(jay, at)).map(({ body }) => body)).toContain(text);
  });

  it("reach an agent whose task waits for approval on the same deal", async () => {
    const { workspaceId, create, add, onlyThread } = await team();
    const [cleo, helper] = [await create(mira, "Cleo"), await create(mira, "Helper")];
    await mira.ask(
      endpoints.setAgentTool,
      { workspaceId, agentId: helper, tool: "log_activity" },
      { rule: "ask", base: "on" },
    );
    const at = await add();
    const task = calls(comment(at, "From below"));
    const delegate = {
      name: "delegate",
      input: { tasks: [{ title: "Look", task, agentId: helper }] },
    };
    await writeWell(jay, at, `${named(cleo)} ${calls(delegate)}`);
    const { target } = await onlyThread(at);
    const card = await vi.waitFor(async () => {
      const { requests } = await read(jay, target);
      expect(requests).toHaveLength(1);
      return requests[0]!;
    }, 20_000);
    await Promise.all([allow(jay, target, card), writeWell(sam, at, `${named(cleo)} and me?`)]);
    await vi.waitFor(
      async () => {
        expect(said(await see(jay, at)).map(({ body }) => body)).toContain("From below");
      },
      { timeout: 20_000 },
    );
    expect((await onlyThread(at)).words).toHaveLength(2);
  });
});
