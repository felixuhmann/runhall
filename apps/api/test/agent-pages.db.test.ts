import { randomUUID } from "node:crypto";
import { PAGE_BODY_LENGTH, endpoints } from "@company/shared";
import type { AgentAccess, PageAccessInput, PickedModel } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { isSamePlan } from "../src/modules/pages/agent-pages.service.ts";
import type { Selected } from "../src/modules/pages/pages.service.ts";
import { agentIn } from "./agent-work.ts";
import {
  accessOf,
  addPage,
  found,
  join,
  later,
  outcome,
  person,
  pickModel,
  problem,
  say,
  stored,
  unrestricted,
  untilBlocked,
  untilRun,
  work,
} from "./harness.ts";
import type { Person } from "./harness.ts";

let mira: Person;
let jay: Person;
let kim: Person;

beforeAll(async () => {
  [mira, jay, kim] = await Promise.all([person("Mira"), person("Jay"), person("Kim")]);
  await work();
});

/** Mira is in Finance, Jay has no role and Kim is an admin without one. */
async function team() {
  const owner = await person("Owner");
  const workspaceId = await found(owner);
  await join(owner, workspaceId, mira);
  await join(owner, workspaceId, jay);
  await join(owner, workspaceId, kim, "admin");
  const finance = randomUUID();
  const legal = randomUUID();
  await owner.ask(
    endpoints.saveReadRole,
    { workspaceId, roleId: finance },
    { name: "Finance", unrestricted: false, memberIds: [mira.id] },
  );
  await owner.ask(
    endpoints.saveReadRole,
    { workspaceId, roleId: legal },
    { name: "Legal", unrestricted: false, memberIds: [] },
  );
  return {
    owner,
    workspaceId,
    finance,
    legal,
    model: await pickModel(owner, workspaceId, "works"),
  };
}

const PRIVATE: AgentAccess = { kind: "private" };
const reads = (...roles: Array<string>): AgentAccess => ({
  kind: "public",
  reads: roles,
  edits: [],
});

async function create(
  maker: Person,
  workspaceId: string,
  model: PickedModel,
  access: AgentAccess,
  [name, face]: [string, string] = ["Desk", "🧾"],
) {
  const target = { workspaceId, agentId: randomUUID() };
  await maker.ask(endpoints.createAgent, target, {
    skillIds: [],
    name,
    face,
    instructions: "Write reports.",
    model,
    access,
  });
  return target;
}

/** A finished run with an agent, in which it can write. */
async function threadWith(
  asker: Person,
  { workspaceId, agentId }: { workspaceId: string; agentId: string },
  shared = false,
) {
  const target = { workspaceId, conversationId: randomUUID() };
  await asker.ask(endpoints.ask, target, {
    files: [],
    skills: [],
    agentId,
    shared,
    question: "Write a report",
  });
  await untilRun(asker, target, "complete");
  return target;
}

const readPage = (reader: Person, workspaceId: string, pageId: string) =>
  reader.ask(endpoints.page, { workspaceId, pageId }, null);
const history = (reader: Person, workspaceId: string, pageId: string) =>
  reader.ask(endpoints.pageRevisions, { workspaceId, pageId }, null);
const only = (roleIds: Array<string>, ...people: Array<Person>): PageAccessInput => ({
  kind: "selected",
  readerIds: people.map(({ id }) => id),
  roleIds,
});

const idOf = ({ page }: { page: { id: string } | null }) => {
  if (!page) {
    throw new Error("Nothing was saved.");
  }
  return page.id;
};

describe.concurrent("a page that agents wrote", () => {
  it("names them with their faces, and leads to a thread only for those who can open it", async () => {
    const { workspaceId, finance, model } = await team();
    const assistant = await create(mira, workspaceId, model, PRIVATE, ["Assistant", "🦊"]);
    const desk = await create(kim, workspaceId, model, reads(finance), ["Finance desk", "🧮"]);
    const { id: pageId } = await addPage(mira, workspaceId);
    const [hers, theirs] = [await threadWith(mira, assistant), await threadWith(mira, desk, true)];
    await (await agentIn(hers)).edit(pageId, { old: "Salaries", new: "Wages" });
    await (await agentIn(theirs)).edit(pageId, { old: "Wages", new: "Wages and bonuses" });

    const fox = { name: "Assistant", face: "🦊" };
    const abacus = { name: "Finance desk", face: "🧮" };
    const toHers = { agentId: assistant.agentId, conversationId: hers.conversationId };
    const toTheirs = { agentId: desk.agentId, conversationId: theirs.conversationId };
    await expect(history(mira, workspaceId, pageId)).resolves.toMatchObject([
      { number: 3, by: abacus, thread: toTheirs },
      { number: 2, by: fox, thread: toHers },
      { number: 1, by: { name: "Mira", face: null }, thread: null },
    ]);
    // Jay reads the page. He can use neither agent, and the first thread is Mira's alone.
    await expect(history(jay, workspaceId, pageId)).resolves.toMatchObject([
      { number: 3, by: abacus, thread: null },
      { number: 2, by: fox, thread: null },
      { number: 1, by: { name: "Mira", face: null }, thread: null },
    ]);
    expect((await readPage(mira, workspaceId, pageId)).lastEdit).toMatchObject({
      by: abacus,
      thread: toTheirs,
    });
    expect((await readPage(jay, workspaceId, pageId)).lastEdit).toMatchObject({
      by: abacus,
      thread: null,
    });
    const second = { workspaceId, pageId, revision: "2" };
    await expect(mira.ask(endpoints.pageRevision, second, null)).resolves.toMatchObject({
      by: fox,
      thread: toHers,
      body: "Wages",
    });
  });

  it("is found by search like any other", async () => {
    const { workspaceId, model } = await team();
    const desk = await create(mira, workspaceId, model, reads());
    const id = idOf(await (await agentIn(await threadWith(mira, desk))).write({}));
    await expect(
      jay.ask(endpoints.search, { workspaceId }, { query: "zebra" }),
    ).resolves.toMatchObject({ pages: [{ id, title: "Report" }] });
  });

  it("is opened to others by whoever may edit the agent, by admins and by nobody else", async () => {
    const { owner, workspaceId, finance, model } = await team();
    const assistant = await create(mira, workspaceId, model, PRIVATE);
    await mira.ask(endpoints.shareAgent, assistant, { userIds: [jay.id] });
    const byAssistant = await agentIn(await threadWith(jay, assistant));
    const pageId = idOf(await byAssistant.write({}));
    const canManage = async (reader: Person) =>
      (await readPage(reader, workspaceId, pageId)).canManageAccess;
    await expect(
      Promise.all([mira, jay, kim, owner].map((reader) => canManage(reader))),
    ).resolves.toEqual([true, false, true, true]);
    await expect(
      outcome(
        jay.call(
          endpoints.setPageAccess,
          { workspaceId, pageId },
          { access: only([], jay), base: { kind: "everyone" } },
        ),
      ),
    ).resolves.toEqual(problem(403, "forbidden"));
    await mira.ask(
      endpoints.setPageAccess,
      { workspaceId, pageId },
      { access: only([finance]), base: { kind: "everyone" } },
    );

    // Whoever made the agent has no say in its pages once it is gone.
    const open = idOf(await byAssistant.write({}));
    await mira.ask(endpoints.deleteAgent, assistant, null);
    await expect(readPage(mira, workspaceId, open)).resolves.toMatchObject({
      canManageAccess: false,
      lastEdit: { by: { name: "Desk", face: "🧾" }, thread: null },
    });
  });
});

describe.concurrent("an agent that writes", () => {
  it("reaches only what the reader of its thread can open", async () => {
    const { owner, workspaceId, finance, legal, model } = await team();
    const { id: pageId } = await addPage(owner, workspaceId, { access: only([finance]) });
    const edit = { old: "Salaries", new: "Wages" };
    const missing = { text: "There is no page with this ID. Nothing was saved.", page: null };

    const front = await agentIn(
      await threadWith(mira, await create(owner, workspaceId, model, reads())),
    );
    await expect(front.edit(pageId, edit)).resolves.toEqual(missing);
    await expect(front.write({ parentId: pageId })).resolves.toEqual({
      text: "There is no page with the ID in parentId. Nothing was saved.",
      page: null,
    });
    await expect(front.write({ readers: { roles: ["Finance"] } })).resolves.toEqual({
      text: "You have no role, so you could not open this page yourself. Ask the person who wants it how to go on. Nothing was saved.",
      page: null,
    });
    const desk = await agentIn(
      await threadWith(mira, await create(owner, workspaceId, model, reads(finance))),
    );
    await expect(desk.write({ readers: { roles: ["Legal"] } })).resolves.toMatchObject({
      text: expect.stringContaining('You read with "Finance".'),
      page: null,
    });

    // The assistant of Mira works with her access, and that of Jay with his.
    const assistant = await create(mira, workspaceId, model, PRIVATE);
    await mira.ask(endpoints.shareAgent, assistant, { userIds: [jay.id] });
    await expect(
      (await agentIn(await threadWith(jay, assistant))).edit(pageId, edit),
    ).resolves.toEqual(missing);
    const hers = await agentIn(await threadWith(mira, assistant));
    await expect(hers.edit(pageId, edit)).resolves.toMatchObject({ page: { revision: 2 } });

    const { pages } = await stored(workspaceId);
    expect(pages).toHaveLength(2);

    const toBoth = idOf(await desk.write({ readers: { roles: ["finance", "Legal"] } }));
    await expect(accessOf(owner, workspaceId, toBoth)).resolves.toMatchObject({
      readerIds: [],
      roleIds: expect.arrayContaining([finance, legal]),
    });
    // The person stays a reader, as when they restrict a page of their own.
    const toHer = idOf(await hers.write({ readers: { roles: ["Legal"] }, parentId: pageId }));
    await expect(accessOf(owner, workspaceId, toHer)).resolves.toEqual(only([legal], mira));
    await expect(
      outcome(kim.call(endpoints.page, { workspaceId, pageId: toHer }, null)),
    ).resolves.toEqual(problem(404, "not_found"));
  });

  it("is told what is wrong, and then saves nothing", async () => {
    const { workspaceId, model } = await team();
    const desk = await agentIn(
      await threadWith(mira, await create(mira, workspaceId, model, reads())),
    );
    const { id: pageId } = await addPage(mira, workspaceId, { body: "One.\nTwo.\nTwo." });
    const long = "x".repeat(PAGE_BODY_LENGTH);
    for (const [attempt, why] of [
      [desk.write({ title: " " }), "Enter a title."],
      [desk.write({ body: "Bell\u0007" }), "cannot be saved"],
      [
        desk.write({ readers: { roles: ["Sales"] } }),
        'no role "Sales". The roles are "Finance" and "Legal"',
      ],
      [desk.write({ parentId: randomUUID() }), "no page with the ID in parentId"],
      [desk.edit(pageId, { old: "Two", new: "2" }), "occurs 2 times"],
      [
        desk.edit(pageId, { old: "One", new: "1" }, { old: "Three", new: "3" }),
        "edit 2 is not in the page, which may have changed since you read it. An old text has to be exact, with its quotes, dashes and spaces. Read the page again.",
      ],
      [desk.edit(pageId, { old: "", new: long }), "100,000 characters or fewer"],
    ] as const) {
      const { text, page } = await attempt;
      expect(text).toContain(why);
      expect(text).toMatch(/ Nothing was saved\.$/u);
      expect(page).toBeNull();
    }
    const { pages, revisions } = await stored(workspaceId);
    expect(pages).toHaveLength(2);
    expect(revisions).toHaveLength(2);
    const same = await desk.edit(pageId, { old: "One", new: "One" });
    expect(same).toMatchObject({
      text: "The page already says this. Nothing was saved.",
      page: null,
    });
  });

  it("changes the page as it is now, not as it read it", async () => {
    const { workspaceId, model } = await team();
    const thread = await threadWith(mira, await create(mira, workspaceId, model, reads()));
    const desk = await agentIn(thread);
    const { id: pageId } = await addPage(mira, workspaceId, { body: "One.\nTwo." });
    // Jay saves while the agent already waits for the page.
    const edited = await unrestricted(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "page" WHERE "id" = ${pageId}::uuid FOR UPDATE`;
      const saving = jay.call(
        endpoints.savePage,
        { workspaceId, pageId },
        { title: "Pay", body: "Zero.\nOne.\nTwo.", baseRevision: 1 },
      );
      await untilBlocked(tx);
      const editing = desk.edit(pageId, { old: "Two", new: "Three" });
      await untilBlocked(tx, 2);
      return [saving, editing] as const;
    }).then((work_) => Promise.all(work_));
    expect(edited[0].status).toBe(200);
    expect(edited[1].page).toMatchObject({ revision: 3 });
    expect((await readPage(jay, workspaceId, pageId)).body).toBe("Zero.\nOne.\nThree.");
  });

  it("makes one version in each run", async () => {
    const { workspaceId, model } = await team();
    const thread = await threadWith(mira, await create(mira, workspaceId, model, PRIVATE));
    const { id: pageId } = await addPage(mira, workspaceId, { body: "1" });
    const first = await agentIn(thread);
    await first.edit(pageId, { old: "1", new: "2" });
    await first.edit(pageId, { old: "2", new: "3" });
    await say(mira, thread, "And again");
    await untilRun(mira, thread, "complete");
    await (await agentIn(thread)).edit(pageId, { old: "3", new: "4" });
    const { revisions } = await stored(workspaceId);
    expect(
      revisions.filter((row) => row.pageId === pageId).map(({ number, body }) => [number, body]),
    ).toEqual([
      [1, "1"],
      [3, "3"],
      [4, "4"],
    ]);
  });
});

/** Fails when the plan is a refusal. */
function planned({ readers, refusal }: { readers?: Selected | null; refusal?: string }) {
  if (readers === undefined) {
    throw new Error(refusal);
  }
  return { readers };
}

describe.concurrent("a plan that a person approved", () => {
  it("is another one once a role of the same name reaches other people", async () => {
    const { owner, workspaceId, finance, legal, model } = await team();
    const desk = await agentIn(
      await threadWith(mira, await create(mira, workspaceId, model, PRIVATE)),
    );
    const plan = async () => planned(await desk.planPage({ readers: { roles: ["Finance"] } }));
    const approved = await plan();
    expect(approved.readers).toEqual({ readerIds: [mira.id], roleIds: [finance] });
    const rename = (roleId: string, name: string, member: Person) =>
      owner.ask(
        endpoints.saveReadRole,
        { workspaceId, roleId },
        { name, unrestricted: false, memberIds: [member.id] },
      );
    expect(isSamePlan(approved, await plan())).toBe(true);
    await rename(finance, "Budget", mira);
    await rename(legal, "Finance", jay);
    expect(isSamePlan(approved, await plan())).toBe(false);
  });

  it("is another one once the page opens to others, and not when its text changes", async () => {
    const { workspaceId, finance, legal, model } = await team();
    const desk = await agentIn(
      await threadWith(mira, await create(mira, workspaceId, model, PRIVATE)),
    );
    const { id: pageId } = await addPage(mira, workspaceId, {
      body: "Due: Monday",
      access: only([finance, legal], mira, jay),
    });
    const target = { workspaceId, pageId };
    const plan = async () => planned(await desk.planEdit(pageId, { old: "Monday", new: "Friday" }));
    const approved = await plan();
    expect(approved.readers?.roleIds.toSorted()).toEqual([finance, legal].toSorted());
    await jay.ask(endpoints.savePage, target, {
      title: "Dates",
      body: "Now due: Monday",
      baseRevision: 1,
    });
    const reversed = approved.readers && {
      readerIds: approved.readers.readerIds.toReversed(),
      roleIds: approved.readers.roleIds.toReversed(),
    };
    expect(isSamePlan({ readers: reversed }, await plan())).toBe(true);
    await mira.ask(endpoints.setPageAccess, target, {
      access: { kind: "everyone" },
      base: only([legal, finance], jay, mira),
    });
    const now = await plan();
    expect(now.readers).toBeNull();
    expect(isSamePlan(approved, now)).toBe(false);
    expect(isSamePlan(now, now)).toBe(true);
  });
});

// Never concurrent, because the clock belongs to every test.
describe("an earlier version", () => {
  it("comes back as a new one, and keeps what the page said", async () => {
    const { workspaceId, model } = await team();
    const desk = await agentIn(
      await threadWith(mira, await create(mira, workspaceId, model, reads())),
    );
    const { id: pageId } = await addPage(mira, workspaceId);
    await desk.edit(pageId, { old: "Salaries", new: "Nonsense" });
    const target = { workspaceId, pageId };
    const restore = (number: number, baseRevision: number) =>
      jay.call(
        endpoints.restoreRevision,
        { ...target, revision: String(number) },
        { baseRevision },
      );
    await jay.ask(endpoints.savePage, target, { title: "Pay", body: "Mine", baseRevision: 2 });

    await expect(outcome(restore(1, 2))).resolves.toEqual(problem(409, "changed_elsewhere"));
    await expect(outcome(restore(9, 3))).resolves.toEqual(problem(404, "not_found"));
    const restored = await outcome(restore(1, 3));
    expect(restored[0]).toBe(200);
    // The request can be repeated.
    await expect(outcome(restore(1, 3))).resolves.toEqual(restored);
    // Jay wrote version 3 just before, and it stays all the same.
    const versions = await history(jay, workspaceId, pageId);
    expect(versions.map(({ number, by }) => [number, by.name])).toEqual([
      [4, "Jay"],
      [3, "Jay"],
      [2, "Desk"],
      [1, "Mira"],
    ]);
    expect((await readPage(jay, workspaceId, pageId)).body).toBe("Salaries");
  });

  it("begins a new version of an agent after ten minutes, also in one run", async () => {
    const { workspaceId, model } = await team();
    const desk = await agentIn(
      await threadWith(mira, await create(mira, workspaceId, model, reads())),
    );
    const { id: pageId } = await addPage(mira, workspaceId, { body: "1" });
    await desk.edit(pageId, { old: "1", new: "2" });
    await later(11 * 60 * 1000, () => desk.edit(pageId, { old: "2", new: "3" }));
    const versions = await history(mira, workspaceId, pageId);
    expect(versions.map(({ number }) => number)).toEqual([3, 2, 1]);
  });
});
