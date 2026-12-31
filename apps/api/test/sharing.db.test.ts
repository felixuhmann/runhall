import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import type { CreateAgentInput, ShareInput, SharePreview } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import { askPerson, calls, delegate, MONTH } from "./cards.ts";
import {
  accessOf,
  addIssue,
  addPage,
  env,
  found,
  holdAnswer,
  join,
  outcome,
  person,
  pickModel,
  problem,
  read,
  requestsAbout,
  say,
  setPersonBudget,
  stored,
  unrestricted,
  untilRead,
  untilRun,
  usedUpBy,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import { addRoutine, control, remove } from "./routines.ts";
import { listOf, openCard, organize } from "./threads.ts";

let mira: Person;
let jay: Person;
beforeAll(async () => {
  [mira, jay] = await Promise.all([person("Mira"), person("Jay")]);
  await work();
  await work();
});

/** Mira's private agent Desk, and Research, which everyone can use. Both do what a message says. */
async function team(model = "teammate", contextWindow = 32_000) {
  const workspaceId = await found(mira);
  await join(mira, workspaceId, jay);
  const picked = await pickModel(mira, workspaceId, model, { contextWindow });
  const create = async (
    name: string,
    access: CreateAgentInput["access"] = { kind: "public", reads: [], edits: [] },
    its = picked,
  ) => {
    const agentId = randomUUID();
    const about = { name, access, face: "📊", instructions: "Help.", model: its, skillIds: [] };
    await mira.ask(api.agents.create, { workspaceId, agentId }, about);
    return agentId;
  };
  const [desk, research] = [await create("Desk", { kind: "private" }), await create("Research")];
  const ask = async (
    question: string,
    { agentId = desk, shared = false, files = [] as Array<string>, who = mira } = {},
  ): Promise<Target> => {
    const target = { workspaceId, conversationId: randomUUID() };
    await who.ask(api.conversations.ask, target, { files, skills: [], question, agentId, shared });
    return target;
  };
  /** An Only me thread that was asked something and is done. */
  const done = async (question: string, more: Parameters<typeof ask>[1] = {}) => {
    const target = await ask(question, more);
    await untilRun(more.who ?? mira, target, "complete");
    return target;
  };
  return { workspaceId, desk, research, create, ask, done };
}

const preview = (source: Target, agentId: string, who = mira) =>
  who.ask(api.threads.previewShare, source, { agentId });
const inputFor = ({ review, agent }: SharePreview, more: Partial<ShareInput> = {}): ShareInput => ({
  id: randomUUID(),
  agentId: agent.id,
  review,
  leftOut: [],
  files: [],
  ...more,
});
const sharing = (source: Target, input: ShareInput, who = mira) =>
  who.call(api.threads.share, source, input);
async function share(source: Target, agentId: string, more: Partial<ShareInput> = {}) {
  const { id } = await mira.ask(
    api.threads.share,
    source,
    inputFor(await preview(source, agentId), more),
  );
  return { ...source, conversationId: id };
}

const WAIT = { timeout: 30_000, interval: 100 };
const untilTask = (target: Target, state: "waiting" | "complete") =>
  vi.waitFor(async () => {
    expect((await read(mira, target)).tasks).toMatchObject([{ state }]);
  }, WAIT);

/** What a copy keeps of a message in the preview. */
const kept = ({ messages }: SharePreview) =>
  messages.map(({ linksRemoved: _, ...message }) => ({
    kind: "copied",
    sharedBy: mira.id,
    ...message,
  }));

const chat = z.object({
  messages: z.array(z.looseObject({ role: z.string(), content: z.unknown() })),
});
/** What the model got, oldest first, in every request with these words. */
const sentAbout = (words: string) => requestsAbout(words).map(({ body }) => chat.parse(body));

/** Everything that belongs to a thread. */
async function threadIn({ workspaceId, conversationId }: Target) {
  const all = await stored(workspaceId);
  const isIts = (row: { conversationId: string | null }) => row.conversationId === conversationId;
  return {
    thread: all.conversations.filter(({ id }) => id === conversationId),
    runs: all.runs.filter(isIts),
    log: all.log.filter(isIts),
    files: all.files.filter(isIts),
    owners: all.owners.filter(isIts),
  };
}
const threadsOf = async ({ workspaceId }: { workspaceId: string }) =>
  (await stored(workspaceId)).conversations.length;

const find = (who: Person, workspaceId: string, query: string) =>
  who.ask(api.search.find, { workspaceId }, { query });

describe.concurrent("sharing an Only me thread", () => {
  it("leaves the work on an issue where it is, and the copy is an ordinary thread", async () => {
    const { workspaceId, desk, research } = await team();
    const { number } = await addIssue(mira, workspaceId, { title: "Offer" });
    const place = { workspaceId, number: String(number) };
    const comment = (agentId: string) =>
      mira.ask(api.issues.comment, place, {
        id: randomUUID(),
        parentId: null,
        body: `<agent:${agentId}> Continue.`,
      });
    const [source] = (await comment(desk)).threads;
    const own = { workspaceId, conversationId: source!.id };
    await untilRun(mira, own, "complete");
    const copy = await share(own, research);
    const linkOf = async (target: Target) =>
      (await mira.ask(api.threads.read, target, null)).issueNumber;
    expect([await linkOf(own), await linkOf(copy)]).toEqual([number, null]);

    // It is told nothing about reporting there, and can flag what it finds.
    const line = `Ready ${randomUUID()}`;
    await say(jay, copy, calls({ name: "flag_result", input: { line } }));
    await untilRun(jay, copy, "complete");
    expect(JSON.stringify(sentAbout(line)[0])).not.toContain("For work on");
    const { news } = await mira.ask(endpoints.inbox, { workspaceId }, null);
    expect(JSON.stringify(news)).toContain(line);

    // The agent that has the copy gets a thread of its own on the issue.
    const { threads } = await comment(research);
    expect(threads.map(({ agent }) => agent.id).toSorted()).toEqual([desk, research].toSorted());
    expect(threads.map(({ id }) => id)).not.toContain(copy.conversationId);
    expect((await read(jay, copy)).run.status).toBe("complete");
  });

  it("makes one copy, however often the same request arrives", async () => {
    const { research, done } = await team();
    const source = await done("Task about May");
    const input = inputFor(await preview(source, research));
    const count = await threadsOf(source);

    const answers = await Promise.all([sharing(source, input), sharing(source, input)]);
    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    await expect(threadsOf(source)).resolves.toBe(count + 1);
    const copy = { ...source, conversationId: input.id };

    // Both go on, and the browser that never got its answer tries again.
    await say(mira, source, "One more thing");
    await say(jay, copy, "Thanks");
    await Promise.all([untilRun(mira, source, "complete"), untilRun(jay, copy, "complete")]);
    const again = await mira.ask(api.threads.share, source, input);
    expect(again).toMatchObject({ id: input.id });
    expect(again.events.length).toBeGreaterThan(2);
    await expect(threadsOf(source)).resolves.toBe(count + 1);
  });

  it("refuses an ID that belongs to something else", async () => {
    const { research, done } = await team();
    const source = await done("Task about May");
    const input = inputFor(await preview(source, research));
    expect((await sharing(source, input)).status).toBe(200);
    const taken = problem(409, "already_created");

    expect(await outcome(sharing(source, { ...input, leftOut: [1] }))).toEqual(taken);
    const his = await done("Task about June", { agentId: research, who: jay });
    const same = inputFor(await preview(his, research, jay), { id: input.id });
    expect(await outcome(sharing(his, same, jay))).toEqual(taken);
    // Jay cannot see this one, so nothing is there for him, but the ID is taken all the same.
    const hidden = { ...same, id: source.conversationId };
    expect(await outcome(sharing(his, hidden, jay))).toEqual(taken);
    expect((await read(mira, { ...source, conversationId: input.id })).events).toHaveLength(2);
  });

  it("waits until nothing in it works, waits or can be continued", async () => {
    const { workspaceId, desk, research, ask, done } = await team();
    const refused = problem(409, "not_finished");
    const ready = await done("Task about May");
    const input = inputFor(await preview(ready, research));
    const isRefused = async (source: Target) => {
      expect(
        await outcome(mira.call(api.threads.previewShare, source, { agentId: research })),
      ).toEqual(refused);
      expect(await outcome(sharing(source, { ...input, id: randomUUID() }))).toEqual(refused);
    };

    const words = `Task held ${randomUUID()}`;
    const held = holdAnswer(words);
    const working = await ask(words);
    await isRefused(working);
    held.release();

    const paused = await ask("Task Pause here");
    await untilRun(mira, paused, "paused");
    await isRefused(paused);

    const asks = await done(calls(askPerson(MONTH)));
    await isRefused(asks);
    const carded = await done("Task with a card");
    await unrestricted((tx) => openCard(tx, carded, desk));
    await isRefused(carded);

    const waits = await ask(calls(delegate("Task Wait forever")));
    await untilRun(mira, waits, "complete");
    await isRefused(waits);
    const stuck = await ask(calls(delegate("Task Pause here")));
    await untilTask(stuck, "waiting");
    await isRefused(stuck);

    // Someone writes after they looked.
    const more = `Task held ${randomUUID()}`;
    const second = holdAnswer(more);
    await say(mira, ready, more);
    expect(await outcome(sharing(ready, input))).toEqual(refused);
    second.release();
    await untilRun(mira, ready, "complete");
    expect(await outcome(sharing(ready, input))).toEqual(problem(409, "changed_elsewhere"));
    expect((await stored(workspaceId)).log.some(({ kind }) => kind === "copied")).toBe(false);
  });

  it("shares a stopped answer with what was written until then", async () => {
    const { workspaceId, research, create } = await team();
    const model = await pickModel(mira, workspaceId, "stalls");
    const slow = await create("Slow", { kind: "private" }, model);
    const source = { workspaceId, conversationId: randomUUID() };
    const asked = { question: "When?", agentId: slow, shared: false, files: [], skills: [] };
    await mira.ask(api.conversations.ask, source, asked);
    await vi.waitFor(async () => {
      expect((await read(mira, source)).run.draft?.text).toContain("Let me see");
    }, WAIT);
    const { run } = await read(mira, source);
    await mira.ask(api.runs.stop, source, { runId: run.id });
    await untilRun(mira, source, "stopped");
    const copy = await share(source, research);
    expect((await read(jay, copy)).events).toMatchObject([
      { text: "When?" },
      { text: "Let me see", by: slow, isAnswer: true },
    ]);
  });

  it("goes only from one's own finished thread to a public agent that one can use", async () => {
    const { workspaceId, desk, research, create, done } = await team();
    const source = await done("Task about May");
    const input = inputFor(await preview(source, research));
    const roleId = randomUUID();
    await mira.ask(
      api.people.saveReadRole,
      { workspaceId, roleId },
      { name: "Legal", unrestricted: false, memberIds: [mira.id] },
    );
    const legal = await create("Legal", { kind: "public", reads: [roleId], edits: [] });
    const his = await done("Task about June", { agentId: research, who: jay });
    const parent = await done(calls(delegate("Task about July")));
    await untilTask(parent, "complete");
    const [task] = (await read(mira, parent)).tasks;

    for (const [who, from, agentId, status, code] of [
      [mira, source, desk, 400, "invalid"],
      [mira, source, randomUUID(), 404, "not_found"],
      [jay, his, legal, 404, "not_found"],
      [jay, source, research, 404, "not_found"],
      [mira, await done("Task", { agentId: research, shared: true }), research, 400, "invalid"],
      [mira, { workspaceId, conversationId: task!.conversationId! }, research, 400, "invalid"],
    ] as const) {
      expect(await outcome(who.call(api.threads.previewShare, from, { agentId }))).toEqual(
        problem(status, code),
      );
      expect(await outcome(sharing(from, { ...input, id: randomUUID(), agentId }, who))).toEqual(
        problem(status, code),
      );
    }
    for (const wrong of [{ leftOut: [1, 2] }, { leftOut: [9] }, { files: [randomUUID()] }]) {
      expect(await outcome(sharing(source, { ...input, ...wrong }))).toEqual(
        problem(400, "invalid"),
      );
    }
    expect((await stored(workspaceId)).log.some(({ kind }) => kind === "copied")).toBe(false);
  });

  it("takes out what stands beside the ID of a closed page or of a thread", async () => {
    const { workspaceId, research, done } = await team();
    const { id: closed } = await addPage(mira, workspaceId, {
      title: "Pay bands",
      access: { kind: "selected", readerIds: [], roleIds: [] },
    });
    const { id: open } = await addPage(mira, workspaceId, { title: "Prices" });
    const { conversationId } = await done("Task about May");
    const other = randomUUID();
    const source = await done(
      `Task about June\n\nPay bands: ${closed}\n\nPrices: ${open}\n\nA thread: ${conversationId}\n\nOrder ${other}`,
    );
    expect((await preview(source, research)).messages[0]).toMatchObject({
      text: `Task about June\n\n(link removed)\n\nPrices: ${open}\n\n(link removed)\n\nOrder ${other}`,
      linksRemoved: 2,
    });
  });

  it("takes out the closed pages of a project that its agent read or changed", async () => {
    const { workspaceId, research, done } = await team();
    const access = { kind: "selected" as const, readerIds: [], roleIds: [] };
    const { id: pageId } = await addPage(mira, workspaceId, { title: "Pay bands", access });
    const { id: projectId, home } = await mira.ask(
      api.projects.create,
      { workspaceId },
      {
        id: randomUUID(),
        name: "Mobile",
        summary: null,
        leadId: null,
        status: "backlog",
        startOn: null,
        targetOn: null,
        companyId: null,
      },
    );
    const change = { property: "page", pageId };
    const answerTo = async (name: string, input: object) => {
      const source = await done(`Show tools. ${calls({ name, input })}`);
      const [, answer] = (await preview(source, research)).messages;
      return [(await read(mira, source)).events.at(-1), answer?.text];
    };
    await expect(
      answerTo("change_project", { kind: "project", id: projectId, change }),
    ).resolves.toEqual([
      expect.objectContaining({ text: expect.stringContaining(`page <page:${pageId}>`) }),
      expect.stringContaining("page (link removed)"),
    ]);
    await expect(answerTo("read_project", { kind: "project", id: projectId })).resolves.toEqual([
      expect.objectContaining({ text: expect.stringContaining("Pay bands") }),
      "(link removed)",
    ]);

    const link = `/w/${workspaceId}/projects/${projectId}`;
    const said = `Task with [Mobile](${link}), <page:${home!.id}> and <page:${pageId}>`;
    const copy = await share(await done(said), research);
    expect((await read(jay, copy)).events[0]).toMatchObject({
      text: said.replace(`<page:${pageId}>`, "(link removed)"),
    });
  });

  it("keeps the link to a routine that everyone sees, and takes out one that is Only me", async () => {
    const { workspaceId, research, done } = await team();
    const place = { workspaceId, agentId: research };
    const own = await addRoutine(mira, place, { name: "Pay run" });
    const everyones = await addRoutine(mira, place, { name: "Report", who: "everyone" });
    const source = await done(`Task with <routine:${everyones}> and <routine:${own}>`);
    const copy = await share(source, research);
    expect((await read(jay, copy)).events[0]).toMatchObject({
      text: `Task with <routine:${everyones}> and (link removed)`,
    });
    // One in Trash is closed to everyone.
    await remove(mira, { workspaceId }, everyones);
    expect((await preview(source, research)).messages[0]).toMatchObject({ linksRemoved: 2 });
  });

  it("gives away nothing of an Only me routine in Trash, also where no link says it", async () => {
    const { workspaceId, desk, research, done } = await team();
    const place = { workspaceId, agentId: desk };
    const about = { name: "Pay run", instruction: "Ask for the bonus list." };
    const id = await addRoutine(mira, place, about);
    const named = await done(`Task about this.\n\nPay run (${id})\n\nThanks`);
    const opened = await done(
      `Show tools. ${calls({ name: "read_routine", input: { routineId: id } })}`,
    );
    expect(JSON.stringify((await read(mira, opened)).events)).toContain("bonus list");
    await remove(mira, place, id);
    // With an unknown ID the answer lists what is in Trash.
    const listed = await done(`Show tools. ${calls(control(randomUUID(), "restore"))}`);
    expect(JSON.stringify((await read(mira, listed)).events)).toContain("Pay run");
    for (const source of [named, opened, listed]) {
      const { events } = await read(jay, await share(source, research));
      expect(JSON.stringify(events)).toContain("(link removed)");
      expect(JSON.stringify(events)).not.toMatch(/Pay run|bonus list/u);
    }
  });

  it("asks for a new look when a page or the audience changed since", async () => {
    const { workspaceId, research, done } = await team();
    const { id: pageId } = await addPage(mira, workspaceId, { title: "Prices" });
    const source = await done(`Task with [Prices](page:${pageId})`);
    const refused = problem(409, "changed_elsewhere");
    const setAccess = async (readerIds: Array<string> | null) =>
      mira.ask(
        api.pages.setAccess,
        { workspaceId, pageId },
        {
          access: readerIds ? { kind: "selected", readerIds, roleIds: [] } : { kind: "everyone" },
          base: await accessOf(mira, workspaceId, pageId),
        },
      );

    const open = await preview(source, research);
    expect(open.messages[0]).toMatchObject({ linksRemoved: 0 });
    await setAccess([]);
    expect(await outcome(sharing(source, inputFor(open)))).toEqual(refused);
    const closed = await preview(source, research);
    expect(closed.messages[0]).toMatchObject({ linksRemoved: 1, text: "Task with (link removed)" });
    await setAccess(null);
    expect(await outcome(sharing(source, inputFor(closed)))).toEqual(refused);
    await mira.ask(api.pages.trash, { workspaceId, pageId }, null);
    expect(await outcome(sharing(source, inputFor(open)))).toEqual(refused);

    const before = await preview(source, research);
    await join(mira, workspaceId, await person("Ana"));
    expect(await outcome(sharing(source, inputFor(before)))).toEqual(refused);
    expect((await preview(source, research)).people.map(({ name }) => name)).toEqual([
      "Ana",
      "Jay",
      "Mira",
    ]);
  });

  it("copies a file once that came with two messages", async () => {
    const { workspaceId, research, done } = await team();
    const plan = await mira.upload(workspaceId, "plan.csv", "a,1");
    const source = await done("Task with a file", { files: [plan.id] });
    const { runId } = (await threadIn(source)).log[0]!;
    const content = {
      id: randomUUID(),
      text: "Again",
      by: mira.id,
      for: null,
      to: [],
      files: [plan],
    };
    await unrestricted((tx) =>
      tx.event.create({
        data: { ...source, runId, position: 3, kind: "note", words: "Again", content },
      }),
    );
    const copy = await share(source, research, { files: [plan.id] });
    const { files, log } = await threadIn(copy);
    expect(files).toMatchObject([{ name: "plan.csv" }]);
    const sent = [{ id: files[0]!.id, name: "plan.csv", size: 3 }];
    expect(log.map((event) => event.content)).toMatchObject([
      { files: sent },
      { files: [] },
      { files: sent },
    ]);
  });

  it("copies the chosen files and no others", async () => {
    const { workspaceId, research, done } = await team();
    const plan = await mira.upload(workspaceId, "plan.csv", "a,1");
    const wages = await mira.upload(workspaceId, "wages.csv", "b,2");
    const source = await done("Task with files", { files: [plan.id, wages.id] });
    const copy = await share(source, research, { files: [plan.id] });

    const [first] = (await read(jay, copy)).events;
    const files = first?.kind === "copied" ? first.files : [];
    expect(files).toMatchObject([{ name: "plan.csv", size: 3 }]);
    expect(files[0]?.id).not.toBe(plan.id);
    const download = (fileId = "") => jay.call(api.files.download, { workspaceId, fileId }, null);
    expect(await outcome(download(files[0]?.id))).toEqual([200, "a,1"]);
    expect((await download(plan.id)).status).toBe(404);
    expect((await download(wages.id)).status).toBe(404);
    // A file of a message that stays private is not offered.
    const input = inputFor(await preview(source, research), { leftOut: [1], files: [plan.id] });
    expect(await outcome(sharing(source, input))).toEqual(problem(400, "invalid"));
  });
});

describe.concurrent("a long copy", () => {
  const WINDOW = 8000;
  /** A window of this size, which the model enforces, and a private agent with a long thread. */
  async function longTeam() {
    const { workspaceId, desk, research, create, done } = await team(
      `notes-12-within-${WINDOW}`,
      WINDOW,
    );
    const numbers = Array.from({ length: 12 }, (_, index) => index + 1).join(" ");
    await addPage(mira, workspaceId, { title: "All the notes", body: numbers });
    const model = await pickModel(mira, workspaceId, "writes-at-length");
    const writer = await create("Writer", { kind: "private" }, model);
    return { workspaceId, desk, research, writer, done };
  }
  /** Jay asks, and the model takes notes until its window is full and it has to summarize. */
  async function goesOn(copy: Target) {
    const marker = `Take the notes ${randomUUID()}`;
    await say(jay, copy, marker);
    const { events } = await untilRun(jay, copy, "complete");
    expect(events.at(-1)).toMatchObject({ text: "Done after 12 notes." });
    const [first, ...others] = sentAbout(marker);
    for (const { messages } of [first!, ...others]) {
      expect(JSON.stringify(messages).length / 4).toBeLessThan(WINDOW);
    }
    return { text: JSON.stringify(first?.messages), events };
  }

  it("of one giant answer is cut for the model, and whole for people", async () => {
    const { writer, research, done } = await longTeam();
    const source = await done("Write.", { agentId: writer });
    const copy = await share(source, research);
    const { events } = await read(jay, copy);
    expect(events[1]).toMatchObject({
      text: expect.stringMatching(/^The foreword.*afterword\.$/su),
    });

    const { text } = await goesOn(copy);
    expect(text).toMatch(/The foreword.*more characters/su);
    expect(text).not.toContain("The afterword.");
    expect(text).toContain(`read_thread and threadId ${copy.conversationId}`);
  });

  it("of many messages keeps the newest, and is summarized later on", async () => {
    const { workspaceId, research, writer, done } = await longTeam();
    const source = await done("Entry 0. Write.", { agentId: writer });
    const { runId } = (await threadIn(source)).log[0]!;
    // As if a hundred notes had come there.
    await unrestricted((tx) =>
      tx.event.createMany({
        data: Array.from({ length: 100 }, (_, index) => {
          const text = `Entry ${index + 1}. ${"word ".repeat(200)}`;
          return {
            ...source,
            runId,
            position: index + 3,
            kind: "note",
            words: text,
            content: { id: randomUUID(), text, by: mira.id, for: null, to: [], files: [] },
          };
        }),
      }),
    );
    const copy = await share(source, research);
    await mira.ask(
      api.agentTools.set,
      { workspaceId, agentId: research, tool: "read_thread" },
      { rule: "off", base: "on" },
    );
    const { text, events } = await goesOn(copy);
    expect(text).toContain("Entry 100.");
    expect(text).not.toMatch(/Entry [1-9]\. |read_thread/u);
    expect(text).toContain("Say so when they matter.");
    expect(events.filter(({ kind }) => kind === "copied")).toHaveLength(102);

    // Until the window is full again and again.
    let summaries = 0;
    for (let round = 0; round < 12 && summaries === 0; round += 1) {
      const words = `Round ${round} ${randomUUID()} ${"more ".repeat(1500)}`;
      await say(jay, copy, words);
      const { events: now } = await untilRun(jay, copy, "complete");
      summaries = now.filter(({ kind }) => kind === "summary").length;
    }
    expect(summaries).toBeGreaterThan(0);
  });
});

// One after the other, because they wait until the worker has read what every test wrote.
describe("a copy", () => {
  it("opens it for everyone who can use the agent, and leaves the original alone", async () => {
    const { workspaceId, desk, research, done } = await team();
    const source = await done("Task about the Lumo callipers");
    const before = await threadIn(source);
    const { usage } = await stored(workspaceId);

    const seen = await preview(source, research);
    expect(seen).toMatchObject({
      agent: { id: research, name: "Research" },
      model: { model: "teammate" },
      people: [{ name: "Jay" }, { name: "Mira" }],
      names: { [mira.id]: "Mira", [desk]: "Desk" },
      messages: [
        { by: mira.id, isAnswer: false, text: "Task about the Lumo callipers" },
        { by: desk, isAnswer: true, text: "The task is done." },
      ],
    });
    const copy = await share(source, research);
    await expect(threadIn(source)).resolves.toEqual(before);
    expect((await stored(workspaceId)).usage).toEqual(usage);

    const opened = await read(jay, copy);
    expect(opened).toMatchObject({
      shared: true,
      agent: { id: research },
      names: { [mira.id]: "Mira", [desk]: "Desk" },
      run: { status: "complete" },
      events: kept(seen),
    });
    expect(opened.events[0]).not.toHaveProperty("request");
    expect(await outcome(jay.call(api.conversations.read, source, null))).toEqual(
      problem(404, "not_found"),
    );
    const { conversations } = await listOf(jay, { workspaceId, agentId: null }, "active");
    expect(conversations).toMatchObject([
      {
        id: copy.conversationId,
        question: "Task about the Lumo callipers",
        starter: "Mira",
        owners: [{ name: "Mira" }],
        status: "complete",
      },
    ]);
    for (const who of [mira, jay]) {
      expect(await who.ask(endpoints.inbox, { workspaceId }, null)).toMatchObject({
        waiting: [],
        news: [],
      });
    }

    await untilRead();
    expect((await find(jay, workspaceId, "Lumo callipers")).threads).toMatchObject([
      { id: copy.conversationId, copiedFrom: "Mira" },
    ]);
    expect((await find(jay, workspaceId, "task is done")).threads).toMatchObject([
      { id: copy.conversationId, copiedFrom: 'Agent "Desk"' },
    ]);

    // Jay goes on in it, on the model of the agent and for his own budget.
    await say(jay, copy, "Anything new?");
    const { events } = await untilRun(jay, copy, "complete");
    expect(events.at(-1)).toMatchObject({ kind: "step", text: "I read your message." });
    const now = (await stored(workspaceId)).usage;
    expect(now.filter(({ personId }) => personId === jay.id)).toMatchObject([
      { agentId: research },
    ]);
    await setPersonBudget(mira, workspaceId, jay, { unit: "tokens", amount: 1 });
    expect(
      await outcome(
        jay.call(api.conversations.say, copy, {
          id: randomUUID(),
          text: "More?",
          files: [],
          skills: [],
        }),
      ),
    ).toEqual(problem(409, "weekly_budget_used_up", { people: [usedUpBy(jay).person] }));
  });

  it("shows teammates nothing that its person did not include", async () => {
    const { workspaceId, desk, research, create } = await team("follows-thinking");
    const secrets = {
      title: `secrettitle${randomUUID().slice(0, 8)}`,
      note: `secretnote${randomUUID().slice(0, 8)}`,
      page: `secretpage${randomUUID().slice(0, 8)}`,
      body: `secretbody${randomUUID().slice(0, 8)}`,
      leftOut: `secretleft${randomUUID().slice(0, 8)}`,
      file: `secretfile${randomUUID().slice(0, 8)}`,
    };
    const { id: pageId } = await addPage(mira, workspaceId, {
      title: secrets.page,
      body: secrets.body,
      access: { kind: "selected", readerIds: [], roleIds: [] },
    });
    await mira.ask(
      api.agents.saveNote,
      { workspaceId, agentId: desk },
      { text: secrets.note, baseRevision: 0 },
    );
    const lookUp = [[{ name: "read_page", input: { pageId } }]];
    const file = await mira.upload(workspaceId, `${secrets.file}.csv`, "1");
    const source = { workspaceId, conversationId: randomUUID() };
    await mira.ask(api.conversations.ask, source, {
      question: `${secrets.leftOut} Calls: ${JSON.stringify(lookUp)}`,
      agentId: desk,
      shared: false,
      files: [],
      skills: [],
    });
    await untilRun(mira, source, "complete");
    const opened = `See [${secrets.page}](page:${pageId}) and ${env.BASE_URL}/w/${workspaceId}/brain/${pageId}`;
    await mira.ask(api.conversations.say, source, {
      id: randomUUID(),
      text: `${opened} for the harbour`,
      files: [file.id],
      skills: [],
    });
    await untilRun(mira, source, "complete");
    await organize(mira, source, { action: "rename", title: secrets.title, base: null });
    const asked = JSON.stringify(requestsAbout(secrets.leftOut));
    const whole = JSON.stringify(await threadIn(source));
    for (const secret of [...Object.values(secrets), "Thought 1"]) {
      expect(whole + asked).toContain(secret);
    }

    const copy = await share(source, research, { leftOut: [1] });
    const marker = `Hello ${randomUUID()}`;
    const stream = await jay.send(
      "GET",
      `/api/workspaces/${workspaceId}/conversations/${copy.conversationId}/stream`,
    );
    const { value: streamed } = (await stream.body?.getReader().read()) ?? {};
    await say(jay, copy, marker);
    await untilRun(jay, copy, "complete");
    // Another agent of Jay reads the copy with its tools.
    const reader = await create("Reader");
    const reads = [[{ name: "read_thread", input: { threadId: copy.conversationId } }]];
    const other = { workspaceId, conversationId: randomUUID() };
    await jay.ask(api.conversations.ask, other, {
      question: `Calls: ${JSON.stringify(reads)}`,
      agentId: reader,
      shared: true,
      files: [],
      skills: [],
    });
    await untilRun(jay, other, "complete");
    await untilRead();

    const found = await find(jay, workspaceId, "harbour");
    expect(found.threads.map(({ id }) => id)).toContain(copy.conversationId);
    const everything = JSON.stringify([
      await threadIn(copy),
      await read(jay, copy),
      Buffer.from(streamed ?? []).toString(),
      found,
      await listOf(jay, { workspaceId, agentId: null }, "active"),
      requestsAbout(marker).map(({ body }) => body),
      await threadIn(other),
    ]);
    expect(everything).toContain("See (link removed) and (link removed) for the harbour");
    for (const secret of Object.values(secrets)) {
      expect(everything).not.toContain(secret);
      expect((await find(jay, workspaceId, secret)).threads.map(({ snippet }) => snippet)).toEqual(
        expect.not.arrayContaining([
          expect.arrayContaining([expect.objectContaining({ text: secret })]),
        ]),
      );
    }
    const copied = (await threadIn(copy)).log.filter(({ kind }) => kind === "copied");
    expect(copied).toHaveLength(3);
    expect(JSON.stringify(copied)).not.toContain("Thought");
  });

  it("says for whom an agent wrote, and that nothing of it was said here", async () => {
    const { workspaceId, desk, research, done } = await team();
    await done(calls({ name: "start_thread", input: { text: "Task about the Quay" } }));
    const { conversations } = await listOf(mira, { workspaceId, agentId: desk }, "active");
    const started = conversations.find(({ question }) => question === "Task about the Quay");
    const source = { workspaceId, conversationId: started!.id };
    await untilRun(mira, source, "complete");
    const copy = await share(source, research);
    const { events, names } = await read(jay, copy);
    expect(events).toMatchObject([
      { text: "Task about the Quay", by: desk, for: mira.id, isAnswer: false },
      { text: "The task is done.", by: desk, for: null, isAnswer: true },
    ]);
    expect(names).toMatchObject({ [desk]: "Desk", [mira.id]: "Mira" });

    const marker = `Hello ${randomUUID()}`;
    await say(jay, copy, marker);
    await untilRun(jay, copy, "complete");
    const { messages } = sentAbout(marker)[0]!;
    expect(messages.slice(1).map(({ role, content }) => [role, content])).toEqual([
      ["user", expect.stringMatching(/History.*Agent "Desk", working for Mira wrote.*Quay/su)],
      ["user", expect.stringMatching(/History.*Agent "Desk" wrote.*The task is done\./su)],
      ["user", expect.stringContaining(marker)],
    ]);

    await untilRead();
    const other = await done(
      `Show tools. ${calls(
        { name: "read_thread", input: { threadId: copy.conversationId, before: 3 } },
        { name: "find_threads", input: { words: "Quay" } },
      )}`,
      { agentId: research, shared: true, who: jay },
    );
    const last = (await read(jay, other)).events.at(-1);
    const [opened = "", found = ""] = last?.kind === "step" ? last.text.split("\n") : [];
    const history = "Copied from a private thread. It was not said here.";
    const at = events.map((event) => (event.kind === "copied" ? event.at : null));
    expect(JSON.parse(opened)).toMatchObject({
      messages: [
        { position: 2, by: 'Agent "Desk"', at: at[1], history },
        { position: 1, by: 'Agent "Desk", working for Mira', at: at[0], history },
      ],
    });
    expect(JSON.parse(found)).toMatchObject({
      threads: [{ found: { by: 'Agent "Desk", working for Mira', history } }],
    });
  });
});
