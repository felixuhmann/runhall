import { randomUUID } from "node:crypto";
import { api, endpoints, PAGE_BODY_LENGTH } from "@company/shared";
import type { Page, PageAccessInput } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import type { z } from "zod";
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
  stored,
  trashedDaysAgo,
} from "./harness.ts";
import type { Person } from "./harness.ts";

let owner: Person;
let admin: Person;
let ana: Person;
let kim: Person;

beforeAll(async () => {
  [owner, admin, ana, kim] = await Promise.all([
    person("Owner"),
    person("Admin"),
    person("Ana"),
    person("Kim"),
  ]);
});

async function team() {
  const workspaceId = await found(owner);
  await join(owner, workspaceId, admin, "admin");
  await join(owner, workspaceId, ana);
  await join(owner, workspaceId, kim);
  return workspaceId;
}

const everyone: PageAccessInput = { kind: "everyone" };
const only = (...readers: Array<Person>): PageAccessInput => ({
  kind: "selected",
  readerIds: readers.map(({ id }) => id),
  roleIds: [],
});

const missing = problem(404, "not_found");
const forbidden = problem(403, "forbidden");

const read = (reader: Person, workspaceId: string, { id }: { id: string }) =>
  reader.ask(endpoints.page, { workspaceId, pageId: id }, null);
const save = (
  writer: Person,
  workspaceId: string,
  { id, title, body, revision }: Page,
  change: { title?: string; body?: string },
) =>
  writer.call(
    endpoints.savePage,
    { workspaceId, pageId: id },
    { title, body, baseRevision: revision, ...change },
  );
/** Starts from the access the page has now, unless `base` says otherwise. */
const setAccess = async (
  actor: Person,
  workspaceId: string,
  { id }: { id: string },
  access: PageAccessInput,
  base?: PageAccessInput,
) =>
  actor.call(
    endpoints.setPageAccess,
    { workspaceId, pageId: id },
    { access, base: base ?? (await accessOf(owner, workspaceId, id)) },
  );
const trash = (actor: Person, workspaceId: string, { id }: { id: string }) =>
  actor.call(endpoints.trashPage, { workspaceId, pageId: id }, null);
const restore = (actor: Person, workspaceId: string, { id }: { id: string }) =>
  actor.call(endpoints.restorePage, { workspaceId, pageId: id }, null);
const list = (reader: Person, workspaceId: string) =>
  reader.ask(endpoints.pages, { workspaceId }, null);
const search = async (reader: Person, workspaceId: string, query: string) =>
  (await reader.ask(api.search.find, { workspaceId }, { query })).pages;
/** The kept versions of a page, newest first. */
const history = async (reader: Person, workspaceId: string, { id }: { id: string }) =>
  (await reader.ask(endpoints.pageRevisions, { workspaceId, pageId: id }, null)).map(
    ({ number, title }) => [number, title],
  );
const titles = (pages: Array<{ title: string }>) => pages.map(({ title }) => title);

/** Everything the workspace shows a person without naming a page. */
const everythingFor = async (reader: Person, workspaceId: string) =>
  JSON.stringify([
    await list(reader, workspaceId),
    await reader.ask(endpoints.trash, { workspaceId }, null),
    await search(reader, workspaceId, "salaries"),
    await search(reader, workspaceId, "pay"),
    await reader.ask(endpoints.people, { workspaceId }, null),
    await reader.ask(endpoints.workspace, { workspaceId }, null),
  ]);

interface Endpoint {
  method: string;
  path: string;
  input: z.ZodType;
  output: z.ZodType;
}
const pageEndpoints = Object.entries<Endpoint>(endpoints).filter(([, { path }]) =>
  path.includes(":pageId"),
);
const inputFor = (name: string) =>
  new Map<string, unknown>([
    ["savePage", { title: "Taken", body: "Taken", baseRevision: 1 }],
    ["movePage", { parentId: null, afterId: null }],
    ["restoreRevision", { baseRevision: 1 }],
    ["setPageAccess", { access: everyone, base: only(ana) }],
    ["completeText", { before: "Pay", after: "" }],
    ["rewriteText", { text: "Pay", instruction: "Shorter" }],
  ]).get(name) ?? null;

describe.concurrent("a new workspace", () => {
  it("has a home page", async () => {
    const workspaceId = await found(owner);
    const home = await read(owner, workspaceId, { id: workspaceId });
    expect(home).toMatchObject({
      title: "Home",
      parentId: null,
      revision: 1,
      lastEdit: { by: { name: "Owner", face: null }, thread: null },
      access: { kind: "everyone" },
      canManageAccess: false,
    });
    await expect(list(owner, workspaceId)).resolves.toEqual([
      { id: workspaceId, parentId: null, title: "Home", restricted: false },
    ]);
  });

  it("keeps its home page open and out of Trash", async () => {
    const workspaceId = await team();
    const home = { id: workspaceId };
    await expect(outcome(trash(owner, workspaceId, home))).resolves.toEqual(forbidden);
    await expect(outcome(setAccess(owner, workspaceId, home, only()))).resolves.toEqual(forbidden);
    expect((await save(ana, workspaceId, await read(ana, workspaceId, home), {})).status).toBe(200);
  });
});

describe.concurrent("a page", () => {
  it("is created below its parent, for the people its writer chose", async () => {
    const workspaceId = await team();
    const parent = await addPage(owner, workspaceId);
    const page = await addPage(ana, workspaceId, {
      title: " Refunds ",
      body: "One\r\nTwo\ttabs\rThree",
      parentId: parent.id,
      access: only(kim),
    });
    expect(page).toMatchObject({
      parentId: parent.id,
      title: "Refunds",
      body: "One\nTwo\ttabs\nThree",
      revision: 1,
      lastEdit: { by: { name: "Ana" } },
      access: { kind: "selected", readers: [{ name: "Ana" }, { name: "Kim" }], roles: [] },
      canManageAccess: true,
    });
  });

  it("gets an ID nobody can choose", async () => {
    const workspaceId = await team();
    const chosen = randomUUID();
    const input = { title: "Mine", body: "", parentId: null, access: everyone };
    const answer = await kim.send("POST", `/api/workspaces/${workspaceId}/pages`, {
      ...input,
      id: chosen,
    });
    expect(answer.status).toBe(200);
    const put = await kim.send("PUT", `/api/workspaces/${workspaceId}/pages/${chosen}`, input);
    expect(put.status).toBe(404);
    const ids = (await list(kim, workspaceId)).map(({ id }) => id);
    expect(ids).toHaveLength(2);
    expect(ids).not.toContain(chosen);
  });

  it("refuses text it could not store or show", async () => {
    const workspaceId = await found(owner);
    const invalid = problem(400, "invalid");
    const attempt = (input: { title?: string; body?: string }) =>
      outcome(
        owner.call(
          endpoints.createPage,
          { workspaceId },
          { title: "Pay", body: "", parentId: null, access: everyone, ...input },
        ),
      );
    for (const input of [
      { title: "  " },
      { title: "x".repeat(201) },
      { title: "Two\nlines" },
      { title: "Nul\0" },
      { body: "Nul\0" },
      { body: "Bell\u0007" },
      { body: "Half \ud83d of a character" },
      { body: "x".repeat(PAGE_BODY_LENGTH + 1) },
    ]) {
      await expect(attempt(input)).resolves.toEqual(invalid);
    }
  });

  it.each(["€", '"', "\n", "é-ü "])("holds the longest text of %j", async (character) => {
    const workspaceId = await found(owner);
    const body = character.repeat(PAGE_BODY_LENGTH / character.length);
    await expect(addPage(owner, workspaceId, { body })).resolves.toMatchObject({ body });
  });

  it("can be read and changed by a member, who sees who did", async () => {
    const workspaceId = await team();
    const page = await addPage(owner, workspaceId);
    expect((await save(ana, workspaceId, page, { title: "Wages", body: "" })).status).toBe(200);
    await expect(read(kim, workspaceId, page)).resolves.toMatchObject({
      title: "Wages",
      body: "",
      revision: 2,
      lastEdit: { by: { name: "Ana" } },
      canManageAccess: false,
    });
    const revisions = await kim.ask(
      endpoints.pageRevisions,
      { workspaceId, pageId: page.id },
      null,
    );
    expect(revisions).toMatchObject([
      { number: 2, title: "Wages", by: { name: "Ana" } },
      { number: 1, title: "Pay", by: { name: "Owner" } },
    ]);
    const first = { workspaceId, pageId: page.id, revision: "1" };
    await expect(kim.ask(endpoints.pageRevision, first, null)).resolves.toMatchObject({
      title: "Pay",
      body: "Salaries",
      by: { name: "Owner" },
    });
    for (const revision of ["3", "0", "-1", "1.5", "9999999999", "one"]) {
      await expect(
        outcome(kim.call(endpoints.pageRevision, { ...first, revision }, null)),
      ).resolves.toEqual(missing);
    }
  });
});

// Never concurrent, because the clock belongs to every test.
describe("a save", () => {
  it("that repeats changes nothing, and one from an old revision is refused", async () => {
    const workspaceId = await team();
    const page = await addPage(owner, workspaceId);
    const once = await outcome(save(ana, workspaceId, page, { title: "Ana" }));
    expect(once[0]).toBe(200);
    await expect(outcome(save(ana, workspaceId, page, { title: "Ana" }))).resolves.toEqual(once);
    await expect(outcome(save(kim, workspaceId, page, { title: "Kim" }))).resolves.toEqual(
      problem(409, "changed_elsewhere"),
    );
    await expect(
      outcome(save(kim, workspaceId, { ...page, revision: 9 }, { title: "Kim" })),
    ).resolves.toEqual(problem(409, "changed_elsewhere"));
    await expect(history(kim, workspaceId, page)).resolves.toEqual([
      [2, "Ana"],
      [1, "Pay"],
    ]);
  });

  it("within ten minutes of one's own takes its place, but not that of the first or of someone else", async () => {
    const workspaceId = await team();
    const page = await addPage(owner, workspaceId);
    const write = async (writer: Person, revision: number, title: string) =>
      expect((await save(writer, workspaceId, { ...page, revision }, { title })).status).toBe(200);

    await write(owner, 1, "One");
    await write(owner, 2, "Two");
    await write(ana, 3, "Ana");
    await write(owner, 4, "Three");
    await write(owner, 5, "Four");
    const kept = [
      [6, "Four"],
      [4, "Ana"],
      [3, "Two"],
      [1, "Pay"],
    ];
    await expect(history(kim, workspaceId, page)).resolves.toEqual(kept);

    await later(11 * 60_000, () => write(owner, 6, "Later"));
    await expect(history(kim, workspaceId, page)).resolves.toEqual([[7, "Later"], ...kept]);
    await expect(outcome(save(owner, workspaceId, { ...page, revision: 3 }, {}))).resolves.toEqual(
      problem(409, "changed_elsewhere"),
    );
  });
});

/** The list as an outline, with one more dash for each level. */
async function outline(reader: Person, workspaceId: string) {
  const pages = await list(reader, workspaceId);
  const below = (parentId: string | null, dashes: string): Array<string> =>
    pages
      .filter((page) => page.parentId === parentId)
      .flatMap(({ id, title }) => [dashes + title, ...below(id, dashes + "-")]);
  return below(null, "");
}

const move = (
  mover: Person,
  workspaceId: string,
  pageId: string,
  parentId: string | null,
  afterId: string | null = null,
) => outcome(mover.call(endpoints.movePage, { workspaceId, pageId }, { parentId, afterId }));

/** Home, then these pages at the top level in this order. */
async function pagesIn(workspaceId: string, ...titles: Array<string>) {
  const pages = [];
  for (const title of titles) {
    pages.push(await addPage(ana, workspaceId, { title }));
  }
  return pages.map(({ id }) => id);
}

describe.concurrent("moving a page", () => {
  it("orders pages and puts them below each other", async () => {
    const workspaceId = await team();
    const [a = "", b = "", c = ""] = await pagesIn(workspaceId, "B", "A", "C");
    await expect(outline(kim, workspaceId)).resolves.toEqual(["Home", "B", "A", "C"]);
    await move(kim, workspaceId, c, null);
    await expect(outline(ana, workspaceId)).resolves.toEqual(["Home", "C", "B", "A"]);
    await move(kim, workspaceId, c, null, a);
    const once = await outline(ana, workspaceId);
    expect(once).toEqual(["Home", "B", "C", "A"]);
    expect((await move(kim, workspaceId, c, null, a))[0]).toBe(200);
    await expect(outline(ana, workspaceId)).resolves.toEqual(once);

    await move(kim, workspaceId, a, c);
    await move(kim, workspaceId, b, c, a);
    await expect(outline(ana, workspaceId)).resolves.toEqual(["Home", "C", "-B", "-A"]);
    await move(kim, workspaceId, c, workspaceId);
    await expect(outline(ana, workspaceId)).resolves.toEqual(["Home", "-C", "--B", "--A"]);
    await addPage(ana, workspaceId, { title: "Last", parentId: c });
    await expect(outline(ana, workspaceId)).resolves.toContain("--Last");
  });

  it("finds room between two pages however often", async () => {
    const workspaceId = await found(ana);
    const [first = "", one = "", two = ""] = await pagesIn(workspaceId, "First", "One", "Two");
    for (let turn = 0; turn < 40; turn += 1) {
      await move(ana, workspaceId, turn % 2 ? one : two, null, first);
    }
    await expect(outline(ana, workspaceId)).resolves.toEqual(["Home", "First", "One", "Two"]);
  });

  it("never puts a page below itself, not even through a page the mover cannot see", async () => {
    const workspaceId = await team();
    const [top = ""] = await pagesIn(workspaceId, "Top");
    const hidden = await addPage(ana, workspaceId, { parentId: top, access: only() });
    const deep = await addPage(ana, workspaceId, { title: "Deep", parentId: hidden.id });
    const loop = problem(409, "page_loop");
    await expect(move(ana, workspaceId, top, top)).resolves.toEqual(loop);
    await expect(move(ana, workspaceId, top, hidden.id)).resolves.toEqual(loop);
    await expect(move(kim, workspaceId, top, deep.id)).resolves.toEqual(loop);

    const [one = "", two = ""] = await pagesIn(workspaceId, "One", "Two");
    const answers = await Promise.all([
      move(ana, workspaceId, one, two),
      move(kim, workspaceId, two, one),
    ]);
    expect(answers.filter(([status]) => status === 200)).toHaveLength(1);
    expect(answers).toContainEqual(loop);
  });

  it("keeps a page below one its mover cannot open, and keeps its readers", async () => {
    const workspaceId = await team();
    const hidden = await addPage(ana, workspaceId, { access: only() });
    const open = await addPage(ana, workspaceId, { title: "Open", parentId: hidden.id });
    const other = await addPage(ana, workspaceId, { title: "Other", access: only(kim) });
    await move(kim, workspaceId, open.id, null, other.id);
    await expect(outline(kim, workspaceId)).resolves.toEqual(["Home", "Other", "Open"]);
    await expect(read(ana, workspaceId, open)).resolves.toMatchObject({ parentId: hidden.id });
    await move(kim, workspaceId, other.id, open.id);
    await expect(read(kim, workspaceId, other)).resolves.toMatchObject({
      parentId: open.id,
      access: other.access,
    });
  });

  it("is refused for Home, and beside or below what is not there", async () => {
    const workspaceId = await team();
    const [one = "", two = ""] = await pagesIn(workspaceId, "One", "Two");
    const hidden = await addPage(ana, workspaceId, { access: only() });
    await expect(move(owner, workspaceId, workspaceId, one)).resolves.toEqual(forbidden);
    await expect(move(kim, workspaceId, one, hidden.id)).resolves.toEqual(missing);
    await expect(move(kim, workspaceId, hidden.id, one)).resolves.toEqual(missing);
    const gone = problem(409, "changed_elsewhere");
    await expect(move(kim, workspaceId, one, null, hidden.id)).resolves.toEqual(gone);
    await expect(move(kim, workspaceId, one, two, two)).resolves.toEqual(gone);
    await expect(outline(kim, workspaceId)).resolves.toEqual(["Home", "One", "Two"]);
  });
});

describe.concurrent("a restricted page", () => {
  it("leaves no trace for people who are not its readers", async () => {
    const workspaceId = await team();
    const before = await everythingFor(admin, workspaceId);
    const parent = await addPage(ana, workspaceId, { access: only(kim) });
    await expect(everythingFor(admin, workspaceId)).resolves.toBe(before);
    await trash(ana, workspaceId, parent);
    await expect(everythingFor(admin, workspaceId)).resolves.toBe(before);
    await restore(ana, workspaceId, parent);

    const child = await addPage(ana, workspaceId, { title: "Open", parentId: parent.id });
    await expect(read(admin, workspaceId, child)).resolves.toMatchObject({ parentId: null });
    expect((await list(admin, workspaceId)).find(({ id }) => id === child.id)).toEqual({
      id: child.id,
      parentId: null,
      title: "Open",
      restricted: false,
    });
    await expect(everythingFor(admin, workspaceId)).resolves.not.toContain(parent.id);

    for (const reader of [ana, kim, owner]) {
      await expect(read(reader, workspaceId, child)).resolves.toMatchObject({
        parentId: parent.id,
      });
      expect((await list(reader, workspaceId)).find(({ id }) => id === parent.id)).toMatchObject({
        restricted: true,
      });
      await expect(search(reader, workspaceId, "pay")).resolves.toHaveLength(1);
    }
  });

  it("cannot be used as a parent by someone who cannot open it", async () => {
    const workspaceId = await team();
    const [hidden, trashed, expired] = [
      await addPage(ana, workspaceId, { access: only() }),
      await addPage(ana, workspaceId),
      await addPage(ana, workspaceId),
    ];
    const elsewhere = await addPage(admin, await found(admin));
    await trash(ana, workspaceId, trashed);
    await trashedDaysAgo(expired.id, 30.01);
    const parents = [hidden.id, trashed.id, expired.id, elsewhere.id, randomUUID()];
    for (const parentId of parents) {
      const create = admin.call(
        endpoints.createPage,
        { workspaceId },
        { title: "Child", body: "", parentId, access: everyone },
      );
      await expect(outcome(create)).resolves.toEqual(missing);
    }
  });
});

describe("a page someone cannot open", () => {
  let workspaceId: string;
  let elsewhere: Page;
  let trashed: Page;

  beforeAll(async () => {
    workspaceId = await team();
    await pickModel(owner, workspaceId, "writer");
    elsewhere = await addPage(owner, await found(owner));
    trashed = await addPage(ana, workspaceId);
    await trash(ana, workspaceId, trashed);
  });

  it.each(pageEndpoints)("answers %s like a missing one", async (name, endpoint) => {
    const hidden = await addPage(ana, workspaceId, { access: only() });
    const before = await stored(workspaceId);

    const input = inputFor(name);
    const ask = (actor: Person, pageId: string) =>
      outcome(actor.call(endpoint, { workspaceId, pageId, revision: "1" }, input));
    const attempts = [
      [admin, hidden.id] as const,
      ...[randomUUID(), elsewhere.id, "not-an-id"].map((id) => [owner, id] as const),
      // Readers can restore a page from Trash, and moving it there again changes nothing.
      ...(["trashPage", "restorePage"].includes(name) ? [] : [[ana, trashed.id] as const]),
    ];
    for (const [actor, pageId] of attempts) {
      await expect(ask(actor, pageId)).resolves.toEqual(missing);
    }
    await expect(stored(workspaceId)).resolves.toEqual(before);
    expect((await ask(ana, hidden.id))[0]).toBe(200);
  });
});

describe.concurrent("page access", () => {
  it("is managed by the creator, and by an owner or admin who can read the page", async () => {
    const workspaceId = await team();
    const page = await addPage(ana, workspaceId);
    const manages = async (actor: Person) => (await read(actor, workspaceId, page)).canManageAccess;
    await expect(Promise.all([owner, admin, ana, kim].map(manages))).resolves.toEqual([
      true,
      true,
      true,
      false,
    ]);
    await expect(outcome(setAccess(kim, workspaceId, page, only()))).resolves.toEqual(forbidden);
    expect((await setAccess(admin, workspaceId, page, only(kim))).status).toBe(200);
    await expect(outcome(setAccess(kim, workspaceId, page, everyone))).resolves.toEqual(forbidden);
    // Ana created the page but the admin left her out.
    await expect(outcome(setAccess(ana, workspaceId, page, everyone))).resolves.toEqual(missing);
    expect((await setAccess(owner, workspaceId, page, everyone)).status).toBe(200);
    expect((await stored(workspaceId)).readers).toEqual([]);
  });

  it("always keeps the person who sets it, and replaces everyone else", async () => {
    const workspaceId = await team();
    const page = await addPage(ana, workspaceId, { access: only(kim) });
    const answer = await ana.ask(
      endpoints.setPageAccess,
      { workspaceId, pageId: page.id },
      { access: only(admin), base: only(ana, kim) },
    );
    expect(answer.access).toEqual({
      kind: "selected",
      readers: [
        { userId: admin.id, name: "Admin" },
        { userId: ana.id, name: "Ana" },
      ],
      roles: [],
    });
    await expect(
      outcome(kim.call(endpoints.page, { workspaceId, pageId: page.id }, null)),
    ).resolves.toEqual(missing);
  });

  it("is not overwritten by a choice that started from an older one", async () => {
    const workspaceId = await team();
    const page = await addPage(ana, workspaceId, { access: only(admin, kim) });
    const before = only(ana, admin, kim);
    const removal = () => setAccess(ana, workspaceId, page, only(admin), before);
    const once = await outcome(removal());
    expect(once[0]).toBe(200);
    const settled = await stored(workspaceId);
    for (const access of [only(kim), only(ana, kim), only(), everyone]) {
      await expect(outcome(setAccess(admin, workspaceId, page, access, before))).resolves.toEqual(
        problem(409, "changed_elsewhere"),
      );
      await expect(outcome(setAccess(admin, workspaceId, page, access, everyone))).resolves.toEqual(
        problem(409, "changed_elsewhere"),
      );
    }
    // What already applies can be asked for again, by whoever started from the older access.
    await expect(outcome(removal())).resolves.toEqual(once);
    expect((await setAccess(admin, workspaceId, page, only(ana), before)).status).toBe(200);
    await expect(stored(workspaceId)).resolves.toEqual(settled);

    const now = only(ana, admin);
    expect((await setAccess(admin, workspaceId, page, everyone, now)).status).toBe(200);
    await expect(outcome(setAccess(ana, workspaceId, page, only(), now))).resolves.toEqual(
      problem(409, "changed_elsewhere"),
    );
  });

  it("gives a page back without making a second one", async () => {
    const workspaceId = await team();
    const page = await addPage(ana, workspaceId);
    await setAccess(ana, workspaceId, page, only());
    await expect(search(kim, workspaceId, "salaries")).resolves.toEqual([]);
    await setAccess(ana, workspaceId, page, everyone);
    expect((await search(kim, workspaceId, "salaries")).map(({ id }) => id)).toEqual([page.id]);
    expect((await list(kim, workspaceId)).filter(({ id }) => id === page.id)).toHaveLength(1);
  });

  it("names current members only", async () => {
    const workspaceId = await team();
    const outsider = await person("Outsider");
    const page = await addPage(ana, workspaceId);
    await owner.ask(endpoints.removeMember, { workspaceId, userId: kim.id }, null);
    const before = await stored(workspaceId);
    for (const reader of [outsider, kim]) {
      await expect(outcome(setAccess(ana, workspaceId, page, only(reader)))).resolves.toEqual(
        problem(400, "invalid"),
      );
      const create = ana.call(
        endpoints.createPage,
        { workspaceId },
        { title: "New", body: "", parentId: null, access: only(reader) },
      );
      await expect(outcome(create)).resolves.toEqual(problem(400, "invalid"));
    }
    await expect(stored(workspaceId)).resolves.toEqual(before);
  });

  it("ends with a membership and does not return with a new one", async () => {
    const workspaceId = await team();
    const roleId = randomUUID();
    const role = { name: "Finance", unrestricted: false, memberIds: [kim.id] };
    await owner.ask(endpoints.saveReadRole, { workspaceId, roleId }, role);
    const access = { kind: "selected" as const, readerIds: [kim.id], roleIds: [roleId] };
    const page = await addPage(ana, workspaceId, { access });
    await expect(read(kim, workspaceId, page)).resolves.toMatchObject({ title: "Pay" });
    for (const reader of [kim, ana]) {
      await owner.ask(endpoints.removeMember, { workspaceId, userId: reader.id }, null);
      await join(owner, workspaceId, reader);
      await expect(
        outcome(reader.call(endpoints.page, { workspaceId, pageId: page.id }, null)),
      ).resolves.toEqual(missing);
    }
    // Nobody but the owner is left, so the page is not lost.
    await expect(read(owner, workspaceId, page)).resolves.toMatchObject({
      access: { kind: "selected", readers: [], roles: [{ id: roleId, name: "Finance" }] },
    });
  });

  it("follows ownership", async () => {
    const workspaceId = await team();
    const page = await addPage(ana, workspaceId, { access: only() });
    await owner.ask(endpoints.transferOwnership, { workspaceId }, { userId: kim.id });
    await expect(read(kim, workspaceId, page)).resolves.toMatchObject({ canManageAccess: true });
    await expect(
      outcome(owner.call(endpoints.page, { workspaceId, pageId: page.id }, null)),
    ).resolves.toEqual(missing);
  });
});

describe.concurrent("Trash", () => {
  it("takes a page away everywhere and gives the same one back", async () => {
    const workspaceId = await team();
    const page = await addPage(ana, workspaceId, { access: only(kim) });
    const child = await addPage(ana, workspaceId, { title: "Child", body: "", parentId: page.id });
    expect((await trash(kim, workspaceId, page)).status).toBe(200);
    expect((await trash(kim, workspaceId, page)).status).toBe(200);

    await expect(list(ana, workspaceId)).resolves.toMatchObject([
      { title: "Home" },
      { title: "Child", parentId: null },
    ]);
    await expect(read(ana, workspaceId, child)).resolves.toMatchObject({ parentId: null });
    await expect(search(ana, workspaceId, "salaries")).resolves.toEqual([]);
    await expect(ana.ask(endpoints.trash, { workspaceId }, null)).resolves.toEqual([
      { id: page.id, title: "Pay", daysLeft: 30 },
    ]);
    await expect(admin.ask(endpoints.trash, { workspaceId }, null)).resolves.toEqual([]);

    const once = await outcome(restore(ana, workspaceId, page));
    expect(once).toEqual([200, JSON.stringify(page)]);
    await expect(outcome(restore(ana, workspaceId, page))).resolves.toEqual(once);
    await expect(read(ana, workspaceId, child)).resolves.toMatchObject({ parentId: page.id });
    await expect(ana.ask(endpoints.trash, { workspaceId }, null)).resolves.toEqual([]);
  });

  it("ends after 30 days", async () => {
    const workspaceId = await team();
    const page = await addPage(ana, workspaceId);
    await trash(ana, workspaceId, page);
    await trashedDaysAgo(page.id, 29.5);
    await expect(ana.ask(endpoints.trash, { workspaceId }, null)).resolves.toMatchObject([
      { daysLeft: 1 },
    ]);
    await trashedDaysAgo(page.id, 30.01);
    await expect(owner.ask(endpoints.trash, { workspaceId }, null)).resolves.toEqual([]);
    await expect(outcome(restore(owner, workspaceId, page))).resolves.toEqual(missing);
  });
});

describe.concurrent("history", () => {
  it("records access and Trash by ID, once for each change", async () => {
    const workspaceId = await team();
    const page = await addPage(ana, workspaceId, { title: "Confidential" });
    const settled = (await stored(workspaceId)).events.length;
    for (const _ of [1, 2]) {
      await setAccess(ana, workspaceId, page, only(kim));
      await trash(kim, workspaceId, page);
      await trash(kim, workspaceId, page);
      await restore(ana, workspaceId, page);
      await restore(ana, workspaceId, page);
    }
    await setAccess(ana, workspaceId, page, everyone);
    const events = (await stored(workspaceId)).events.slice(settled);
    const pageId = page.id;
    const trashed = { kind: "page.trashed", actorId: kim.id, detail: { pageId } };
    const restored = { kind: "page.restored", actorId: ana.id, detail: { pageId } };
    const changed = { kind: "page.access_changed", actorId: ana.id };
    expect(events).toMatchObject([
      { ...changed, detail: { pageId, readerIds: [ana.id, kim.id], roleIds: [] } },
      trashed,
      restored,
      trashed,
      restored,
      { ...changed, detail: { pageId, readerIds: null, roleIds: null } },
    ]);
    expect(JSON.stringify(events)).not.toContain("Confidential");
  });
});

describe.concurrent("search", () => {
  it("finds codes as written and word forms, best match first", async () => {
    const workspaceId = await found(owner);
    const add = (title: string, body: string) => addPage(owner, workspaceId, { title, body });
    await add("Retries", "Tracked as [BIL-42](https://example.test/BIL-42).");
    await add("Other ticket", "BIL-421 and BIL-4 are not it. Neither is 42.");
    await add("Plan", "We **launched** late. The launch moved. Launching is hard.");
    await add("Launches", "Nothing else.");
    const find = async (query: string) => titles(await search(owner, workspaceId, query));
    await expect(find("BIL-42")).resolves.toEqual(["Retries"]);
    await expect(find("bil-42")).resolves.toEqual(["Retries"]);
    // The words that a page has count, also without the others. Quotes ask for all of them.
    await expect(find("launching late")).resolves.toEqual(["Plan", "Launches"]);
    await expect(find('"launch moved"')).resolves.toEqual(["Plan"]);
    await expect(find("launching -moved")).resolves.toEqual(["Launches"]);
    await expect(find("moved or BIL-42")).resolves.toEqual(["Retries", "Plan"]);
    await expect(find("nowhere")).resolves.toEqual([]);
    for (const query of ["'", '"', "\\", ":*", "a & | !", "<b>", "%", "()"]) {
      await expect(search(owner, workspaceId, query)).resolves.toBeInstanceOf(Array);
    }
  });

  it("marks hits in plain text and names the revision it read", async () => {
    const workspaceId = await found(owner);
    const page = await addPage(owner, workspaceId, {
      body: "# Terms\n\nPay <b>invoices</b> on [time](https://example.test), **an** `invoice` a day. <page:0192f0a0-0000-7000-8000-000000000000>",
    });
    const [match] = await search(owner, workspaceId, "invoices");
    expect(match).toMatchObject({ id: page.id, title: "Pay", revision: 1 });
    expect(match?.snippet.filter(({ hit }) => hit).map(({ text }) => text)).toEqual([
      "invoices",
      "invoice",
    ]);
    const text = match?.snippet.map((segment) => segment.text).join("");
    expect(text).toContain("time, an invoice a day.");
    expect(text).not.toContain("\u0001");
    expect(text).not.toContain("page:");
  });

  it("reads only what a page says now", async () => {
    const workspaceId = await found(owner);
    const page = await addPage(owner, workspaceId, { body: "Draft walrus" });
    await save(owner, workspaceId, page, { body: "Final penguin" });
    await expect(search(owner, workspaceId, "walrus")).resolves.toEqual([]);
    await expect(search(owner, workspaceId, "penguin")).resolves.toMatchObject([
      { id: page.id, revision: 2 },
    ]);
  });

  it("returns at most 20 pages", async () => {
    const workspaceId = await found(owner);
    await Promise.all(Array.from({ length: 21 }, () => addPage(owner, workspaceId)));
    await expect(search(owner, workspaceId, "salaries")).resolves.toHaveLength(20);
  });
});

// Never concurrent, because it measures time.
describe("a search through long pages", () => {
  it("shows the hit from deep inside a long page, without delay", async () => {
    const workspaceId = await found(owner);
    const filler = "common words ";
    const body = filler.repeat(7000) + "the walrus sleeps " + filler.repeat(400);
    for (let count = 0; count < 20; count += 1) {
      await addPage(owner, workspaceId, { body });
    }
    const [match] = await search(owner, workspaceId, "walruses");
    expect(match?.snippet).toContainEqual({ text: "walrus", hit: true });
    // Again when it was slow, because the files of tests beside this one take the processor too.
    await vi.waitFor(async () => {
      const start = performance.now();
      await search(owner, workspaceId, "common words common words");
      expect(performance.now() - start).toBeLessThan(4000);
    }, 45_000);
  });
});
