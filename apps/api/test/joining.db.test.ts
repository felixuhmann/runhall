import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import {
  browser,
  found,
  invite,
  inviteToken,
  join,
  later,
  mailTo,
  newEmail,
  outcome,
  PASSWORD,
  person,
  problem,
  startApp,
  stored,
  tokenFor,
} from "./harness.ts";
import type { Person } from "./harness.ts";

const WEEK = 7 * 24 * 60 * 60 * 1000;
const gone = problem(404, "not_found");

let owner: Person;
beforeAll(async () => {
  owner = await person("Owner");
});

const preview = (workspaceId: string, token: string) =>
  outcome(browser().call(endpoints.previewInvitation, {}, { workspaceId, token }));
const accept = (newcomer: Person, workspaceId: string, token: string) =>
  outcome(newcomer.call(endpoints.acceptInvitation, {}, { workspaceId, token }));

describe("a valid link", () => {
  it("previews signed out and joins once", async () => {
    const workspaceId = await found(owner);
    const jay = await person("Jay");
    const token = await inviteToken(owner, workspaceId, jay.email, "admin");
    await expect(preview(workspaceId, token)).resolves.toEqual([
      200,
      JSON.stringify({ workspaceName: "Forma", email: jay.email, role: "admin" }),
    ]);

    const joined = await accept(jay, workspaceId, token);
    expect(joined).toEqual([
      200,
      JSON.stringify({ id: workspaceId, name: "Forma", kind: "team", role: "admin" }),
    ]);
    await expect(accept(jay, workspaceId, token)).resolves.toEqual(joined);
    await expect(preview(workspaceId, token)).resolves.toEqual(gone);
    const { members, invitations } = await stored(workspaceId);
    expect([members.length, invitations.length]).toEqual([2, 0]);
  });

  it("yields one membership when opened many times at once", async () => {
    const workspaceId = await found(owner);
    const jay = await person("Jay");
    const token = await inviteToken(owner, workspaceId, jay.email);
    const answers = await Promise.all(
      Array.from({ length: 6 }, () => accept(jay, workspaceId, token)),
    );
    expect(answers.map(([status]) => status)).toEqual([200, 200, 200, 200, 200, 200]);
    const { members, events } = await stored(workspaceId);
    expect(members).toHaveLength(2);
    expect(events.filter(({ kind }) => kind === "member.joined")).toHaveLength(1);
  });

  it("refuses another account without using up the invitation", async () => {
    const workspaceId = await found(owner);
    const jay = await person("Jay");
    const token = await inviteToken(owner, workspaceId, jay.email.toUpperCase());
    const wrong = problem(409, "wrong_account");
    await expect(accept(await person("Stranger"), workspaceId, token)).resolves.toEqual(wrong);
    await expect(accept(owner, workspaceId, token)).resolves.toEqual(wrong);
    expect((await accept(jay, workspaceId, token))[0]).toBe(200);
  });

  it("only opens the workspace it was made for", async () => {
    const workspaceId = await found(owner);
    const jay = await person("Jay");
    const token = await inviteToken(owner, workspaceId, jay.email);
    for (const elsewhere of [await found(owner), randomUUID()]) {
      await expect(preview(elsewhere, token)).resolves.toEqual(gone);
      await expect(accept(jay, elsewhere, token)).resolves.toEqual(gone);
    }
  });
});

describe("a dead link", () => {
  it("fails after the invitation is sent again", async () => {
    const workspaceId = await found(owner);
    const jay = await person("Jay");
    const first = await inviteToken(owner, workspaceId, jay.email);
    const again = await invite(owner, workspaceId, jay.email, "admin");
    const { invitations, seats } = await owner.ask(endpoints.people, { workspaceId }, null);
    expect(invitations).toEqual([again]);
    expect(seats.used).toBe(2);
    await expect(preview(workspaceId, first)).resolves.toEqual(gone);
    await expect(accept(jay, workspaceId, first)).resolves.toEqual(gone);
  });

  it("is replaced when sent again, with the role the invitation has by then", async () => {
    const workspaceId = await found(owner);
    const jay = await person("Jay");
    const first = await inviteToken(owner, workspaceId, jay.email, "admin");
    const { id: invitationId } = await invite(owner, workspaceId, jay.email, "member");
    const params = { workspaceId, invitationId };
    await expect(owner.ask(endpoints.resendInvitation, params, null)).resolves.toMatchObject({
      id: invitationId,
      role: "member",
    });
    await vi.waitFor(async () => expect(await mailTo(jay.email)).toHaveLength(4));
    const last = await tokenFor(jay.email, "/join/" + workspaceId + "/");
    await expect(preview(workspaceId, first)).resolves.toEqual(gone);
    await accept(jay, workspaceId, last);
    const { members } = await owner.ask(endpoints.people, { workspaceId }, null);
    expect(members).toContainEqual(expect.objectContaining({ userId: jay.id, role: "member" }));
    await expect(outcome(owner.call(endpoints.resendInvitation, params, null))).resolves.toEqual(
      gone,
    );
  });

  it("fails after the invitation is revoked", async () => {
    const workspaceId = await found(owner);
    const jay = await person("Jay");
    const token = await inviteToken(owner, workspaceId, jay.email);
    const { invitations } = await owner.ask(endpoints.people, { workspaceId }, null);
    const params = { workspaceId, invitationId: invitations[0]!.id };
    await owner.ask(endpoints.revokeInvitation, params, null);
    await expect(preview(workspaceId, token)).resolves.toEqual(gone);
    await expect(accept(jay, workspaceId, token)).resolves.toEqual(gone);
    await expect(outcome(owner.call(endpoints.revokeInvitation, params, null))).resolves.toEqual(
      gone,
    );
  });

  it.each(["removed", "demoted"])("fails after its sender is %s", async (fate) => {
    const workspaceId = await found(owner);
    const [mallory, jay] = await Promise.all([person("Mallory"), person("Jay")]);
    await join(owner, workspaceId, mallory, "admin");
    const token = await inviteToken(mallory, workspaceId, jay.email, "admin");
    const kept = await invite(owner, workspaceId, newEmail());
    const target = { workspaceId, userId: mallory.id };
    await (fate === "removed"
      ? owner.ask(endpoints.removeMember, target, null)
      : owner.ask(endpoints.changeRole, target, { role: "member" }));

    await expect(accept(jay, workspaceId, token)).resolves.toEqual(gone);
    const { invitations, events } = await stored(workspaceId);
    expect(invitations.map(({ id }) => id)).toEqual([kept.id]);
    expect(events).toContainEqual(
      expect.objectContaining({
        kind: "invitation.revoked",
        actorId: owner.id,
        detail: expect.objectContaining({ email: jay.email }),
      }),
    );
  });

  it("belongs to whoever sent it last", async () => {
    const workspaceId = await found(owner);
    const [admin, jay] = await Promise.all([person("Admin"), person("Jay")]);
    await join(owner, workspaceId, admin, "admin");
    await invite(admin, workspaceId, jay.email);
    const { id } = await invite(owner, workspaceId, jay.email);
    await owner.ask(endpoints.removeMember, { workspaceId, userId: admin.id }, null);
    const { invitations } = await stored(workspaceId);
    expect(invitations.map((row) => row.id)).toEqual([id]);
  });

  it("fails after seven days and frees its seat", async () => {
    const workspaceId = await found(owner);
    const jay = await person("Jay");
    const token = await inviteToken(owner, workspaceId, jay.email);
    await later(WEEK - 60_000, async () => {
      expect((await preview(workspaceId, token))[0]).toBe(200);
    });
    await later(WEEK + 60_000, async () => {
      // Sessions last a week too, so both sign in again.
      for (const { send, email } of [owner, jay]) {
        await send("POST", "/api/auth/sign-in/email", { email, password: PASSWORD });
      }
      await expect(preview(workspaceId, token)).resolves.toEqual(gone);
      await expect(accept(jay, workspaceId, token)).resolves.toEqual(gone);
      const { invitations, seats } = await owner.ask(endpoints.people, { workspaceId }, null);
      expect(invitations).toMatchObject([{ email: jay.email, status: "expired" }]);
      expect(seats).toEqual({ used: 1, limit: 20 });
    });
  });
});

describe("inviting", () => {
  it("refuses an address that already belongs to a member", async () => {
    const workspaceId = await found(owner);
    await expect(
      outcome(
        owner.call(endpoints.invite, { workspaceId }, { email: owner.email, role: "member" }),
      ),
    ).resolves.toEqual(problem(409, "already_member"));
  });

  it("stops at the seat limit but still resends", async () => {
    const workspaceId = await found(owner);
    const emails = Array.from({ length: 19 }, newEmail);
    for (const email of emails) {
      await invite(owner, workspaceId, email);
    }
    await expect(
      outcome(owner.call(endpoints.invite, { workspaceId }, { email: newEmail(), role: "member" })),
    ).resolves.toEqual(problem(409, "seats_full"));
    await invite(owner, workspaceId, emails[0]!);
    const { seats } = await owner.ask(endpoints.people, { workspaceId }, null);
    expect(seats).toEqual({ used: 20, limit: 20 });
  });

  it("keeps the invitation when the email fails, and never logs or returns its token", async () => {
    const workspaceId = await found(owner);
    const email = newEmail();
    let link = "";
    const broken = startApp({
      mailer: {
        send: ({ text }) => {
          link = /https?:\S+/u.exec(text)?.[0] ?? "";
          return Promise.reject(new Error("Rejected: " + text));
        },
      },
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const visitor = browser(broken);
    await visitor.send("POST", "/api/auth/sign-in/email", {
      email: owner.email,
      password: PASSWORD,
    });
    await expect(
      outcome(visitor.call(endpoints.invite, { workspaceId }, { email, role: "member" })),
    ).resolves.toEqual(problem(502, "mail_failed"));
    const lines = JSON.stringify(logged.mock.calls);
    logged.mockRestore();
    const token = link.split("/").at(-1) ?? "";
    expect(token).toHaveLength(43);
    expect(lines).toContain("POST /api/workspaces/:workspaceId/invitations failed");
    expect(lines).not.toContain(token);

    const { invitations } = await owner.ask(endpoints.people, { workspaceId }, null);
    expect(invitations).toMatchObject([{ email, status: "pending" }]);
    await expect(stored(workspaceId).then((rows) => JSON.stringify(rows))).resolves.not.toContain(
      token,
    );
    const resent = await inviteToken(owner, workspaceId, email);
    expect((await preview(workspaceId, resent))[0]).toBe(200);
  });
});
