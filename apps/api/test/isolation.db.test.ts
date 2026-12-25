import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import type { z } from "zod";
import {
  addPage,
  askNew,
  browser,
  connectModels,
  db,
  found,
  invite,
  join,
  mailTo,
  modelServer,
  newEmail,
  person,
  problem,
  stored,
} from "./harness.ts";
import type { Person } from "./harness.ts";

interface Endpoint {
  method: string;
  path: string;
  input: z.ZodType;
  output: z.ZodType;
}
const registry: Array<[string, Endpoint]> = Object.entries(endpoints);

const OPEN = new Set(["signUpPolicy", "previewInvitation", "signUpInvited"]);
const FOUNDING = "createWorkspace";
const inWorkspace = registry.filter(
  ([name, { path }]) => path.includes(":workspaceId") && name !== FOUNDING,
);

/** Valid input for each endpoint that takes any. An endpoint missing here fails its test. */
const inputs = (memberId: string, connectionId: string) =>
  new Map<string, unknown>([
    ["editWorkspace", { name: "Taken", timeZone: "Europe/Vienna" }],
    ["transferOwnership", { userId: memberId }],
    ["changeRole", { role: "admin" }],
    ["invite", { email: newEmail(), role: "member" }],
    ["createPage", { title: "New", body: "", parentId: null, access: { kind: "everyone" } }],
    ["saveReadRole", { name: "Taken", memberIds: [memberId] }],
    ["movePage", { parentId: null, afterId: null }],
    ["savePage", { title: "Taken", body: "Taken", baseRevision: 1 }],
    [
      "setPageAccess",
      {
        access: { kind: "selected", readerIds: [memberId], roleIds: [] },
        base: { kind: "everyone" },
      },
    ],
    ["completeText", { before: "Salaries are", after: "" }],
    ["rewriteText", { text: "Taken", instruction: "Make it shorter" }],
    ["searchPages", { query: "salaries" }],
    [
      "saveConnection",
      {
        name: "Taken",
        address: modelServer.address,
        key: null,
      },
    ],
    ["addModel", { name: "needs-key" }],
    ["removeModel", { name: "works" }],
    ["ask", { question: "Who?" }],
    ["say", { id: randomUUID(), text: "Only 2026" }],
    ["stopRun", { runId: randomUUID() }],
    ["conversations", { after: null }],
    ["setAskModel", { connectionId, model: "works" }],
    ["setBudget", { budget: { unit: "usd", amount: 20 } }],
  ]);

let owner: Person;
let bystander: Person;
let removed: Person;
let outsider: Person;

beforeAll(async () => {
  [owner, bystander, removed, outsider] = await Promise.all([
    person("Owner"),
    person("Bystander"),
    person("Removed"),
    person("Outsider"),
  ]);
});

describe.each(inWorkspace)("%s", (name, endpoint) => {
  it("tells people outside nothing and changes nothing", async () => {
    const workspaceId = await found(owner);
    await join(owner, workspaceId, bystander);
    await join(owner, workspaceId, removed);
    await owner.ask(endpoints.removeMember, { workspaceId, userId: removed.id }, null);
    const { id: invitationId } = await invite(owner, workspaceId, newEmail());
    const page = await addPage(owner, workspaceId);
    const roleId = randomUUID();
    await owner.ask(
      endpoints.saveReadRole,
      { workspaceId, roleId },
      { name: "Finance", memberIds: [] },
    );
    const connectionId = await connectModels(owner, workspaceId);
    await owner.ask(endpoints.setAskModel, { workspaceId }, { connectionId, model: "works" });
    const { conversationId } = await askNew(owner, workspaceId, "Who?");

    const input =
      endpoint.input.type === "null" ? null : inputs(bystander.id, connectionId).get(name);
    if (input === undefined) {
      throw new Error("Add a valid input for " + name);
    }
    const params = {
      workspaceId,
      userId: bystander.id,
      invitationId,
      pageId: page.id,
      roleId,
      revision: "1",
      connectionId,
      conversationId,
      position: "1",
    };
    // A test that moves the clock forward makes Better Auth delete everyone's older resets.
    const since = new Date();
    const watch = async () => ({
      stored: await stored(workspaceId),
      mail: (await mailTo(bystander.email)).length,
      resets: await db.verification.count({
        where: { value: bystander.id, createdAt: { gte: since } },
      }),
    });
    const before = await watch();

    const answers = [];
    for (const [visitor, scope] of [
      [outsider, params],
      [removed, params],
      [removed, { ...params, userId: removed.id }],
      [outsider, { ...params, workspaceId: randomUUID() }],
      [owner, { ...params, workspaceId: randomUUID() }],
      [outsider, { ...params, workspaceId: "not-an-id" }],
    ] as const) {
      const response = await visitor.call(endpoint, scope, input);
      answers.push({
        status: response.status,
        headers: [...response.headers],
        body: await response.text(),
      });
    }
    const [status, body] = problem(404, "not_found");
    expect(new Set(answers.map((answer) => JSON.stringify(answer))).size).toBe(1);
    expect(answers[0]).toMatchObject({ status, body });
    await expect(watch()).resolves.toEqual(before);

    // The same request succeeds from inside, so the 404 came from the gate.
    const inside = await owner.call(endpoint, params, input);
    expect(inside.status).toBe(200);
    // A stream would go on.
    await inside.body?.cancel();
  });
});

const anyParams = {
  workspaceId: randomUUID(),
  userId: randomUUID(),
  invitationId: randomUUID(),
  pageId: randomUUID(),
  roleId: randomUUID(),
  revision: "1",
  connectionId: randomUUID(),
  conversationId: randomUUID(),
  position: "1",
};

describe("signed out", () => {
  it.each(registry.filter(([name]) => !OPEN.has(name)))(
    "%s asks to sign in",
    async (_, endpoint) => {
      const response = await browser().call(endpoint, anyParams, null);
      expect([response.status, await response.text()]).toEqual(problem(401, "unauthenticated"));
    },
  );
});

const pathOf = (endpoint: Endpoint) =>
  endpoint.path.replaceAll(/:(\w+)/gu, (_, name: keyof typeof anyParams) => anyParams[name]);

describe("another site", () => {
  it.each(registry.filter(([name, { method }]) => method !== "GET" && !OPEN.has(name)))(
    "cannot use a visitor's session for %s",
    async (_, endpoint) => {
      const response = await owner.send(endpoint.method, pathOf(endpoint), null, {
        origin: "http://other.runhall.test",
      });
      expect([response.status, await response.text()]).toEqual(problem(403, "forbidden"));
    },
  );
});

describe("two workspaces", () => {
  it("keep the same name and the same invited address apart", async () => {
    const email = newEmail();
    const [first, second] = [await found(owner), await found(outsider)];
    await invite(owner, first, email, "admin");
    const other = await invite(outsider, second, email, "member");
    await owner.ask(
      endpoints.revokeInvitation,
      {
        workspaceId: first,
        invitationId: (await owner.ask(endpoints.people, { workspaceId: first }, null))
          .invitations[0]!.id,
      },
      null,
    );
    const people = await outsider.ask(endpoints.people, { workspaceId: second }, null);
    expect(people.invitations).toEqual([other]);
    const crossed = await owner.call(
      endpoints.revokeInvitation,
      { workspaceId: first, invitationId: other.id },
      null,
    );
    expect(crossed.status).toBe(404);
  });

  it("never reveal a person's memberships elsewhere", async () => {
    const [shared, elsewhere] = [await found(owner, "Forma"), await found(bystander, "Juniper")];
    await join(owner, shared, bystander, "admin");
    const seen = JSON.stringify([
      await owner.ask(endpoints.people, { workspaceId: shared }, null),
      await owner.ask(endpoints.workspace, { workspaceId: shared }, null),
      await owner.ask(endpoints.me, {}, null),
    ]);
    expect(seen).not.toContain(elsewhere);
    expect(seen).not.toContain("Juniper");
    const { workspaces } = await bystander.ask(endpoints.me, {}, null);
    expect(workspaces).toContainEqual({
      id: shared,
      name: "Forma",
      role: "admin",
    });
    expect(workspaces).toContainEqual({
      id: elsewhere,
      name: "Juniper",
      role: "owner",
    });
  });
});
