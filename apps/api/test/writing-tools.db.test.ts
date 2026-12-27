import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { AgentAccess, PageAccessInput } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import {
  accessOf,
  addPage,
  askNew,
  found,
  join,
  modelServer,
  person,
  pickModel,
  read,
  requestsAbout,
  say,
  stored,
  unrestricted,
  untilBlocked,
  untilRun,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";

let mira: Person;
let jay: Person;

beforeAll(async () => {
  [mira, jay] = await Promise.all([person("Mira"), person("Jay")]);
  await work();
});

interface Call {
  name: string;
  input: object;
}
/** A message that makes the scripted model call these tools, one list for each step. */
const script = (words: string, ...steps: Array<Array<Call>>) =>
  `${words} Calls: ${JSON.stringify(steps)}`;
const remember = (...edits: Array<{ old: string; new: string }>): Call => ({
  name: "remember",
  input: { edits },
});
const add = (text: string) => remember({ old: "", new: text });

const reading = (pageId: string): Call => ({ name: "read_page", input: { pageId } });
const writing = (title: string, readers: object): Call => ({
  name: "write_page",
  input: { title, body: "Wages", readers },
});

/** Mira made the agent and is in Finance. Jay has no role. */
async function team(access: "public" | "finance" | "private" = "public", model = "follows") {
  const workspaceId = await found(mira);
  await join(mira, workspaceId, jay);
  const finance = randomUUID();
  await mira.ask(
    endpoints.saveReadRole,
    { workspaceId, roleId: finance },
    { name: "Finance", unrestricted: false, memberIds: [mira.id] },
  );
  const agent = { workspaceId, agentId: randomUUID() };
  const kinds: Record<typeof access, AgentAccess> = {
    public: { kind: "public", reads: [], edits: [] },
    finance: { kind: "public", reads: [finance], edits: [] },
    private: { kind: "private" },
  };
  await mira.ask(endpoints.createAgent, agent, {
    skillIds: [],
    name: "Desk",
    face: "🧾",
    instructions: "Answer.",
    model: await pickModel(mira, workspaceId, model),
    access: kinds[access],
  });
  if (access === "private") {
    await mira.ask(endpoints.shareAgent, agent, { userIds: [jay.id] });
  }
  return { workspaceId, agent, finance };
}
type AgentTarget = Awaited<ReturnType<typeof team>>["agent"];

async function start(asker: Person, { workspaceId, agentId }: AgentTarget, question: string) {
  const target = { workspaceId, conversationId: randomUUID() };
  await asker.ask(endpoints.ask, target, {
    files: [],
    skills: [],
    agentId,
    shared: true,
    question,
  });
  await untilRun(asker, target, "complete");
  return target;
}

async function goOn(asker: Person, target: Target, text: string) {
  await say(asker, target, text);
  return untilRun(asker, target, "complete");
}

const changesIn = async (reader: Person, target: Target) =>
  (await read(reader, target)).events.flatMap((event) =>
    event.kind === "result" ? [{ position: event.position, change: event.change }] : [],
  );
const resultAt = async (reader: Person, target: Target, position: number) =>
  (await reader.ask(endpoints.stepResults, { ...target, position: String(position) }, null))
    .results;
/** The last request that has these words, as the model got it. */
const lastAbout = (words: string) => JSON.stringify(requestsAbout(words).at(-1)?.body);
const noteOf = (reader: Person, agent: AgentTarget) => reader.ask(endpoints.note, agent, null);
const everyone: PageAccessInput = { kind: "everyone" };

const LEFT_OUT = "What this said about the note is not here";

describe.concurrent("the tools that write", () => {
  it("save a page and its changes under the name of the agent, and show both in the thread", async () => {
    const { workspaceId, agent } = await team();
    const { id: pageId } = await addPage(mira, workspaceId, { title: "Plan", body: "One. Two." });
    const write = {
      name: "write_page",
      input: { title: "Report", body: "Costs fell.", parentId: pageId, readers: "everyone" },
    };
    const edits = [
      { old: "One", new: "1" },
      { old: "Two", new: "2" },
    ];
    const target = await start(
      jay,
      agent,
      script(
        "Report",
        [write, { name: "edit_page", input: { pageId, edits } }],
        [{ name: "edit_page", input: { pageId, edits } }],
      ),
    );
    const report = (await mira.ask(endpoints.pages, { workspaceId }, null)).find(
      ({ title }) => title === "Report",
    );
    expect(report).toMatchObject({ parentId: pageId, restricted: false });
    const id = report?.id ?? "";
    await expect(mira.ask(endpoints.page, { workspaceId, pageId }, null)).resolves.toMatchObject({
      body: "1. 2.",
      revision: 2,
      lastEdit: {
        by: { name: "Desk", face: "🧾" },
        thread: { agentId: agent.agentId, conversationId: target.conversationId },
      },
    });
    const changes = await changesIn(mira, target);
    expect(changes.map(({ change }) => change)).toEqual([
      { kind: "page", isNew: true, page: { id, title: "Report", readers: "everyone" } },
      { kind: "page", isNew: false, page: { id: pageId, title: "Plan", readers: "everyone" } },
      { kind: "page", isNew: false, page: null },
    ]);
    const [first, , last] = changes;
    await expect(resultAt(mira, target, first?.position ?? 0)).resolves.toEqual([
      `Created the page [Report](page:${id}).`,
    ]);
    // It gets the reason and nothing is saved.
    await expect(resultAt(mira, target, last?.position ?? 0)).resolves.toEqual([
      expect.stringContaining("The old text of edit 1 is not in the page"),
    ]);
  });

  it("tell who reads a page, and keep to what the reader of the thread may open", async () => {
    const { workspaceId, agent, finance } = await team("finance");
    const { id } = await addPage(mira, workspaceId, {
      access: { kind: "selected", readerIds: [mira.id], roleIds: [finance] },
    });
    const { id: open } = await addPage(mira, workspaceId, { access: everyone });
    const { id: closed } = await addPage(mira, workspaceId, {
      access: { kind: "selected", readerIds: [mira.id], roleIds: [] },
    });
    const words = `Who reads ${randomUUID()}?`;
    const target = await start(
      mira,
      agent,
      script(
        words,
        [reading(id), reading(open)],
        [
          writing("Allowed", { roles: ["Finance"] }),
          writing("Refused", { roles: ["Sales"] }),
          { name: "edit_page", input: { pageId: closed, edits: [{ old: "Salaries", new: "0" }] } },
        ],
      ),
    );
    const sent = lastAbout(words);
    expect(sent).toContain(String.raw`\"readers\":{\"roles\":[\"Finance\"],\"people\":[\"Mira\"]}`);
    expect(sent).toContain(String.raw`\"readers\":\"everyone\"`);
    expect(sent).toContain("There is no role");
    expect(sent).toContain("There is no page with this ID. Nothing was saved.");
    // The thread keeps whom the page reached, also when that changes later.
    const [allowed] = await changesIn(mira, target);
    expect(allowed?.change).toMatchObject({
      page: { title: "Allowed", readers: { people: [], roles: ["Finance"] } },
    });
    const { pages } = await stored(workspaceId);
    expect(pages).toHaveLength(5);
    const written = pages.find(({ createdBy }) => createdBy === agent.agentId);
    await expect(accessOf(mira, workspaceId, written?.id ?? "")).resolves.toEqual({
      kind: "selected",
      readerIds: [],
      roleIds: [finance],
    });
  });

  it("let a private agent write with the rights of its person, who stays a reader", async () => {
    const { workspaceId, agent } = await team("private");
    const input = { title: "Mine", body: "Draft", readers: { roles: [] } };
    const question = script("Draft", [{ name: "write_page", input }]);
    await untilRun(jay, await askNew(jay, workspaceId, question, agent.agentId), "complete");
    const { pages } = await stored(workspaceId);
    const id = pages.find(({ createdBy }) => createdBy === agent.agentId)?.id ?? "";
    await expect(accessOf(jay, workspaceId, id)).resolves.toEqual({
      kind: "selected",
      readerIds: [jay.id],
      roleIds: [],
    });
  });

  it("belong to agents. Ask has none of them", async () => {
    const { workspaceId, agent } = await team();
    const words = `Which tools ${randomUUID()}?`;
    await start(mira, agent, words);
    const tools = z.object({
      tools: z.array(z.object({ function: z.object({ name: z.string() }) })),
    });
    const offered = (about: string) =>
      tools.parse(requestsAbout(about).at(-1)?.body).tools.map(({ function: { name } }) => name);
    expect(offered(words)).toEqual(expect.arrayContaining(["write_page", "edit_page", "remember"]));
    const toAsk = `Ask ${randomUUID()}?`;
    await untilRun(mira, await askNew(mira, workspaceId, toAsk), "complete");
    expect(offered(toAsk)).toEqual(["search_pages", "read_page", "read_step"]);
    expect(lastAbout(words)).not.toContain("cannot change them");
  });
});

describe.concurrent("what remember said", () => {
  it("is there for the person it is about and for nobody else", async () => {
    const { agent } = await team();
    const wish = `Quokka ${randomUUID()}`;
    // The second call is refused with the whole note, the third has a wrong input that is quoted.
    const target = await start(
      jay,
      agent,
      script(
        "Please.",
        [add(wish)],
        [remember({ old: "Nothing", new: "" })],
        [{ name: "remember", input: { edits: "Quokka" } }],
      ),
    );
    await expect(noteOf(jay, agent)).resolves.toMatchObject({
      text: wish,
      lastEdit: { by: { name: "Desk" } },
    });
    const about = { kind: "note", about: jay.id };
    const changes = await changesIn(mira, target);
    expect(changes.map(({ change }) => change)).toEqual([
      { ...about, isSaved: true },
      { ...about, isSaved: false },
    ]);
    expect((await read(mira, target)).names[jay.id]).toBe("Jay");
    // Nobody reads the words of a note in a thread, not even its person.
    for (const [reader, { position }] of [jay, mira].flatMap((it) =>
      changes.map((change) => [it, change] as const),
    )) {
      await expect(resultAt(reader, target, position)).resolves.toEqual([
        expect.stringContaining(LEFT_OUT),
      ]);
    }

    // The words of Jay stay in the thread. What the calls said does not reach the work for Mira.
    const hers = `Go on ${randomUUID()}`;
    await goOn(mira, target, hers);
    const calls = z
      .object({ messages: z.array(z.looseObject({ role: z.string() })) })
      .parse(requestsAbout(hers).at(-1)?.body)
      .messages.filter(({ role, tool_calls: made }) => role === "tool" || made);
    expect(calls).toHaveLength(6);
    expect(JSON.stringify(calls)).not.toContain("Quokka");
    expect(JSON.stringify(calls)).toContain(LEFT_OUT);
    const his = `And now ${randomUUID()}`;
    await goOn(jay, target, his);
    expect(lastAbout(his)).toContain(`Your note about Jay has 43 of 2,000 characters and says:`);
  });

  it("is in no earlier step that is read again and in no summary", async () => {
    const { agent } = await team();
    const wish = `Quokka ${randomUUID()}`;
    const target = await start(jay, agent, script("Please.", [add(wish)]));
    const again = `Look ${randomUUID()}`;
    await goOn(jay, target, script(again, [{ name: "read_step", input: { step: 2 } }]));
    const { events } = await read(mira, target);
    const looked = events.findLast(({ kind }) => kind === "step");
    const step = events.find((event) => event.kind === "step" && event.lookups.length > 0);
    expect(looked).toBeDefined();
    const [shown] = await resultAt(mira, target, step?.position ?? 0);
    expect(shown).toContain(LEFT_OUT);
    expect(shown).not.toContain("Quokka");

    const long = `Too long ${randomUUID()}`;
    await goOn(jay, target, long);
    const summaries = modelServer.requests
      .map(({ body }) => JSON.stringify(body))
      .filter((body) => body.includes("context summarization") && body.includes(again));
    expect(summaries).toHaveLength(1);
    // His message is in it, with the script. The call and its result are not.
    expect(summaries[0]).toContain(LEFT_OUT);
    expect(summaries[0]).toContain("leftOut");
    expect(summaries[0]).not.toContain(String.raw`tool call]: remember({\"edits\"`);
    expect(summaries[0]).not.toContain("Saved. Your note about");
  });
});

/** Holds back one of the requests with these words until after `meanwhile`. */
const during = (words: string, count: number, meanwhile: () => Promise<void>) => {
  let seen = 0;
  const matches = (request: { messages: Array<unknown> }) => {
    seen += JSON.stringify(request.messages).includes(words) ? 1 : 0;
    return seen === count;
  };
  modelServer.holdNext(matches, meanwhile);
};
const search = (query: string) => [{ name: "search_pages", input: { query } }];

/** The calls and their results in the last request with these words. */
const callsAbout = (words: string) =>
  JSON.stringify(
    z
      .object({ messages: z.array(z.looseObject({ role: z.string() })) })
      .parse(requestsAbout(words).at(-1)?.body)
      .messages.filter(({ role, tool_calls: made }) => role === "tool" || made),
  );
/** What the threads of a workspace keep, except what people wrote. */
const keptIn = ({ workspaceId }: AgentTarget) =>
  unrestricted(async (tx) =>
    JSON.stringify(
      await tx.event.findMany({
        where: { workspaceId, kind: { in: ["step", "result"] } },
        orderBy: { createdAt: "asc" },
      }),
    ),
  );
const clear = async (who: Person, agent: AgentTarget) => {
  const { revision } = await noteOf(who, agent);
  await who.ask(endpoints.saveNote, agent, { text: "", baseRevision: revision });
};

describe("clearing a note", () => {
  const wish = "Quokka on Tuesdays";
  const begin = async (access?: "public" | "private") => {
    const { agent } = await team(access, "follows-thinking");
    await jay.ask(endpoints.saveNote, agent, { text: wish, baseRevision: 0 });
    return agent;
  };

  it.each([
    ["the agent takes out its last line", remember({ old: wish, new: "" }), null],
    ["it comes before a line is added", add(`${wish} at noon`), "during"],
    ["it comes before a line is replaced", remember({ old: wish, new: "Wombat" }), "during"],
    [
      "it comes after a call with a wrong input",
      { name: "remember", input: { edits: { old: wish, new: "Wombat" } } },
      "after",
    ],
    ["it comes after a refusal with the whole note", remember({ old: "None", new: "" }), "after"],
  ])("leaves no word in the thread when %s", async (_, call, when) => {
    const agent = await begin();
    const question = `Please ${randomUUID()}`;
    if (when === "during") {
      during(question, 1, () => clear(jay, agent));
    }
    const target = await start(jay, agent, script(question, [call]));
    if (when === "after") {
      await clear(jay, agent);
    }
    await expect(noteOf(jay, agent)).resolves.toMatchObject({ text: "", lastEdit: null });
    expect(await keptIn(agent)).not.toMatch(/Quokka|Wombat|Thought 1/u);
    const next = `Next ${randomUUID()}`;
    await goOn(jay, target, next);
    expect(callsAbout(next)).toContain("leftOut");
    expect(callsAbout(next)).not.toMatch(/Quokka|Wombat/u);

    // What it remembers from then on is there again.
    const later = `Later ${randomUUID()}`;
    await goOn(jay, target, script(later, [add("Likes lists")]));
    expect(lastAbout(later)).toContain("Saved. Your note about Jay has 11 of 2,000 characters.");
    await expect(noteOf(jay, agent)).resolves.toMatchObject({ text: "Likes lists" });
  });

  it("also stops a call that is saved and has not run yet", async () => {
    const { workspaceId, agent } = await team("public", "follows");
    const question = `Please ${randomUUID()}`;
    const { promise: isDone, resolve: done } = Promise.withResolvers<void>();
    let clearing: Promise<void> | undefined;
    during(question, 1, async () => {
      await jay.ask(endpoints.saveNote, agent, { text: "Wombat", baseRevision: 0 });
      const { promise: isBlocked, resolve: blocked } = Promise.withResolvers<void>();
      void unrestricted(async (tx) => {
        const name = [workspaceId, agent.agentId, jay.id].join("/");
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${name}, 0))`;
        clearing = clear(jay, agent);
        await untilBlocked(tx);
        blocked();
        // The step is saved, and its call waits behind the person.
        await untilBlocked(tx, 2);
      }).then(done);
      await isBlocked;
    });
    const target = await start(jay, agent, script(question, [add("Quokka")]));
    await isDone;
    await clearing;
    await expect(noteOf(jay, agent)).resolves.toMatchObject({ text: "" });
    expect(await keptIn(agent)).not.toMatch(/Quokka|Wombat/u);
    expect(callsAbout(question)).toContain("The note was cleared before this ran");
    const changes = await changesIn(jay, target);
    expect(changes.map(({ change }) => change)).toEqual([
      { kind: "note", about: jay.id, isSaved: false },
    ]);
  });

  it.each(["public", "private"] as const)(
    "reaches every thread of this person with a %s agent, and nobody else",
    async (access) => {
      const agent = await begin(access);
      const { agentId, workspaceId } = agent;
      /** In a thread that others can read, when the agent has those. */
      const inOpen = async (asker: Person, question: string) =>
        access === "public"
          ? start(asker, agent, question)
          : untilRun(asker, await askNew(asker, workspaceId, question, agentId), "complete");
      const alone = await askNew(jay, workspaceId, script("One", [add("Quokka one")]), agentId);
      await untilRun(jay, alone, "complete");
      const again = script("Two", [add("Quokka two")]);
      await untilRun(jay, await askNew(jay, workspaceId, again, agentId), "complete");
      await inOpen(mira, script("Hers", [add("Wombat")]));
      const before = await keptIn(agent);
      expect(before).toContain("Quokka one");
      expect(before).toContain("Quokka two");

      // The agent empties it in another thread, which others can read when it is public.
      const { text } = await noteOf(jay, agent);
      await inOpen(jay, script("Forget it", [remember({ old: text, new: "" })]));
      const kept = await keptIn(agent);
      expect(kept).not.toContain("Quokka");
      expect(kept).toContain("Wombat");
      await expect(noteOf(mira, agent)).resolves.toMatchObject({ text: "Wombat" });
    },
  );

  it("happens when they leave, also for a step that is under way", async () => {
    const agent = await begin();
    const { workspaceId } = agent;
    await start(jay, agent, script("One", [add("Quokka one")]));
    const question = `Leaves ${randomUUID()}`;
    during(question, 1, async () => {
      await mira.ask(endpoints.removeMember, { workspaceId, userId: jay.id }, null);
    });
    const target = { workspaceId, conversationId: randomUUID() };
    const call = script(question, [add("Quokka two")]);
    await jay.ask(endpoints.ask, target, {
      files: [],
      skills: [],
      agentId: agent.agentId,
      shared: true,
      question: call,
    });
    await untilRun(mira, target, "complete");
    expect(await keptIn(agent)).not.toMatch(/Quokka|Thought 1/u);
    expect(callsAbout(question)).toContain("The note was cleared before this ran");
    await join(mira, workspaceId, jay);
    await expect(noteOf(jay, agent)).resolves.toMatchObject({ revision: 0, text: "" });
  });

  describe.each([true, false])("in a thread that others can read: %s", (shared) => {
    /** Jay reads with Finance, and has a thread in which the agent quoted the note. */
    const quoted = async () => {
      const { agent, finance } = await team("finance", "follows-thinking");
      const { workspaceId, agentId } = agent;
      const holdFinance = (...memberIds: Array<string>) =>
        mira.ask(
          endpoints.saveReadRole,
          { workspaceId, roleId: finance },
          { name: "Finance", unrestricted: false, memberIds },
        );
      await holdFinance(mira.id, jay.id);
      await jay.ask(endpoints.saveNote, agent, { text: wish, baseRevision: 0 });
      const target = { workspaceId, conversationId: randomUUID() };
      const question = script("Miss", [remember({ old: "None", new: "" })]);
      await jay.ask(endpoints.ask, target, { agentId, shared, question, files: [], skills: [] });
      await untilRun(jay, target, "complete");
      expect(await keptIn(agent)).toContain(wish);
      return { agent, target, holdFinance };
    };

    it("also happens when they leave after they lost the role that opens it", async () => {
      const { agent, target, holdFinance } = await quoted();
      const { workspaceId } = agent;
      await holdFinance(mira.id);
      await expect(jay.call(endpoints.conversation, target, null)).resolves.toMatchObject({
        status: 404,
      });
      await mira.ask(endpoints.removeMember, { workspaceId, userId: jay.id }, null);
      expect(await keptIn(agent)).not.toMatch(/Quokka|Thought 1/u);
    });

    it("also happens when they lose that role while the agent takes out the last line", async () => {
      const { agent, target, holdFinance } = await quoted();
      const question = `Forget ${randomUUID()}`;
      during(question, 1, async () => {
        await holdFinance(mira.id);
      });
      await say(jay, target, script(question, [remember({ old: wish, new: "" })]));
      await vi.waitFor(
        async () => {
          const { runs } = await stored(agent.workspaceId);
          expect(runs.map(({ status }) => status)).toEqual(["complete", "complete"]);
        },
        { timeout: 20_000 },
      );
      expect(await keptIn(agent)).not.toMatch(/Quokka|Thought 1/u);
      await holdFinance(mira.id, jay.id);
      const next = `Next ${randomUUID()}`;
      await goOn(jay, target, next);
      expect(callsAbout(next)).toContain("leftOut");
      expect(callsAbout(next)).not.toContain("Quokka");
    });
  });

  it("builds a request again when it comes while the worker reads the thread", async () => {
    const agent = await begin();
    const target = await start(jay, agent, script("Miss", [remember({ old: "None", new: "" })]));
    // Holds the worker at the first event that it reads. It hides nothing.
    await unrestricted(async (tx) => {
      await tx.$executeRaw`CREATE FUNCTION wait_here() RETURNS boolean LANGUAGE plpgsql VOLATILE AS $$
        BEGIN PERFORM pg_advisory_xact_lock(7107); RETURN true; END $$`;
      await tx.$executeRaw`CREATE POLICY wait_here ON event AS RESTRICTIVE FOR SELECT USING (
        CASE WHEN scope_agent() IS NOT NULL AND kind = 'question' THEN wait_here() ELSE true END)`;
    });
    const next = `Next ${randomUUID()}`;
    try {
      await unrestricted(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(7107)`;
        await say(jay, target, next);
        await untilBlocked(tx);
        await clear(jay, agent);
        expect(requestsAbout(next)).toEqual([]);
      });
      await untilRun(jay, target, "complete");
    } finally {
      await unrestricted(async (tx) => {
        await tx.$executeRaw`DROP POLICY wait_here ON event`;
        await tx.$executeRaw`DROP FUNCTION wait_here()`;
      });
    }
    expect(requestsAbout(next)).toHaveLength(1);
    expect(lastAbout(next)).not.toContain("Quokka");
  });
});

describe("what the model thought", () => {
  it("goes with the note that the run began with, and what it thinks afterwards stays", async () => {
    const { agent } = await team("public", "follows-thinking");
    const { revision } = await jay.ask(endpoints.saveNote, agent, {
      text: "Quokka",
      baseRevision: 0,
    });
    const words = `Think ${randomUUID()}`;
    during(words, 2, async () => {
      await jay.ask(endpoints.saveNote, agent, { text: "", baseRevision: revision });
    });
    await start(jay, agent, script(words, search("one"), search("two"), search("three")));
    const sent = requestsAbout(words).map(({ body }) => JSON.stringify(body));
    expect(sent).toHaveLength(4);
    expect(sent[1]).toContain("Quokka");
    expect(sent[1]).toContain("Thought 1.");
    expect(sent[2]).not.toMatch(/Quokka|Thought/u);
    expect(sent[3]).toContain("Thought 3.");
    expect(sent[3]).not.toMatch(/Quokka|Thought [12]/u);
  });

  it("goes with what the run itself had remembered", async () => {
    const { agent } = await team("public", "follows-thinking");
    const words = `Think ${randomUUID()}`;
    during(words, 3, async () => {
      const { revision } = await noteOf(jay, agent);
      await jay.ask(endpoints.saveNote, agent, { text: "", baseRevision: revision });
    });
    const steps = [search("one"), [add("Likes tables")], search("three")];
    await start(jay, agent, script(words, ...steps));
    const sent = requestsAbout(words).map(({ body }) => JSON.stringify(body));
    expect(sent).toHaveLength(4);
    expect(sent[2]).toContain("Saved. Your note about Jay");
    expect(sent[2]).toContain("Thought 2.");
    expect(sent[3]).toContain("Thought 1.");
    expect(sent[3]).not.toMatch(/Thought [23]|Saved\. Your note/u);
  });
});
