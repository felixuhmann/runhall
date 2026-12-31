import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { accessOf, addPage, found, join, outcome, person, problem, stored } from "./harness.ts";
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

const save = (
  actor: Person,
  workspaceId: string,
  name: string,
  members: Array<Person>,
  roleId: string = randomUUID(),
) =>
  actor.call(
    endpoints.saveReadRole,
    { workspaceId, roleId },
    { name, unrestricted: false, memberIds: members.map(({ id }) => id) },
  );

async function addRole(workspaceId: string, name: string, members: Array<Person>) {
  const roleId = randomUUID();
  expect((await save(owner, workspaceId, name, members, roleId)).status).toBe(200);
  return roleId;
}

const forRoles = (...roleIds: Array<string>) => ({
  kind: "selected" as const,
  readerIds: [],
  roleIds,
});

const canRead = async (reader: Person, workspaceId: string, pageId: string) => {
  const { status } = await reader.call(endpoints.page, { workspaceId, pageId }, null);
  const listed = (await reader.ask(endpoints.pages, { workspaceId }, null)).some(
    ({ id }) => id === pageId,
  );
  const { pages: matches } = await reader.ask(
    api.search.find,
    { workspaceId },
    { query: "salaries" },
  );
  expect([listed, matches.length === 1]).toEqual([status === 200, status === 200]);
  return status === 200;
};

describe.concurrent("a role", () => {
  it("opens a page to the people in it, for as long as they are", async () => {
    const workspaceId = await team();
    const finance = await addRole(workspaceId, "Finance", [kim]);
    const page = await addPage(ana, workspaceId, { access: forRoles(finance) });
    expect(page.access).toEqual({
      kind: "selected",
      readers: [{ userId: ana.id, name: "Ana" }],
      roles: [{ id: finance, name: "Finance" }],
    });
    await expect(canRead(kim, workspaceId, page.id)).resolves.toBe(true);
    await expect(canRead(owner, workspaceId, page.id)).resolves.toBe(true);
    await expect(canRead(admin, workspaceId, page.id)).resolves.toBe(false);

    await save(owner, workspaceId, "Money", [admin], finance);
    await expect(canRead(kim, workspaceId, page.id)).resolves.toBe(false);
    await expect(canRead(admin, workspaceId, page.id)).resolves.toBe(true);

    await owner.ask(endpoints.deleteReadRole, { workspaceId, roleId: finance }, null);
    await expect(canRead(admin, workspaceId, page.id)).resolves.toBe(false);
    await expect(canRead(ana, workspaceId, page.id)).resolves.toBe(true);
    await expect(accessOf(owner, workspaceId, page.id)).resolves.toEqual({
      kind: "selected",
      readerIds: [ana.id],
      roleIds: [],
    });
  });

  it("is seen by everyone and changed by the owner only", async () => {
    const workspaceId = await team();
    const finance = await addRole(workspaceId, "Finance", [kim]);
    const { readRoles } = await ana.ask(endpoints.people, { workspaceId }, null);
    expect(readRoles).toEqual([
      { id: finance, name: "Finance", unrestricted: false, memberIds: [kim.id] },
    ]);
    const before = await stored(workspaceId);
    for (const actor of [admin, ana, kim]) {
      for (const attempt of [
        save(actor, workspaceId, "Mine", [actor]),
        save(actor, workspaceId, "Finance", [actor], finance),
        actor.call(endpoints.deleteReadRole, { workspaceId, roleId: finance }, null),
      ]) {
        await expect(outcome(attempt)).resolves.toEqual(problem(403, "forbidden"));
      }
    }
    await expect(stored(workspaceId)).resolves.toEqual(before);
  });

  it("has a name of its own and people from its workspace", async () => {
    const workspaceId = await team();
    const finance = await addRole(workspaceId, "Finance", []);
    const outsider = await person("Outsider");
    await expect(outcome(save(owner, workspaceId, " finance ", []))).resolves.toEqual(
      problem(409, "role_exists"),
    );
    await expect(outcome(save(owner, workspaceId, "Design", [outsider]))).resolves.toEqual(
      problem(400, "invalid"),
    );
    expect((await save(owner, workspaceId, "FINANCE", [ana], finance)).status).toBe(200);
  });

  it("opens pages of its own workspace only", async () => {
    const [workspaceId, elsewhere] = [await team(), await found(owner)];
    const other = await addRole(elsewhere, "Finance", []);
    const page = await addPage(owner, workspaceId);
    for (const roleId of [other, randomUUID()]) {
      const change = owner.call(
        endpoints.setPageAccess,
        { workspaceId, pageId: page.id },
        { access: forRoles(roleId), base: { kind: "everyone" } },
      );
      await expect(outcome(change)).resolves.toEqual(problem(400, "invalid"));
    }
  });

  it("counts when two people choose readers at once", async () => {
    const workspaceId = await team();
    const [finance, design] = [
      await addRole(workspaceId, "Finance", []),
      await addRole(workspaceId, "Design", []),
    ];
    const page = await addPage(owner, workspaceId, { access: forRoles(finance) });
    const base = await accessOf(owner, workspaceId, page.id);
    const choose = (roleId: string) =>
      owner.call(
        endpoints.setPageAccess,
        { workspaceId, pageId: page.id },
        { access: forRoles(roleId), base },
      );
    expect((await choose(design)).status).toBe(200);
    await expect(outcome(choose(finance))).resolves.toEqual(problem(409, "changed_elsewhere"));
  });
});
