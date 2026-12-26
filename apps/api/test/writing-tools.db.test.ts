import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { AgentAccess, PageAccessInput } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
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
  await asker.ask(endpoints.ask, target, { agentId, shared: true, question });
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
      { kind: "page", isNew: true, page: { id, title: "Report" } },
      { kind: "page", isNew: false, page: { id: pageId, title: "Plan" } },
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
    await start(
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
    const [, refused] = changes.map(({ position }) => position);
    await expect(resultAt(jay, target, refused ?? 0)).resolves.toEqual([
      expect.stringContaining(wish),
    ]);
    await expect(resultAt(mira, target, refused ?? 0)).resolves.toEqual([
      expect.stringContaining(LEFT_OUT),
    ]);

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

  it("is gone for everyone once the person clears the note", async () => {
    const { agent } = await team();
    const other = await start(jay, agent, "Earlier");
    const target = await start(
      jay,
      agent,
      script("Please.", [add("Likes tables")], [remember({ old: "Nothing", new: "" })]),
    );
    const { revision } = await noteOf(jay, agent);
    const [, refused] = await changesIn(jay, target);
    const position = refused?.position ?? 0;
    await expect(resultAt(jay, target, position)).resolves.toEqual([
      expect.stringContaining("says:\n\nLikes tables"),
    ]);
    await jay.ask(endpoints.saveNote, agent, { text: "", baseRevision: revision });
    await expect(resultAt(jay, target, position)).resolves.toEqual([
      expect.stringContaining(LEFT_OUT),
    ]);
    const next = `Next ${randomUUID()}`;
    await goOn(jay, target, next);
    expect(lastAbout(next)).toContain(LEFT_OUT);
    expect(lastAbout(next)).not.toContain("of 2,000 characters");

    // What it remembers from then on is there again.
    const later = `Later ${randomUUID()}`;
    await goOn(jay, other, script(later, [add("Likes lists")]));
    expect(lastAbout(later)).toContain("Saved. Your note about Jay has 11 of 2,000 characters.");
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
