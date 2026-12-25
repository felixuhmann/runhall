import { createHash } from "node:crypto";
import { endpoints } from "@company/shared";
import { describe, expect, it, vi } from "vite-plus/test";
import {
  browser,
  db,
  inviteToken,
  later,
  mailTo,
  newEmail,
  outcome,
  PASSWORD,
  person,
  problem,
  RESET_PATH,
  startApp,
  tokenFor,
  found,
} from "./harness.ts";

const HOUR = 60 * 60 * 1000;
const NEW_PASSWORD = "another long password";

const signIn = (visitor: ReturnType<typeof browser>, email: string, password: string) =>
  visitor.send("POST", "/api/auth/sign-in/email", { email, password });

async function requestReset(email: string) {
  const response = await browser().send("POST", "/api/auth/request-password-reset", { email });
  expect(response.status).toBe(200);
  return tokenFor(email, RESET_PATH);
}

const reset = (token: string, newPassword = NEW_PASSWORD) =>
  browser().send("POST", "/api/auth/reset-password", { newPassword, token });

const signUp = (password: string) =>
  browser().send("POST", "/api/auth/sign-up/email", { name: "Mira", email: newEmail(), password });

describe("an account", () => {
  it("signs up, signs out and signs in again", async () => {
    const mira = await person("Mira");
    await expect(mira.ask(endpoints.me, {}, null)).resolves.toEqual({
      user: { id: mira.id, name: "Mira", email: mira.email },
      workspaces: [],
    });

    await mira.send("POST", "/api/auth/sign-out", {});
    await expect(outcome(mira.call(endpoints.me, {}, null))).resolves.toEqual(
      problem(401, "unauthenticated"),
    );

    expect((await signIn(mira, mira.email, "not the password")).status).toBe(401);
    expect((await mira.call(endpoints.me, {}, null)).status).toBe(401);
    expect((await signIn(mira, mira.email.toUpperCase(), PASSWORD)).status).toBe(200);
    expect((await mira.ask(endpoints.me, {}, null)).user.id).toBe(mira.id);
  });

  it("always has a valid name", async () => {
    const email = newEmail();
    for (const name of ["", "   ", "x".repeat(81)]) {
      const response = await browser().send("POST", "/api/auth/sign-up/email", {
        name,
        email,
        password: PASSWORD,
      });
      expect(response.status).toBe(400);
    }
    await expect(db.user.count({ where: { email } })).resolves.toBe(0);

    const mira = await person("  Mira  ", email);
    expect(mira.name).toBe("Mira");
    expect((await mira.send("POST", "/api/auth/update-user", { name: " " })).status).toBe(400);
    expect((await mira.send("POST", "/api/auth/update-user", { name: " Mira K " })).status).toBe(
      200,
    );
    expect((await mira.ask(endpoints.me, {}, null)).user.name).toBe("Mira K");
  });

  it("enforces the shared password length", async () => {
    expect((await signUp("x".repeat(7))).status).toBe(400);
    expect((await signUp("x".repeat(129))).status).toBe(400);
    expect((await signUp("x".repeat(8))).status).toBe(200);
  });

  it("rejects requests from another origin", async () => {
    const mira = await person();
    const response = await browser().send(
      "POST",
      "/api/auth/sign-in/email",
      { email: mira.email, password: PASSWORD },
      { origin: "https://elsewhere.example" },
    );
    expect(response.status).toBe(403);
  });
});

describe("a session", () => {
  it("keeps going while it is used and ends after a week without use", async () => {
    const mira = await person();
    const day = 24 * HOUR;
    await later(6 * day, async () => {
      expect((await mira.call(endpoints.me, {}, null)).status).toBe(200);
    });
    await later(12 * day, async () => {
      expect((await mira.call(endpoints.me, {}, null)).headers.getSetCookie()).not.toEqual([]);
    });
    await later(20 * day, async () => {
      expect((await mira.call(endpoints.me, {}, null)).status).toBe(401);
    });
  });
});

describe("a password reset", () => {
  it("works once and ends every earlier session", async () => {
    const mira = await person();
    const phone = browser();
    await signIn(phone, mira.email, PASSWORD);
    const token = await requestReset(mira.email);

    expect((await reset(token)).status).toBe(200);
    expect((await mira.call(endpoints.me, {}, null)).status).toBe(401);
    expect((await phone.call(endpoints.me, {}, null)).status).toBe(401);
    expect((await signIn(browser(), mira.email, PASSWORD)).status).toBe(401);

    expect((await reset(token, "a third long password")).status).toBe(400);
    expect((await signIn(mira, mira.email, NEW_PASSWORD)).status).toBe(200);
  });

  it("ends every other link sent before it", async () => {
    const mira = await person();
    const older = await requestReset(mira.email);
    await browser().send("POST", "/api/auth/request-password-reset", { email: mira.email });
    await vi.waitFor(async () => expect(await mailTo(mira.email)).toHaveLength(2));
    const newer = await tokenFor(mira.email, RESET_PATH);
    expect(newer).not.toBe(older);
    expect((await reset(newer)).status).toBe(200);
    expect((await reset(older, "a third long password")).status).toBe(400);
  });

  it("expires after an hour", async () => {
    const mira = await person();
    const token = await requestReset(mira.email);
    const late = await later(HOUR + 1000, () => reset(token));
    expect(late.status).toBe(400);
    expect((await signIn(browser(), mira.email, PASSWORD)).status).toBe(200);
  });

  it("is not stored in plain text", async () => {
    const mira = await person();
    const token = await requestReset(mira.email);
    const rows = await db.verification.findMany({ where: { value: mira.id } });
    expect(rows.map((row) => row.identifier)).toEqual([
      createHash("sha256")
        .update("reset-password:" + token)
        .digest("base64url"),
    ]);
  });

  it("looks the same for an unknown address, even when mail fails", async () => {
    const secret = "smtp://user:password@mail.example";
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = startApp({
      mailer: { send: ({ text }) => Promise.reject(new Error(secret + text)) },
    });
    const mira = await person();
    const ask = async (email: string, app?: typeof broken) => {
      const visitor = browser(app);
      return outcome(visitor.send("POST", "/api/auth/request-password-reset", { email }));
    };
    const unknown = newEmail();
    const expected = await ask(unknown);
    await expect(ask(mira.email)).resolves.toEqual(expected);
    await expect(ask(mira.email, broken)).resolves.toEqual(expected);
    await expect(mailTo(unknown)).resolves.toEqual([]);

    await vi.waitFor(() => expect(logged).toHaveBeenCalledOnce());
    const line = JSON.stringify(logged.mock.calls);
    logged.mockRestore();
    expect(line).toContain("Password reset email failed");
    expect(line).not.toContain("reset-password?token=");
    expect(line).not.toContain(secret);
  });

  it("returns an address to its owner after someone else registered it", async () => {
    const owner = await person();
    const workspaceId = await found(owner);
    const email = newEmail();
    const squatter = await person("Squatter", email);
    const token = await inviteToken(owner, workspaceId, email);

    await expect(
      outcome(squatter.call(endpoints.workspace, { workspaceId }, null)),
    ).resolves.toEqual(problem(404, "not_found"));
    await expect(
      outcome(squatter.call(endpoints.acceptInvitation, {}, { workspaceId, token: "guess" })),
    ).resolves.toEqual(problem(404, "not_found"));
    expect((await squatter.ask(endpoints.me, {}, null)).workspaces).toEqual([]);

    expect((await reset(await requestReset(email))).status).toBe(200);
    expect((await squatter.call(endpoints.me, {}, null)).status).toBe(401);
    const real = browser();
    await signIn(real, email, NEW_PASSWORD);
    const joined = await real.ask(endpoints.acceptInvitation, {}, { workspaceId, token });
    expect(joined).toMatchObject({ id: workspaceId, role: "member" });
  });
});

const attempts = async (visitor: ReturnType<typeof browser>, headers: Array<string>) => {
  const statuses = [];
  for (const forged of ["203.0.113.1", "203.0.113.2", "203.0.113.3", "203.0.113.4"]) {
    const response = await visitor.send(
      "POST",
      "/api/auth/sign-in/email",
      { email: newEmail(), password: PASSWORD },
      Object.fromEntries(headers.map((name) => [name, forged])),
    );
    statuses.push(response.status);
  }
  return statuses;
};

describe("attempt limits", () => {
  it("follow the socket address and ignore headers a client can forge", async () => {
    await expect(
      attempts(browser(), ["x-forwarded-for", "x-runhall-client-address"]),
    ).resolves.toEqual([401, 401, 401, 429]);
  });

  it("follow the configured proxy header", async () => {
    const proxied = startApp({ clientIpHeader: "x-real-ip" });
    await expect(attempts(browser(proxied), ["x-real-ip"])).resolves.toEqual([401, 401, 401, 401]);
    await expect(attempts(browser(proxied), ["x-forwarded-for"])).resolves.toContain(429);
  });
});

it("answers an unknown path like any missing record", async () => {
  await expect(outcome(browser().send("GET", "/api/nothing"))).resolves.toEqual(
    problem(404, "not_found"),
  );
});

it("refuses an oversized body", async () => {
  const response = await browser().send("POST", "/api/auth/sign-in/email", {
    email: "x".repeat(70_000),
    password: PASSWORD,
  });
  expect(response.status).toBe(400);
});
