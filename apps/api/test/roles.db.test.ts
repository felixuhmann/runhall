import { randomUUID } from "node:crypto";
import { api, endpoints, PASSWORD_LENGTH } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { z } from "zod";
import { runtimeOptions } from "../src/app/options.ts";
import {
  connectModels,
  browser,
  env,
  found,
  invite,
  join,
  newEmail,
  outcome,
  PASSWORD,
  person,
  problem,
  RESET_PATH,
  startApp,
  stored,
  tokenFor,
} from "./harness.ts";
import type { Person } from "./harness.ts";

let owner: Person;
let admin: Person;
let member: Person;
let other: Person;
let people: Record<"owner" | "admin" | "member", Person>;

beforeAll(async () => {
  [owner, admin, member, other] = await Promise.all([
    person("Owner"),
    person("Admin"),
    person("Member"),
    person("Other"),
  ]);
  people = { owner, admin, member };
});

const connectionId = randomUUID();

async function team() {
  const workspaceId = await found(owner);
  await join(owner, workspaceId, admin, "admin");
  await join(owner, workspaceId, member);
  await join(owner, workspaceId, other);
  await connectModels(owner, workspaceId, { connectionId });
  return workspaceId;
}

const actions = {
  edit: (actor: Person, workspaceId: string) =>
    actor.call(
      endpoints.editWorkspace,
      { workspaceId },
      { name: "New", timeZone: "UTC", issuePrefix: "NEW" },
    ),
  invite: (actor: Person, workspaceId: string) =>
    actor.call(endpoints.invite, { workspaceId }, { email: newEmail(), role: "member" }),
  resend: (actor: Person, workspaceId: string, invitationId: string) =>
    actor.call(endpoints.resendInvitation, { workspaceId, invitationId }, null),
  revoke: (actor: Person, workspaceId: string, invitationId: string) =>
    actor.call(endpoints.revokeInvitation, { workspaceId, invitationId }, null),
  changeRole: (actor: Person, workspaceId: string) =>
    actor.call(endpoints.changeRole, { workspaceId, userId: other.id }, { role: "admin" }),
  remove: (actor: Person, workspaceId: string) =>
    actor.call(endpoints.removeMember, { workspaceId, userId: other.id }, null),
  sendReset: (actor: Person, workspaceId: string) =>
    actor.call(api.accounts.sendPasswordReset, { workspaceId, userId: other.id }, null),
  setBudget: (actor: Person, workspaceId: string) =>
    actor.call(
      api.models.setBudget,
      { workspaceId, connectionId },
      { budget: { unit: "usd", amount: 20 } },
    ),
  setPersonBudget: (actor: Person, workspaceId: string) =>
    actor.call(
      api.spending.setPersonBudget,
      { workspaceId, userId: other.id },
      { budget: { unit: "usd", amount: 20 } },
    ),
  transfer: (actor: Person, workspaceId: string) =>
    actor.call(endpoints.transferOwnership, { workspaceId }, { userId: other.id }),
  delete: (actor: Person, workspaceId: string) =>
    actor.call(endpoints.deleteWorkspace, { workspaceId }, null),
};
type ActionName = keyof typeof actions;

const every: Array<ActionName> = [
  "edit",
  "invite",
  "resend",
  "revoke",
  "changeRole",
  "remove",
  "sendReset",
  "setBudget",
  "setPersonBudget",
  "transfer",
  "delete",
];
const permitted: Record<keyof typeof people, Array<ActionName>> = {
  owner: every,
  admin: every.filter((name) => !["setBudget", "transfer", "delete"].includes(name)),
  member: [],
};

const cells = (["owner", "admin", "member"] as const).flatMap((role) =>
  every.map((name) => ({ role, name, allowed: permitted[role].includes(name) })),
);

describe.concurrent("the permission table", () => {
  it.each(cells.filter(({ allowed }) => allowed))("lets $role $name", async ({ role, name }) => {
    const workspaceId = await team();
    const invitation = await invite(owner, workspaceId, newEmail());
    const before = await stored(workspaceId);
    const response = await actions[name](people[role], workspaceId, invitation.id);
    expect(response.status).toBe(200);
    const unchanged = JSON.stringify(await stored(workspaceId)) === JSON.stringify(before);
    expect(unchanged).toBe(name === "sendReset");
  });
});

describe("without permission", () => {
  let workspaceId: string;
  let invitationId: string;

  beforeAll(async () => {
    workspaceId = await team();
    invitationId = (await invite(owner, workspaceId, newEmail())).id;
  });

  it.each(cells.filter(({ allowed }) => !allowed))(
    "refuses $role $name",
    async ({ role, name }) => {
      const before = await stored(workspaceId);
      const response = await actions[name](people[role], workspaceId, invitationId);
      expect(response.status).toBe(403);
      await expect(stored(workspaceId)).resolves.toEqual(before);
    },
  );
});

describe.concurrent("the owner", () => {
  it("stays until ownership moves", async () => {
    const workspaceId = await team();
    const target = { workspaceId, userId: owner.id };
    const stays = problem(409, "owner_must_stay");
    for (const actor of [owner, admin]) {
      await expect(outcome(actor.call(endpoints.removeMember, target, null))).resolves.toEqual(
        stays,
      );
      await expect(
        outcome(actor.call(endpoints.changeRole, target, { role: "member" })),
      ).resolves.toEqual(stays);
    }
    await expect(outcome(member.call(endpoints.removeMember, target, null))).resolves.toEqual(
      problem(403, "forbidden"),
    );

    const workspace = await owner.ask(
      endpoints.transferOwnership,
      { workspaceId },
      { userId: member.id },
    );
    expect(workspace).toMatchObject({
      role: "admin",
      owner: { userId: member.id, name: "Member" },
    });
    const { members } = await member.ask(endpoints.people, { workspaceId }, null);
    expect(Object.fromEntries(members.map((row) => [row.name, row.role]))).toEqual({
      Owner: "admin",
      Admin: "admin",
      Member: "owner",
      Other: "member",
    });
    expect((await owner.call(endpoints.removeMember, target, null)).status).toBe(200);
  });

  it("cannot hand over to someone outside", async () => {
    const workspaceId = await found(owner);
    await expect(
      outcome(owner.call(endpoints.transferOwnership, { workspaceId }, { userId: other.id })),
    ).resolves.toEqual(problem(404, "not_found"));
  });
});

describe.concurrent("a member", () => {
  it("can leave and then loses access", async () => {
    const workspaceId = await team();
    await member.ask(endpoints.removeMember, { workspaceId, userId: member.id }, null);
    await expect(outcome(member.call(endpoints.workspace, { workspaceId }, null))).resolves.toEqual(
      problem(404, "not_found"),
    );
    const { workspaces } = await member.ask(api.accounts.me, {}, null);
    expect(workspaces.map(({ id }) => id)).not.toContain(workspaceId);
  });

  it("receives a reset link that an admin sends and never sees", async () => {
    const workspaceId = await team();
    const newcomer = await person("Newcomer");
    await join(owner, workspaceId, newcomer);
    const answer = await outcome(
      admin.call(api.accounts.sendPasswordReset, { workspaceId, userId: newcomer.id }, null),
    );
    expect(answer).toEqual([200, "null"]);
    const token = await tokenFor(newcomer.email, RESET_PATH);
    const response = await browser().send("POST", "/api/auth/reset-password", {
      newPassword: "x".repeat(PASSWORD_LENGTH.min),
      token,
    });
    expect(response.status).toBe(200);
    expect((await newcomer.call(api.accounts.me, {}, null)).status).toBe(401);
  });
});

describe.concurrent("a workspace", () => {
  it("is created once however often the request repeats", async () => {
    const workspaceId = randomUUID();
    const input = { name: " Forma ", timeZone: "Europe/Vienna" } as const;
    const first = await owner.ask(endpoints.createWorkspace, { workspaceId }, input);
    expect(first).toEqual({
      id: workspaceId,
      name: "Forma",
      role: "owner",
      timeZone: "Europe/Vienna",
      issuePrefix: "FOR",
      currency: "EUR",
      owner: { userId: owner.id, name: "Owner" },
      lastEdit: null,
    });
    await expect(owner.ask(endpoints.createWorkspace, { workspaceId }, input)).resolves.toEqual(
      first,
    );
    for (const change of [{ name: "Changed" }, { timeZone: "UTC" }] as const) {
      const changed = { ...input, ...change };
      await expect(
        outcome(owner.call(endpoints.createWorkspace, { workspaceId }, changed)),
      ).resolves.toEqual(problem(409, "already_created"));
    }
    await expect(
      outcome(other.call(endpoints.createWorkspace, { workspaceId }, input)),
    ).resolves.toEqual(problem(404, "not_found"));
  });

  it("shows who last saved its settings", async () => {
    const workspaceId = await team();
    await owner.ask(
      endpoints.editWorkspace,
      { workspaceId },
      { name: "One", timeZone: "UTC", issuePrefix: "ONE" },
    );
    const saved = await admin.ask(
      endpoints.editWorkspace,
      { workspaceId },
      { name: "Two", timeZone: "Asia/Tokyo", issuePrefix: "TW2" },
    );
    expect(saved).toMatchObject({
      name: "Two",
      timeZone: "Asia/Tokyo",
      issuePrefix: "TW2",
      lastEdit: { by: "Admin" },
    });
    await expect(member.ask(endpoints.workspace, { workspaceId }, null)).resolves.toEqual({
      ...saved,
      role: "member",
    });
  });

  it("rejects malformed input", async () => {
    const workspaceId = await found(owner);
    const invalid = problem(400, "invalid");
    const path = "/api/workspaces/" + workspaceId;
    const input = { name: "A", timeZone: "UTC", issuePrefix: "A1" };
    for (const change of [
      { name: "" },
      { timeZone: "Mars/Base" },
      ...["", "F", "for", "1A", "FORMAS", "FO-"].map((issuePrefix) => ({ issuePrefix })),
    ]) {
      await expect(outcome(owner.send("PATCH", path, { ...input, ...change }))).resolves.toEqual(
        invalid,
      );
    }
    await expect(
      outcome(owner.send("PATCH", path, input, { "content-type": "text/plain" })),
    ).resolves.toEqual(invalid);
    expect((await owner.send("PATCH", path, input)).status).toBe(200);
  });
});

async function mailpit<S extends z.ZodType>(path: string, schema: S): Promise<z.output<S>> {
  return schema.parse(await (await fetch(process.env.MAILPIT_URL + "/api/v1/" + path)).json());
}

describe.concurrent("an invitation email", () => {
  it("turns names into text on one line, without links", async () => {
    const workspaceId = await found(owner, "Forma\r\nBcc: https://evil.test/a");
    const email = newEmail();
    // Through the real mail server, which would act on a line break in a header.
    const sender = browser(startApp({ mailer: runtimeOptions(env).mailer }));
    await sender.send("POST", "/api/auth/sign-in/email", {
      email: owner.email,
      password: PASSWORD,
    });
    await sender.ask(endpoints.invite, { workspaceId }, { email, role: "member" });
    const { messages } = await mailpit(
      "search?query=" + encodeURIComponent(`to:"${email}"`),
      z.object({ messages: z.tuple([z.object({ ID: z.string() })]) }),
    );
    const mail = await mailpit(
      "message/" + messages[0].ID,
      z.object({ Subject: z.string(), Text: z.string() }),
    );
    expect(mail.Subject).toBe("Join Forma Bcc: https: / / evil. test/ a on Runhall");
    expect(mail.Text).toContain(env.BASE_URL + "/join/" + workspaceId + "/");
    expect(mail.Text).not.toContain("evil.test");
  });
});
