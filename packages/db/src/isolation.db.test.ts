import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { connect, inScope } from "./index.ts";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is required. Run pnpm run stack first.");
}
const db = connect(url);

async function person() {
  const id = randomUUID();
  await db.user.create({
    data: { id, name: "Person", email: id + "@example.test", emailVerified: true },
  });
  return id;
}

async function workspace(ownerId: string, kind: "team" | "private" = "team") {
  const id = randomUUID();
  await inScope(db, { userId: ownerId, workspaceId: id }, async (tx) => {
    await tx.workspace.create({ data: { id, kind, name: "Same name", timeZone: "UTC", ownerId } });
    await tx.membership.create({ data: { workspaceId: id, userId: ownerId, role: "admin" } });
  });
  return id;
}

const invitation = (workspaceId: string, invitedBy: string) => ({
  invitedBy,
  workspaceId,
  email: randomUUID() + "@example.test",
  role: "member" as const,
  tokenHash: randomUUID(),
  expiresAt: new Date(Date.now() + 60_000),
});

let mira: string;
let jay: string;
let forma: string;
let juniper: string;
let personal: string;

beforeAll(async () => {
  mira = await person();
  jay = await person();
  forma = await workspace(mira);
  juniper = await workspace(jay);
  personal = await workspace(mira, "private");
  await inScope(db, { userId: jay, workspaceId: juniper }, async (tx) => {
    await tx.invitation.create({ data: invitation(juniper, jay) });
    await tx.workspaceEvent.create({
      data: { workspaceId: juniper, actorId: jay, kind: "test", detail: {} },
    });
  });
});
afterAll(() => db.$disconnect());

describe("the application role", () => {
  it("cannot bypass row-level security", async () => {
    const roles = await db.$queryRaw`
      SELECT current_user::text AS name, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`;
    expect(roles).toEqual([{ name: "company_app", rolsuper: false, rolbypassrls: false }]);
  });

  it("is restricted on every table that belongs to a workspace", async () => {
    const open = await db.$queryRaw`
      SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
        AND c.relname NOT IN ('user', 'session', 'account', 'verification', 'installation', '_prisma_migrations')`;
    expect(open).toEqual([]);
  });
});

describe("without a scope", () => {
  it("returns no tenant rows", async () => {
    await expect(db.workspace.count()).resolves.toBe(0);
    await expect(db.membership.count()).resolves.toBe(0);
    await expect(db.invitation.count()).resolves.toBe(0);
    await expect(db.workspaceEvent.count()).resolves.toBe(0);
  });
});

describe("scoped to one workspace", () => {
  it("hides every other workspace, even when asked for by ID", async () => {
    const seen = await inScope(db, { userId: mira, workspaceId: forma }, async (tx) => ({
      workspace: await tx.workspace.findUnique({ where: { id: juniper } }),
      members: await tx.membership.count({ where: { workspaceId: juniper } }),
      invitations: await tx.invitation.count(),
      events: await tx.workspaceEvent.count(),
    }));
    expect(seen).toEqual({ workspace: null, members: 0, invitations: 0, events: 0 });
  });

  it("cannot write into another workspace", async () => {
    const scope = { userId: mira, workspaceId: forma };
    await expect(
      inScope(db, scope, (tx) => tx.invitation.create({ data: invitation(juniper, jay) })),
    ).rejects.toThrow(/row-level security/u);
    await expect(
      inScope(db, scope, (tx) =>
        tx.membership.create({ data: { workspaceId: juniper, userId: mira, role: "admin" } }),
      ),
    ).rejects.toThrow(/row-level security/u);
    const changed = await inScope(db, scope, (tx) =>
      tx.workspace.updateMany({ where: { id: juniper }, data: { name: "Taken" } }),
    );
    expect(changed.count).toBe(0);
  });

  it("does not leak its scope to the next query on the pool", async () => {
    await inScope(db, { userId: mira, workspaceId: forma }, (tx) => tx.workspace.count());
    await expect(
      Promise.all(Array.from({ length: 20 }, () => db.workspace.count())),
    ).resolves.toEqual(Array.from({ length: 20 }, () => 0));
  });
});

describe("a person", () => {
  it("lists only their own workspaces", async () => {
    const ids = await inScope(db, { userId: mira }, (tx) =>
      tx.workspace.findMany({ select: { id: true } }),
    );
    expect(new Set(ids.map((row) => row.id))).toEqual(new Set([forma, personal]));
  });
});

describe("ownership", () => {
  it("must belong to a member", async () => {
    await expect(
      inScope(db, { userId: mira, workspaceId: forma }, (tx) =>
        tx.workspace.update({ where: { id: forma }, data: { ownerId: jay } }),
      ),
    ).rejects.toThrow();
  });

  it("survives an attempt to remove the owner", async () => {
    await expect(
      inScope(db, { userId: mira, workspaceId: forma }, (tx) =>
        tx.membership.deleteMany({ where: { workspaceId: forma, userId: mira } }),
      ),
    ).rejects.toThrow();
  });
});

describe("a private workspace", () => {
  it("admits no one else and holds no invitations", async () => {
    const scope = { userId: mira, workspaceId: personal };
    await expect(
      inScope(db, scope, (tx) =>
        tx.membership.create({ data: { workspaceId: personal, userId: jay, role: "member" } }),
      ),
    ).rejects.toThrow(/row-level security/u);
    await expect(
      inScope(db, scope, (tx) => tx.invitation.create({ data: invitation(personal, mira) })),
    ).rejects.toThrow(/row-level security/u);
  });

  it("cannot be turned into a team", async () => {
    await expect(
      inScope(db, { userId: mira, workspaceId: personal }, (tx) =>
        tx.workspace.update({ where: { id: personal }, data: { kind: "team" } }),
      ),
    ).rejects.toThrow(/permission denied/u);
  });
});

describe("access history", () => {
  it("cannot be rewritten or attributed to someone else", async () => {
    const scope = { userId: jay, workspaceId: juniper };
    await expect(inScope(db, scope, (tx) => tx.workspaceEvent.deleteMany())).rejects.toThrow(
      /permission denied/u,
    );
    await expect(
      inScope(db, scope, (tx) =>
        tx.workspaceEvent.create({
          data: { workspaceId: juniper, actorId: mira, kind: "test", detail: {} },
        }),
      ),
    ).rejects.toThrow(/row-level security/u);
  });
});
