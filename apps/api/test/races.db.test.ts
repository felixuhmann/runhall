import { randomUUID } from "node:crypto";
import { inScope } from "@company/db";
import type { Transaction } from "@company/db";
import { endpoints } from "@company/shared";
import { beforeAll, expect, it } from "vite-plus/test";
import {
  addPage,
  db,
  found,
  invite,
  join,
  newEmail,
  outcome,
  person,
  problem,
  stored,
  storedAccess,
} from "./harness.ts";
import type { Person } from "./harness.ts";

const ROUNDS = Array.from({ length: 12 }, (_, round) => round);

let owner: Person;
let admin: Person;
let target: Person;

beforeAll(async () => {
  [owner, admin, target] = await Promise.all([person("Owner"), person("Admin"), person("Target")]);
});

const statuses = async (...requests: Array<Promise<Response>>) =>
  (await Promise.all(requests)).map(({ status }) => status);

it("gives the last seat to one of two invitations", async () => {
  const workspaceId = await found(owner);
  await join(owner, workspaceId, admin, "admin");
  for (let used = 2; used < 19; used += 1) {
    await invite(owner, workspaceId, newEmail());
  }
  const attempt = (actor: Person) =>
    actor.call(endpoints.invite, { workspaceId }, { email: newEmail(), role: "member" });
  for (const _ of ROUNDS) {
    const results = await statuses(attempt(owner), attempt(admin), attempt(owner));
    expect(results.toSorted((a, b) => a - b)).toEqual([200, 409, 409]);
    const { seats, invitations } = await owner.ask(endpoints.people, { workspaceId }, null);
    expect(seats.used).toBe(20);
    const params = { workspaceId, invitationId: invitations.at(-1)!.id };
    await owner.ask(endpoints.revokeInvitation, params, null);
  }
});

it("keeps exactly one owner when a transfer meets the removal of its target", async () => {
  for (const round of ROUNDS) {
    const workspaceId = await found(owner);
    await join(owner, workspaceId, admin, "admin");
    await join(owner, workspaceId, target);
    const transfer = () =>
      owner.call(endpoints.transferOwnership, { workspaceId }, { userId: target.id });
    const removal = () =>
      admin.call(endpoints.removeMember, { workspaceId, userId: target.id }, null);
    const results =
      round % 2 === 0
        ? await statuses(transfer(), removal())
        : (await statuses(removal(), transfer())).toReversed();
    expect([
      [200, 409],
      [404, 200],
    ]).toContainEqual(results);
    const { members } = await admin.ask(endpoints.people, { workspaceId }, null);
    const owners = members.filter(({ role }) => role === "owner").map(({ userId }) => userId);
    expect(owners).toEqual([results[0] === 200 ? target.id : owner.id]);
  }
});

it("never lets a demoted admin's change land after the demotion", async () => {
  for (const _ of ROUNDS) {
    const workspaceId = await found(owner);
    await join(owner, workspaceId, admin, "admin");
    const [demotion, change] = await statuses(
      owner.call(endpoints.changeRole, { workspaceId, userId: admin.id }, { role: "member" }),
      admin.call(endpoints.invite, { workspaceId }, { email: newEmail(), role: "admin" }),
    );
    expect(demotion).toBe(200);
    const { events } = await stored(workspaceId);
    const kinds = events.map(({ kind }) => kind).slice(3);
    expect([
      [200, "invitation.sent", "member.role_changed", "invitation.revoked"],
      [403, "member.role_changed"],
    ]).toContainEqual([change, ...kinds]);
  }
});

/** Waits until a request needs a row that this transaction has locked. */
const untilBlocked = (tx: Transaction) =>
  expect
    .poll(
      () =>
        tx.$queryRaw`SELECT count(*)::int AS n FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))`,
      { timeout: 3000 },
    )
    .not.toEqual([{ n: 0 }]);

it("rechecks a waiting admin's role once it gets the lock", async () => {
  const workspaceId = await found(owner);
  await join(owner, workspaceId, admin, "admin");
  const { waiting } = await inScope(db, { userId: owner.id, workspaceId }, async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "workspace" WHERE "id" = ${workspaceId}::uuid FOR UPDATE`;
    const request = admin.call(
      endpoints.invite,
      { workspaceId },
      { email: newEmail(), role: "admin" },
    );
    await untilBlocked(tx);
    await tx.membership.update({
      where: { workspaceId_userId: { workspaceId, userId: admin.id } },
      data: { role: "member" },
    });
    return { waiting: request };
  });
  expect((await waiting).status).toBe(403);
  expect((await stored(workspaceId)).invitations).toEqual([]);
});

it("creates one workspace from simultaneous identical requests", async () => {
  for (const _ of ROUNDS) {
    const workspaceId = randomUUID();
    const create = () =>
      owner.ask(
        endpoints.createWorkspace,
        { workspaceId },
        { name: "Forma", kind: "team", timeZone: "UTC" },
      );
    const [first, second, third] = await Promise.all([create(), create(), create()]);
    expect(second).toEqual(first);
    expect(third).toEqual(first);
    const { members, events } = await stored(workspaceId);
    expect([members.length, events.length]).toEqual([1, 1]);
  }
});

it("lets exactly one of several simultaneous saves win", async () => {
  const workspaceId = await found(owner);
  await join(owner, workspaceId, admin);
  let page = await addPage(owner, workspaceId);
  const params = { workspaceId, pageId: page.id };
  for (const round of ROUNDS) {
    const save = (actor: Person, body: string) =>
      actor.call(endpoints.savePage, params, { title: "Pay", body, baseRevision: page.revision });
    const [mine, theirs] = ["Owner " + round, "Admin " + round];
    const results = await statuses(save(owner, mine), save(admin, theirs), save(owner, mine));
    // The owner's request is sent twice, and a repeated save succeeds.
    expect([
      [200, 409, 200],
      [409, 200, 409],
    ]).toContainEqual(results);
    page = await owner.ask(endpoints.page, params, null);
    expect([page.revision, page.body]).toEqual([round + 2, results[0] === 200 ? mine : theirs]);
  }
});

const newPage = (readerIds?: Array<string>) => ({
  key: randomUUID(),
  title: "New",
  body: "",
  parentId: null,
  access: readerIds ? { kind: "selected" as const, readerIds } : { kind: "everyone" as const },
});

it.each(["save", "create", "create for selected people"])(
  "refuses to %s a page for someone removed while the request waited",
  async (what) => {
    const workspaceId = await found(owner);
    await join(owner, workspaceId, target);
    const page = await addPage(owner, workspaceId);
    const before = await stored(workspaceId);
    const attempt = () => {
      if (what === "save") {
        const params = { workspaceId, pageId: page.id };
        const text = { title: "Pay", body: "Too late", baseRevision: 1 };
        return target.call(endpoints.savePage, params, text);
      }
      const input = newPage(what === "create" ? undefined : [owner.id]);
      return target.call(endpoints.createPage, { workspaceId }, input);
    };
    const { waiting } = await inScope(db, { userId: owner.id, workspaceId }, async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "workspace" WHERE "id" = ${workspaceId}::uuid FOR UPDATE`;
      const request = outcome(attempt());
      await untilBlocked(tx);
      await tx.membership.deleteMany({ where: { workspaceId, userId: target.id } });
      return { waiting: request };
    });
    await expect(waiting).resolves.toEqual(problem(404, "not_found"));
    const { pages, revisions } = await stored(workspaceId);
    expect({ pages, revisions }).toEqual({ pages: before.pages, revisions: before.revisions });
  },
);

it("lets people write at the same time as others in the workspace", async () => {
  const workspaceId = await found(owner);
  const page = await addPage(owner, workspaceId);
  // What another save holds while it runs.
  await inScope(db, { userId: owner.id, workspaceId }, async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "workspace" WHERE "id" = ${workspaceId}::uuid FOR SHARE`;
    await expect(
      statuses(
        owner.call(
          endpoints.savePage,
          { workspaceId, pageId: page.id },
          { title: "Pay", body: "Meanwhile", baseRevision: 1 },
        ),
        owner.call(endpoints.createPage, { workspaceId }, newPage()),
        owner.call(endpoints.createPage, { workspaceId }, newPage([])),
      ),
    ).resolves.toEqual([200, 200, 200]);
  });
});

it("finishes writing, removals and access changes that arrive together", async () => {
  for (const _ of ROUNDS) {
    const workspaceId = await found(owner);
    await join(owner, workspaceId, target);
    const page = await addPage(owner, workspaceId);
    const params = { workspaceId, pageId: page.id };
    const results = await statuses(
      target.call(endpoints.savePage, params, { title: "Pay", body: "1", baseRevision: 1 }),
      owner.call(endpoints.createPage, { workspaceId }, newPage([target.id])),
      target.call(endpoints.createPage, { workspaceId }, newPage([owner.id])),
      owner.call(endpoints.setPageAccess, params, {
        access: { kind: "selected", readerIds: [target.id] },
        base: { kind: "everyone" },
      }),
      owner.call(endpoints.removeMember, { workspaceId, userId: target.id }, null),
    );
    expect(results).not.toContain(500);
    expect(results.at(-1)).toBe(200);
    const { readers, revisions, events } = await stored(workspaceId);
    expect(readers.map(({ userId }) => userId)).not.toContain(target.id);
    const removed = events.find(({ kind }) => kind === "member.removed");
    const late = revisions.filter(
      ({ authorId, createdAt }) => authorId === target.id && createdAt > removed!.createdAt,
    );
    expect(late).toEqual([]);
  }
});

it("creates one page from simultaneous identical requests", async () => {
  const workspaceId = await found(owner);
  await join(owner, workspaceId, admin);
  for (const round of ROUNDS) {
    const page = {
      key: randomUUID(),
      access:
        round % 2 === 0
          ? { kind: "everyone" as const }
          : { kind: "selected" as const, readerIds: [admin.id] },
    };
    const create = () => addPage(owner, workspaceId, page);
    const [first, second, third] = await Promise.all([create(), create(), create()]);
    expect([second, third]).toEqual([first, first]);
  }
});

it("never leaves a removed person among the readers", async () => {
  for (const _ of ROUNDS) {
    const workspaceId = await found(owner);
    await join(owner, workspaceId, target);
    const page = await addPage(owner, workspaceId);
    const [chosen, removal] = await statuses(
      owner.call(
        endpoints.setPageAccess,
        { workspaceId, pageId: page.id },
        { access: { kind: "selected", readerIds: [target.id] }, base: { kind: "everyone" } },
      ),
      owner.call(endpoints.removeMember, { workspaceId, userId: target.id }, null),
    );
    expect(removal).toBe(200);
    expect([200, 400]).toContain(chosen);
    const { readers } = await stored(workspaceId);
    expect(readers.map(({ userId }) => userId)).toEqual(chosen === 200 ? [owner.id] : []);
  }
});

it("finishes every simultaneous change to one page", async () => {
  const workspaceId = await found(owner);
  await join(owner, workspaceId, admin, "admin");
  const page = await addPage(owner, workspaceId);
  const params = { workspaceId, pageId: page.id };
  for (const round of ROUNDS) {
    const readerIds = round % 2 === 0 ? [admin.id] : [];
    const results = await statuses(
      owner.call(endpoints.trashPage, params, null),
      owner.call(endpoints.setPageAccess, params, {
        access: { kind: "selected", readerIds },
        base: await storedAccess(workspaceId, page.id),
      }),
      owner.call(endpoints.savePage, params, { title: "Pay", body: "" + round, baseRevision: 1 }),
      owner.call(endpoints.restorePage, params, null),
    );
    expect(results).not.toContain(500);
    await owner.ask(endpoints.restorePage, params, null);
  }
});
