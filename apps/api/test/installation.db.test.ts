import { connect } from "@company/db";
import { endpoints } from "@company/shared";
import { afterAll, beforeEach, describe, expect, it } from "vite-plus/test";
import { z } from "zod";
import {
  browser,
  found,
  inviteToken,
  newEmail,
  outcome,
  PASSWORD,
  person,
  problem,
  RESET_PATH,
  signUp,
  startApp,
  tokenFor,
  UNCLAIMED_DATABASE_URL,
  VERIFY_PATH,
} from "./harness.ts";

const db = connect(UNCLAIMED_DATABASE_URL);
afterAll(() => db.$disconnect());
const app = startApp({ databaseUrl: UNCLAIMED_DATABASE_URL });
const visitor = () => browser(app);

// The API cannot release an installation, so this steps out of its role.
beforeEach(() =>
  db.$transaction([
    db.$executeRaw`SET LOCAL ROLE NONE`,
    db.$executeRaw`DELETE FROM "installation"`,
  ]),
);

const policy = async () => (await visitor().ask(endpoints.signUpPolicy, {}, null)).signUps;
const signIn = (email: string, password = PASSWORD) =>
  visitor().send("POST", "/api/auth/sign-in/email", { email, password });
const confirm = async (email: string) => {
  const token = await tokenFor(email, VERIFY_PATH);
  return visitor().send("GET", "/api/auth/verify-email?token=" + token);
};
const errorOf = async (request: Promise<Response>) => {
  const response = await request;
  const { error } = z.object({ error: z.string() }).parse(await response.json());
  return [response.status, error];
};

/** Signs up without confirming. */
async function applicant() {
  const email = newEmail();
  expect((await signUp(visitor(), email)).status).toBe(200);
  return email;
}

const accept = async (email: string, link: { workspaceId: string; token: string }) => {
  const invitee = visitor();
  await invitee.send("POST", "/api/auth/sign-in/email", { email, password: "chosen by jay" });
  return invitee.ask(endpoints.acceptInvitation, {}, link);
};
const details = { name: "Jay", password: "chosen by jay" };

describe("a new installation", () => {
  it("makes the first person its admin, then takes only invited people", async () => {
    await expect(policy()).resolves.toBe("first");
    const admin = await person("Admin", app);
    await expect(admin.ask(endpoints.me, {}, null)).resolves.toMatchObject({
      installation: { openSignUps: false },
    });
    await expect(policy()).resolves.toBe("invited");
    const refused = [403, "invite_only"];
    await expect(errorOf(signUp(visitor(), newEmail()))).resolves.toEqual(refused);
    await expect(errorOf(signUp(visitor(), admin.email))).resolves.toEqual(refused);
  });

  it("belongs to the first confirmed address, not the first one typed", async () => {
    const mistyped = await applicant();
    await expect(policy()).resolves.toBe("first");
    const admin = await person("Admin", app);
    expect((await admin.ask(endpoints.me, {}, null)).installation).not.toBeNull();

    await expect(errorOf(confirm(mistyped))).resolves.toEqual([403, "invite_only"]);
    expect((await signIn(mistyped)).status).toBe(403);
  });

  it("gets exactly one admin when several people confirm at once", async () => {
    const emails = await Promise.all(Array.from({ length: 6 }, applicant));
    const statuses = (await Promise.all(emails.map(confirm))).map(({ status }) => status);
    expect(statuses.filter((status) => status === 403)).toHaveLength(5);
    const { admin } = await db.installation.findFirstOrThrow({ include: { admin: true } });
    expect(admin.email).toBe(emails[statuses.indexOf(200)]);
  });

  it("does not let a password reset around the rule", async () => {
    const early = await applicant();
    await person("Admin", app);
    await visitor().send("POST", "/api/auth/request-password-reset", { email: early });
    const token = await tokenFor(early, RESET_PATH);
    const body = { token, newPassword: PASSWORD };
    expect((await visitor().send("POST", "/api/auth/reset-password", body)).status).toBe(200);
    expect((await signIn(early)).status).toBe(403);
  });
});

describe("sign-ups", () => {
  it("open and close by the admin's choice alone", async () => {
    const admin = await person("Admin", app);
    await admin.ask(endpoints.editInstallation, {}, { openSignUps: true });
    await expect(policy()).resolves.toBe("open");
    const late = await applicant();
    const other = await person("Other", app);
    expect((await other.ask(endpoints.me, {}, null)).installation).toBeNull();
    await expect(
      outcome(other.call(endpoints.editInstallation, {}, { openSignUps: false })),
    ).resolves.toEqual(problem(403, "forbidden"));

    await admin.ask(endpoints.editInstallation, {}, { openSignUps: false });
    await expect(errorOf(confirm(late))).resolves.toEqual([403, "invite_only"]);
    expect((await signIn(other.email)).status).toBe(200);
  });
});

describe("an invitation", () => {
  it("creates a confirmed account while sign-ups are closed", async () => {
    const admin = await person("Admin", app);
    const workspaceId = await found(admin);
    const email = newEmail();
    const link = { workspaceId, token: await inviteToken(admin, workspaceId, email) };
    await visitor().ask(endpoints.signUpInvited, {}, { ...link, ...details });
    await expect(accept(email, link)).resolves.toMatchObject({ id: workspaceId });
  });

  it("replaces an unconfirmed account and leaves a confirmed one alone", async () => {
    const email = await applicant();
    const admin = await person("Admin", app);
    const workspaceId = await found(admin);
    const link = { workspaceId, token: await inviteToken(admin, workspaceId, email) };
    await visitor().ask(endpoints.signUpInvited, {}, { ...link, ...details });
    expect((await signIn(email)).status).toBe(401);
    await expect(
      outcome(
        visitor().call(
          endpoints.signUpInvited,
          {},
          { ...link, ...details, password: "someone else" },
        ),
      ),
    ).resolves.toEqual(problem(409, "already_registered"));
    await expect(accept(email, link)).resolves.toMatchObject({ id: workspaceId });
  });

  it("keeps one of two passwords chosen at the same moment", async () => {
    const admin = await person("Admin", app);
    const workspaceId = await found(admin);
    for (let round = 0; round < 8; round += 1) {
      const email = newEmail();
      const link = { workspaceId, token: await inviteToken(admin, workspaceId, email) };
      const passwords = ["the first password", "the second password"];
      const answers = await Promise.all(
        passwords.map((password) =>
          visitor().call(endpoints.signUpInvited, {}, { ...link, name: "Jay", password }),
        ),
      );
      const statuses = answers.map(({ status }) => status);
      expect(statuses.toSorted((a, b) => a - b)).toEqual([200, 409]);
      const signedIn = await Promise.all(passwords.map((password) => signIn(email, password)));
      expect(signedIn.map(({ status }) => status)).toEqual(
        statuses.map((status) => (status === 200 ? 200 : 401)),
      );
    }
  });

  it("is needed for real", async () => {
    const admin = await person("Admin", app);
    const workspaceId = await found(admin);
    const link = { workspaceId, token: "guess" };
    await expect(
      outcome(visitor().call(endpoints.signUpInvited, {}, { ...link, ...details })),
    ).resolves.toEqual(problem(404, "not_found"));
  });
});
