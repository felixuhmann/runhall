import { api, endpoints } from "@company/shared";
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
  signUp,
  startApp,
  tokenFor,
  VERIFY_PATH,
  verify,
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

const signUpWith = (password: string) =>
  browser().send("POST", "/api/auth/sign-up/email", { name: "Mira", email: newEmail(), password });

const signUpFrom = (callbackURL: string) => {
  const email = newEmail();
  const body = { name: "Mira", email, password: PASSWORD, callbackURL };
  return { email, sent: browser().send("POST", "/api/auth/sign-up/email", body) };
};

/** The answer to a sign-up without the values that differ every time. */
const signUpAnswer = async (email: string, name?: string) => {
  const response = await signUp(browser(), email, name);
  const text = await response.text();
  return [response.status, text.replaceAll(/"[^"]*(?:@|-|T\d)[^"]*"/gu, "…")];
};

describe.concurrent("an account", () => {
  it("signs up, signs out and signs in again", async () => {
    const mira = await person("Mira");
    await expect(mira.ask(api.accounts.me, {}, null)).resolves.toEqual({
      user: { id: mira.id, name: "Mira", email: mira.email },
      workspaces: [],
      installation: null,
    });

    await mira.send("POST", "/api/auth/sign-out", {});
    await expect(outcome(mira.call(api.accounts.me, {}, null))).resolves.toEqual(
      problem(401, "unauthenticated"),
    );

    expect((await signIn(mira, mira.email, "not the password")).status).toBe(401);
    expect((await mira.call(api.accounts.me, {}, null)).status).toBe(401);
    expect((await signIn(mira, mira.email.toUpperCase(), PASSWORD)).status).toBe(200);
    expect((await mira.ask(api.accounts.me, {}, null)).user.id).toBe(mira.id);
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

    const mira = await person("  Mira  ");
    expect(mira.name).toBe("Mira");
    expect((await mira.send("POST", "/api/auth/update-user", { name: " " })).status).toBe(400);
    expect((await mira.send("POST", "/api/auth/update-user", { name: " Mira K " })).status).toBe(
      200,
    );
    expect((await mira.ask(api.accounts.me, {}, null)).user.name).toBe("Mira K");
  });

  it.each([["x"], [["x"]], [null]])("cannot be created from %j", async (body) => {
    const response = await browser().send("POST", "/api/auth/sign-up/email", body);
    expect(response.status).toBe(400);
  });

  it("enforces the shared password length", async () => {
    expect((await signUpWith("x".repeat(7))).status).toBe(400);
    expect((await signUpWith("x".repeat(129))).status).toBe(400);
    expect((await signUpWith("x".repeat(8))).status).toBe(200);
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

describe.concurrent("confirming an address", () => {
  it("is needed before signing in, and only the password's holder learns that", async () => {
    const email = newEmail();
    const visitor = browser();
    const response = await signUp(visitor, email);
    expect([response.status, response.headers.getSetCookie()]).toEqual([200, []]);
    expect((await signIn(visitor, email, "not the password")).status).toBe(401);
    const refused = await signIn(visitor, email, PASSWORD);
    expect(refused.status).toBe(403);
    await expect(refused.json()).resolves.toMatchObject({ code: "EMAIL_NOT_VERIFIED" });

    expect((await verify(await tokenFor(email, VERIFY_PATH))).status).toBe(200);
    expect((await signIn(visitor, email, PASSWORD)).status).toBe(200);
  });

  it("carries the page to return to, but never another site", async () => {
    const invited = signUpFrom("/join/a/b");
    expect((await invited.sent).status).toBe(200);
    await tokenFor(invited.email, VERIFY_PATH);
    const [mail] = mailTo(invited.email);
    expect(mail?.text).toContain("&next=%2Fjoin%2Fa%2Fb");
    expect((await signUpFrom("https://elsewhere.example/").sent).status).toBe(403);
  });

  it("happens when a password reset is completed", async () => {
    const email = newEmail();
    await signUp(browser(), email);
    expect((await reset(await requestReset(email))).status).toBe(200);
    expect((await signIn(browser(), email, NEW_PASSWORD)).status).toBe(200);
  });
});

describe.concurrent("signing up with a taken address", () => {
  it("answers as if it were free and tells only its inbox", async () => {
    const mira = await person();
    await expect(signUpAnswer(mira.email)).resolves.toEqual(await signUpAnswer(newEmail()));
    for (const name of [" ", "  Mira  "]) {
      await expect(signUpAnswer(mira.email, name)).resolves.toEqual(
        await signUpAnswer(newEmail(), name),
      );
    }
    await vi.waitFor(async () => {
      const subjects = mailTo(mira.email).map(({ subject }) => subject);
      expect(subjects).toContain("You already have a Runhall account");
    });
    expect((await signIn(mira, mira.email, PASSWORD)).status).toBe(200);
  });
});

describe.concurrent("signing up again before confirming", () => {
  it("lets the inbox choose the password that counts", async () => {
    const email = newEmail();
    await signUp(browser(), email);
    await browser().send("POST", "/api/auth/sign-up/email", {
      name: "Mira",
      email,
      password: NEW_PASSWORD,
    });
    const token = await tokenFor(email, RESET_PATH);
    const [mail] = mailTo(email);
    expect(mail?.subject).toBe("Finish creating your Runhall account");
    expect((await signIn(browser(), email, NEW_PASSWORD)).status).toBe(401);

    expect((await reset(token, "a third long password")).status).toBe(200);
    expect((await signIn(browser(), email, PASSWORD)).status).toBe(401);
    expect((await signIn(browser(), email, "a third long password")).status).toBe(200);
  });
});

describe.concurrent("a password reset", () => {
  it("works once and ends every earlier session", async () => {
    const mira = await person();
    const phone = browser();
    await signIn(phone, mira.email, PASSWORD);
    const token = await requestReset(mira.email);

    expect((await reset(token)).status).toBe(200);
    expect((await mira.call(api.accounts.me, {}, null)).status).toBe(401);
    expect((await phone.call(api.accounts.me, {}, null)).status).toBe(401);
    expect((await signIn(browser(), mira.email, PASSWORD)).status).toBe(401);

    expect((await reset(token, "a third long password")).status).toBe(400);
    expect((await signIn(mira, mira.email, NEW_PASSWORD)).status).toBe(200);
  });

  it("ends every other link sent before it", async () => {
    const mira = await person();
    const older = await requestReset(mira.email);
    await browser().send("POST", "/api/auth/request-password-reset", { email: mira.email });
    await vi.waitFor(() => expect(mailTo(mira.email)).toHaveLength(3));
    const newer = await tokenFor(mira.email, RESET_PATH);
    expect(newer).not.toBe(older);
    expect((await reset(newer)).status).toBe(200);
    expect((await reset(older, "a third long password")).status).toBe(400);
  });

  it("is not stored in plain text", async () => {
    const mira = await person();
    const token = await requestReset(mira.email);
    const rows = await db.verification.findMany({ where: { value: mira.id } });
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it("returns an address to its owner after someone else registered it", async () => {
    const owner = await person();
    const workspaceId = await found(owner);
    const email = newEmail();
    const squatter = browser();
    await signUp(squatter, email);
    const token = await inviteToken(owner, workspaceId, email);
    expect((await signIn(squatter, email, PASSWORD)).status).toBe(403);

    // Following the squatter's own link confirms the address and signs nobody in.
    const confirmed = await verify(await tokenFor(email, VERIFY_PATH));
    expect([confirmed.status, confirmed.headers.getSetCookie()]).toEqual([200, []]);

    expect((await reset(await requestReset(email))).status).toBe(200);
    expect((await signIn(squatter, email, PASSWORD)).status).toBe(401);
    const real = browser();
    await signIn(real, email, NEW_PASSWORD);
    const joined = await real.ask(api.accounts.acceptInvitation, {}, { workspaceId, token });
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

describe.concurrent("attempt limits", () => {
  const limited = startApp({ rateLimit: true });

  it("follow the socket address and ignore headers a client can forge", async () => {
    await expect(
      attempts(browser(limited), ["x-forwarded-for", "x-runhall-client-address"]),
    ).resolves.toEqual([401, 401, 401, 429]);
  });

  it("cover the emails that signing up sends", async () => {
    const visitor = browser(limited);
    const statuses = [];
    for (let count = 0; count < 6; count += 1) {
      statuses.push((await signUp(visitor, newEmail())).status);
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it("follow the configured proxy header", async () => {
    const proxied = startApp({ rateLimit: true, clientIpHeader: "x-real-ip" });
    await expect(attempts(browser(proxied), ["x-real-ip"])).resolves.toEqual([401, 401, 401, 401]);
    await expect(attempts(browser(proxied), ["x-forwarded-for"])).resolves.toContain(429);
  });
});

// The next three are never concurrent. One measures time, and the others change the clock or the
// console, which belong to every test.
describe("the time an answer takes", () => {
  it("hides whether an address has an account", async () => {
    const slow = startApp({ answerDelay: 400 });
    const mira = await person();
    const timed = async (path: string, body: Record<string, string>) => {
      const start = performance.now();
      await browser(slow).send("POST", "/api/auth/" + path, body);
      return performance.now() - start;
    };
    const times = await Promise.all(
      [mira.email, newEmail()].flatMap((email) =>
        ["sign-up/email", "sign-in/email", "request-password-reset"].map((path) =>
          timed(path, { email, password: "not the password", name: "Mira" }),
        ),
      ),
    );
    // A timer can fire a little early.
    expect(Math.min(...times)).toBeGreaterThan(395);

    // The right password does not wait, or this test would time out.
    const slowest = browser(startApp({ answerDelay: 60_000 }));
    expect((await signIn(slowest, mira.email, PASSWORD)).status).toBe(200);
  });
});

describe("a session", () => {
  it("keeps going while it is used and ends after a week without use", async () => {
    const mira = await person();
    const day = 24 * HOUR;
    await later(6 * day, async () => {
      expect((await mira.call(api.accounts.me, {}, null)).status).toBe(200);
    });
    await later(12 * day, async () => {
      expect((await mira.call(api.accounts.me, {}, null)).headers.getSetCookie()).not.toEqual([]);
    });
    await later(20 * day, async () => {
      expect((await mira.call(api.accounts.me, {}, null)).status).toBe(401);
    });
  });
});

describe("with another clock or console", () => {
  it("a confirmation link fails when it is forged or an hour old", async () => {
    const email = newEmail();
    await signUp(browser(), email);
    const token = await tokenFor(email, VERIFY_PATH);
    expect((await verify(token.slice(0, -4) + "AAAA")).status).toBe(401);
    expect((await later(HOUR + 1000, () => verify(token))).status).toBe(401);
    expect((await signIn(browser(), email, PASSWORD)).status).toBe(403);
  });

  it("a password reset expires after an hour", async () => {
    const mira = await person();
    const token = await requestReset(mira.email);
    const late = await later(HOUR + 1000, () => reset(token));
    expect(late.status).toBe(400);
    expect((await signIn(browser(), mira.email, PASSWORD)).status).toBe(200);
  });

  it("limits cap the emails one person sends, in total and to one address", async () => {
    const owner = await person("Owner", startApp({ rateLimit: true }));
    const workspaceId = await found(owner);
    const invite = async (email: string) => {
      const input = { email, role: "member" } as const;
      return (await outcome(owner.call(endpoints.invite, { workspaceId }, input)))[1];
    };
    const refused = problem(429, "too_many_emails")[1];
    const email = newEmail();
    const first = await owner.ask(endpoints.invite, { workspaceId }, { email, role: "member" });
    for (let count = 1; count < 5; count += 1) {
      await expect(invite(email.toUpperCase())).resolves.toContain(email);
    }
    await expect(invite(email)).resolves.toBe(refused);

    // A refused invitation sends nothing, so it does not count.
    await expect(invite(owner.email)).resolves.toContain("already_member");
    const params = { workspaceId, invitationId: first.id };
    for (let count = 0; count < 5; count += 1) {
      await owner.ask(endpoints.resendInvitation, params, null);
    }
    for (let count = 0; count < 18; count += 1) {
      await expect(invite(newEmail())).resolves.toContain("pending");
    }
    for (let count = 0; count < 2; count += 1) {
      const target = { workspaceId, userId: owner.id };
      await owner.ask(api.accounts.sendPasswordReset, target, null);
    }
    await expect(outcome(owner.call(endpoints.resendInvitation, params, null))).resolves.toEqual(
      problem(429, "too_many_emails"),
    );
    await later(HOUR + 1000, () => owner.ask(endpoints.resendInvitation, params, null));
  });

  it("a password reset looks the same for an unknown address, even when mail fails", async () => {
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
    expect(mailTo(unknown)).toEqual([]);

    await vi.waitFor(() => expect(logged).toHaveBeenCalledOnce());
    const line = JSON.stringify(logged.mock.calls);
    logged.mockRestore();
    expect(line).toContain("Password reset email failed");
    expect(line).not.toContain("reset-password?token=");
    expect(line).not.toContain(secret);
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
