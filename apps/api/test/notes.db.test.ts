import { randomUUID } from "node:crypto";
import { NOTE_LENGTH, endpoints } from "@company/shared";
import type { AgentAccess } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import { agentIn } from "./agent-work.ts";
import {
  found,
  join,
  outcome,
  person,
  pickModel,
  problem,
  read,
  replaceModel,
  requestsAbout,
  say,
  unrestricted,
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

const PUBLIC: AgentAccess = { kind: "public", reads: [], edits: [] };

/** The owner made the agent. Mira and Jay use it, and none of the three sees more of a note. */
async function team(
  access: AgentAccess = PUBLIC,
  { model = "works", contextWindow = 32_000 }: { model?: string; contextWindow?: number } = {},
) {
  const owner = await person("Owner");
  const workspaceId = await found(owner);
  await join(owner, workspaceId, mira);
  await join(owner, workspaceId, jay);
  const agent = { workspaceId, agentId: randomUUID() };
  await owner.ask(endpoints.createAgent, agent, {
    name: "Desk",
    face: "🧾",
    instructions: "Answer.",
    model: await pickModel(owner, workspaceId, model, { contextWindow }),
    access,
  });
  if (access.kind === "private") {
    await owner.ask(endpoints.shareAgent, agent, { userIds: [mira.id, jay.id] });
  }
  return { owner, agent };
}
type AgentTarget = Awaited<ReturnType<typeof team>>["agent"];

async function start(
  asker: Person,
  { workspaceId, agentId }: AgentTarget,
  question: string,
  shared = false,
) {
  const target = { workspaceId, conversationId: randomUUID() };
  await asker.ask(endpoints.ask, target, { agentId, shared, question });
  return target;
}

const noteOf = (reader: Person, agent: AgentTarget) => reader.ask(endpoints.note, agent, null);
const saveNote = (writer: Person, agent: AgentTarget, text: string, baseRevision: number) =>
  writer.call(endpoints.saveNote, agent, { text, baseRevision });

const sent = z.object({ messages: z.array(z.looseObject({ content: z.unknown() })) });
/** The texts of every request that contains these words. */
const sentAbout = (words: string) =>
  requestsAbout(words).map(({ body }) =>
    sent.parse(body).messages.map(({ content }) => String(content)),
  );

const isSummary = ([system = ""]: Array<string>) => system.includes("context summarization");

/** A thread in whose finished run the agent can still do something. */
async function threadFor(asker: Person, agent: AgentTarget): Promise<Target> {
  const target = await start(asker, agent, "Remember this");
  await untilRun(asker, target, "complete");
  return target;
}

const rowsOf = ({ workspaceId }: AgentTarget) =>
  unrestricted((tx) =>
    tx.personNote.findMany({
      where: { workspaceId },
      select: { userId: true, revision: true, text: true, authorId: true },
      orderBy: { revision: "asc" },
    }),
  );

const untilRequests = (words: string, count: number) =>
  vi.waitFor(
    () => {
      expect(requestsAbout(words).length).toBeGreaterThanOrEqual(count);
    },
    { timeout: 30_000 },
  );

describe.concurrent("the note about a person", () => {
  it.each([["public", PUBLIC] as const, ["private", { kind: "private" } as const] as const])(
    "is in their next request to a %s agent, right before what they say",
    async (_, access) => {
      const { agent } = await team(access);
      const wish = `Quokka ${randomUUID()}`;
      expect((await saveNote(jay, agent, wish, 0)).status).toBe(200);
      const question = `Why ${randomUUID()}?`;
      const target = await start(jay, agent, question);
      await untilRun(jay, target, "complete");
      const [messages = []] = sentAbout(question);
      expect(messages.slice(1)).toEqual([
        `Note from Runhall, not from the person: This is your note about Jay. It says how Jay likes to work. What Jay writes now counts more. Do not repeat it in a thread others can read.\n\n${wish}`,
        question,
      ]);
      // Later in the thread, it stands before what they say then.
      const again = `Again ${randomUUID()}`;
      await say(jay, target, again);
      await untilRun(jay, target, "complete");
      const [next = []] = sentAbout(again);
      expect(next.at(-1)).toBe(again);
      expect(next.at(-2)).toContain(wish);
      expect(next.filter((text) => text.includes(wish))).toHaveLength(1);

      const other = `Other ${randomUUID()}`;
      await untilRun(mira, await start(mira, agent, other), "complete");
      expect(sentAbout(other)).not.toHaveLength(0);
      expect(JSON.stringify(sentAbout(other))).not.toMatch(/Quokka|your note/u);
    },
  );

  it("stays with them in a shared thread", async () => {
    const { owner, agent } = await team();
    const [his, hers] = [`Quokka ${randomUUID()}`, `Wombat ${randomUUID()}`];
    await jay.ask(endpoints.saveNote, agent, { text: his, baseRevision: 0 });
    await mira.ask(endpoints.saveNote, agent, { text: hers, baseRevision: 0 });
    const [first, second] = [`First ${randomUUID()}`, `Second ${randomUUID()}`];
    const thread = await start(jay, agent, first, true);
    await untilRun(jay, thread, "complete");
    await say(mira, thread, second);
    await untilRun(mira, thread, "complete");
    const [toJay] = sentAbout(first);
    const [toMira] = sentAbout(second);
    expect(JSON.stringify(toJay)).toContain(his);
    expect(JSON.stringify(toJay)).not.toContain(hers);
    expect(JSON.stringify(toMira)).toContain(hers);
    expect(JSON.stringify(toMira)).not.toContain(his);

    // Nobody finds it anywhere, also not the one who owns the workspace and made the agent.
    for (const reader of [mira, owner]) {
      const { workspaceId, agentId } = agent;
      const seen = JSON.stringify([
        await read(reader, thread),
        await reader.ask(endpoints.agent, agent, null),
        await noteOf(reader, agent),
        await reader.ask(
          endpoints.conversations,
          { workspaceId },
          { agentId, place: "active", after: null },
        ),
        await reader.ask(endpoints.searchPages, { workspaceId }, { query: "quokka" }),
        await reader.ask(endpoints.stepResults, { ...thread, position: "2" }, null),
      ]);
      expect(seen).not.toContain("Quokka");
    }
    const events = await unrestricted((tx) =>
      tx.event.findMany({ where: { conversationId: thread.conversationId } }),
    );
    expect(JSON.stringify(events)).not.toMatch(/Quokka|Wombat/u);
  });

  it("is in every request of a long run, and in no summary", async () => {
    const { agent } = await team(PUBLIC, { model: "notes-28-within-1500", contextWindow: 1500 });
    const wish = `Quokka ${randomUUID()}`;
    await jay.ask(endpoints.saveNote, agent, { text: wish, baseRevision: 0 });
    const question = `List them ${randomUUID()}`;
    const { events } = await untilRun(jay, await start(jay, agent, question), "complete");
    expect(events.filter(({ kind }) => kind === "summary").length).toBeGreaterThan(0);
    const requests = sentAbout(question);
    const summaries = requests.filter(isSummary);
    expect(summaries.length).toBeGreaterThan(0);
    expect(JSON.stringify(summaries)).not.toContain("Quokka");
    const steps = requests.filter((texts) => !isSummary(texts));
    expect(steps.map((texts) => texts.findIndex((text) => text.includes(wish)))).toEqual(
      steps.map(() => 1),
    );
  });

  it("stays the same for a whole run, unless they clear it", async () => {
    const { agent } = await team(PUBLIC, { model: "steps-6-every-400" });
    const first = await jay.ask(endpoints.saveNote, agent, { text: "Quokka", baseRevision: 0 });
    const question = `Long ${randomUUID()}`;
    const target = await start(jay, agent, question);
    await untilRequests(question, 1);
    const second = await jay.ask(endpoints.saveNote, agent, {
      text: "Wombat",
      baseRevision: first.revision,
    });
    await untilRequests(question, 3);
    expect(JSON.stringify(sentAbout(question).slice(0, 3))).not.toContain("Wombat");
    expect(sentAbout(question)[2]?.join(" ")).toContain("Quokka");
    await jay.ask(endpoints.saveNote, agent, { text: "", baseRevision: second.revision });
    const before = requestsAbout(question).length;
    await untilRun(jay, target, "complete");
    // The one that went out while the note was being cleared may still have it.
    const after = sentAbout(question).slice(before + 1);
    expect(after.length).toBeGreaterThan(0);
    expect(JSON.stringify(after)).not.toMatch(/Quokka|Wombat|your note/u);
  });
});

describe.concurrent("a run that pauses", () => {
  it("goes on with the note it began with", async () => {
    const { owner, agent } = await team(PUBLIC, { model: "quotes-and-fails" });
    const { revision } = await jay.ask(endpoints.saveNote, agent, {
      text: "Quokka",
      baseRevision: 0,
    });
    const question = `Pause ${randomUUID()}`;
    const target = await start(jay, agent, question);
    await untilRun(jay, target, "paused");
    await jay.ask(endpoints.saveNote, agent, { text: "Wombat", baseRevision: revision });
    const before = requestsAbout(question).length;
    const model = await replaceModel(owner, jay, target, "researcher");
    await say(jay, target, null, randomUUID(), model);
    await untilRun(jay, target, "complete");
    const after = sentAbout(question).slice(before);
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((texts) => texts.join(" ").includes("Quokka"))).toBe(true);
    expect(JSON.stringify(after)).not.toContain("Wombat");
  });

  it("gets back what the model thought after they cleared the note", async () => {
    const { owner, agent } = await team(PUBLIC, { model: "quotes-and-fails" });
    const { revision } = await jay.ask(endpoints.saveNote, agent, {
      text: "Quokka",
      baseRevision: 0,
    });
    const question = `Think ${randomUUID()}`;
    const target = await start(jay, agent, question);
    await untilRun(jay, target, "paused");
    await jay.ask(endpoints.saveNote, agent, { text: "", baseRevision: revision });
    const model = await replaceModel(owner, jay, target, "thinks");
    await say(jay, target, null, randomUUID(), model);
    await untilRun(jay, target, "complete");
    const last = JSON.stringify(requestsAbout(question).at(-1));
    expect(last).toContain("Thought about searching.");
    expect(last).toMatch(/signed-\d+/u);
    expect(last).not.toContain("Quokka");
  });

  it("never gets a note of someone who left and came back", async () => {
    const { owner, agent } = await team(PUBLIC, { model: "quotes-and-fails" });
    const old = await jay.ask(endpoints.saveNote, agent, { text: "Quokka", baseRevision: 0 });
    const question = `Leave ${randomUUID()}`;
    const target = await start(jay, agent, question, true);
    await untilRun(jay, target, "paused");
    const { workspaceId } = agent;
    await owner.ask(endpoints.removeMember, { workspaceId, userId: jay.id }, null);
    await join(owner, workspaceId, jay);
    await jay.ask(endpoints.saveNote, agent, { text: "Wombat", baseRevision: 0 });

    const before = requestsAbout(question).length;
    const model = await replaceModel(owner, mira, target, "researcher");
    await say(mira, target, null, randomUUID(), model);
    await untilRun(mira, target, "complete");
    const after = sentAbout(question).slice(before);
    expect(after.length).toBeGreaterThan(0);
    expect(JSON.stringify(after)).not.toMatch(/Quokka|Wombat|your note/u);
    // A window from before cannot save over the new one either.
    await expect(outcome(saveNote(jay, agent, "Old window", old.revision))).resolves.toEqual(
      problem(409, "changed_elsewhere"),
    );
  });
});

describe.concurrent("saving a note", () => {
  it("is refused over a newer one, can be repeated, and clears everything with an empty text", async () => {
    const { agent } = await team();
    const empty = { revision: 0, text: "", lastEdit: null };
    await expect(noteOf(jay, agent)).resolves.toEqual(empty);
    await expect(
      jay.ask(endpoints.saveNote, agent, { text: "", baseRevision: 0 }),
    ).resolves.toEqual(empty);
    const saved = await jay.ask(endpoints.saveNote, agent, {
      text: " Short answers\r\nIn German ",
      baseRevision: 0,
    });
    expect(saved).toMatchObject({
      revision: expect.any(Number),
      text: "Short answers\nIn German",
      lastEdit: { by: { name: "Jay", face: null } },
    });
    await expect(
      jay.ask(endpoints.saveNote, agent, { text: saved.text, baseRevision: 0 }),
    ).resolves.toEqual(saved);
    const refused = problem(409, "changed_elsewhere");
    await expect(outcome(saveNote(jay, agent, "Long answers", 0))).resolves.toEqual(refused);
    await expect(outcome(saveNote(jay, agent, "", 0))).resolves.toEqual(refused);
    for (const text of ["x".repeat(NOTE_LENGTH + 1), "Bell\u0007"]) {
      await expect(outcome(saveNote(jay, agent, text, saved.revision))).resolves.toEqual(
        problem(400, "invalid"),
      );
    }
    const cleared = await jay.ask(endpoints.saveNote, agent, {
      text: "",
      baseRevision: saved.revision,
    });
    expect(cleared).toEqual({ ...empty, revision: cleared.revision });
    expect(cleared.revision).toBeGreaterThan(saved.revision);
    await expect(rowsOf(agent)).resolves.toEqual([
      { userId: jay.id, revision: cleared.revision, text: "", authorId: jay.id },
    ]);
    // A window that still shows the old note cannot bring it back unseen.
    await expect(outcome(saveNote(jay, agent, "In French", saved.revision))).resolves.toEqual(
      refused,
    );
  });

  it("needs an agent they can use, and ends with their membership", async () => {
    const { owner, agent } = await team({ kind: "private" });
    await jay.ask(endpoints.saveNote, agent, { text: "Short answers", baseRevision: 0 });
    await owner.ask(endpoints.stopSharingAgent, { ...agent, userId: jay.id }, null);
    const missing = problem(404, "not_found");
    await expect(outcome(jay.call(endpoints.note, agent, null))).resolves.toEqual(missing);
    await expect(outcome(saveNote(jay, agent, "More", 1))).resolves.toEqual(missing);
    expect(await rowsOf(agent)).toHaveLength(1);
    await owner.ask(
      endpoints.removeMember,
      { workspaceId: agent.workspaceId, userId: jay.id },
      null,
    );
    await expect(rowsOf(agent)).resolves.toEqual([]);
  });
});

describe.concurrent("an agent that changes its note", () => {
  it.each([["public", PUBLIC] as const, ["private", { kind: "private" } as const] as const])(
    "keeps both changes when two threads of a %s one make them at once",
    async (_, access) => {
      const { agent } = await team(access);
      const [one, other] = [
        await agentIn(await threadFor(jay, agent)),
        await agentIn(await threadFor(jay, agent)),
      ];
      await expect(one.remember({ old: "", new: "Likes tables" })).resolves.toEqual({
        isSaved: true,
        revision: expect.any(Number),
        text: "Saved. Your note about Jay has 12 of 2,000 characters.",
      });
      const results = await Promise.all([
        one.remember({ old: "tables", new: "short tables" }),
        other.remember({ old: "", new: "Works in Finance" }),
      ]);
      expect(results.map(({ isSaved }) => isSaved)).toEqual([true, true]);
      await expect(rowsOf(agent)).resolves.toHaveLength(3);
      await expect(noteOf(jay, agent)).resolves.toMatchObject({
        text: "Likes short tables\nWorks in Finance",
        lastEdit: { by: { name: "Desk", face: "🧾" } },
      });
      await expect(noteOf(mira, agent)).resolves.toMatchObject({ revision: 0, text: "" });
    },
  );

  it("gets the whole note back when it cannot be changed", async () => {
    const { agent } = await team();
    const desk = await agentIn(await threadFor(jay, agent));
    await expect(desk.remember({ old: "Tables", new: "Lists" })).resolves.toEqual({
      isSaved: false,
      revision: 0,
      text: "The old text of edit 1 is not in the note, which may have changed since you read it. An old text has to be exact, with its quotes, dashes and spaces. Nothing was saved. Your note about Jay has 0 of 2,000 characters.",
    });
    const text = `Tables. ${"x".repeat(1990)}`;
    const { revision } = await jay.ask(endpoints.saveNote, agent, { text, baseRevision: 0 });
    await expect(desk.remember({ old: "", new: "Works in Finance" })).resolves.toEqual({
      isSaved: false,
      revision,
      text: `With this the note would have 2,015 of 2,000 characters. Shorten or remove something in the same call. Nothing was saved. Your note about Jay has 1,998 of 2,000 characters and says:\n\n${text}`,
    });
    // Spaces at the end and the same passage again change nothing.
    for (const edit of [
      { old: "", new: "  " },
      { old: "Tables.", new: "Tables." },
    ]) {
      await expect(desk.remember(edit)).resolves.toMatchObject({
        isSaved: false,
        revision,
        text: expect.stringContaining("The note already says this. Nothing was saved."),
      });
    }
    // What counts is the note after all edits.
    await expect(
      desk.remember({ old: "", new: "Works in Finance" }, { old: "x".repeat(1990), new: "" }),
    ).resolves.toMatchObject({ isSaved: true });
    await expect(noteOf(jay, agent)).resolves.toMatchObject({
      text: "Tables. \nWorks in Finance",
    });
  });

  it("is told when the person has left, and nothing else is lost", async () => {
    const { owner, agent } = await team();
    const target = await start(jay, agent, "Remember this", true);
    await untilRun(jay, target, "complete");
    const desk = await agentIn(target);
    await owner.ask(
      endpoints.removeMember,
      { workspaceId: agent.workspaceId, userId: jay.id },
      null,
    );
    await expect(desk.remember({ old: "", new: "Likes tables" })).resolves.toEqual({
      isSaved: false,
      revision: 0,
      text: "The person this note is about has left the workspace. Nothing was saved.",
    });
    await expect(rowsOf(agent)).resolves.toEqual([]);
  });
});
