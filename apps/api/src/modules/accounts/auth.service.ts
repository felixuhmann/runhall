import { setTimeout as sleep } from "node:timers/promises";
import { PASSWORD_LENGTH, personName } from "@company/shared";
import { betterAuth } from "better-auth";
import type { BetterAuthOptions } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import type { Database } from "../../database/database.ts";
import { logFailure } from "../../platform/failure-log.ts";
import { deliver } from "../../platform/mail.ts";
import type { Mailer } from "../../platform/mail.ts";
import { Problem } from "../../platform/problem.ts";
import { newToken } from "../../platform/token.ts";
import { confirmEmail, existingAccount, finishSignUp, resetPassword } from "./emails.text.tsx";
import { admit, signUpsOn } from "./installation.service.ts";

/** The controllers overwrite this header on every request. Rate limits trust nothing else. */
export const CLIENT_ADDRESS_HEADER = "x-runhall-client-address";

const LINK_SECONDS = 60 * 60;

/** These do more work when an address has an account, so a fixed delay covers the difference. */
const revealing = ["/sign-up/email", "/sign-in/email", "/request-password-reset"];
const revealsAccounts = (path: string) => revealing.some((known) => path.includes(known));

export type Auth = ReturnType<typeof createAuth>;

function checkedName(input: unknown) {
  const parsed = personName.safeParse(input);
  if (!parsed.success) {
    throw new APIError("BAD_REQUEST", {
      error: "invalid",
      message: parsed.error.issues[0]?.message ?? "Enter a name.",
    });
  }
  return parsed.data;
}

const inviteOnly = () =>
  new APIError("FORBIDDEN", { error: "invite_only", message: "Ask for an invitation." });

/** Never awaited. A slow or failing mail server would reveal whether an address has an account. */
function inBackground(what: string, sending: Promise<void>) {
  void sending.catch((error: unknown) => logFailure(what + " email failed", error));
}

interface AuthOptions {
  database: Database;
  mailer: Mailer;
  baseUrl: string;
  secret: string;
  rateLimit: boolean;
  answerDelay?: number | undefined;
}

const logger = {
  log: (level, message) => {
    console[level]("[auth] " + message.replaceAll(/(https?:\/\/[^/\s]+)\S*/gu, "$1"));
  },
} satisfies BetterAuthOptions["logger"];

/** How an address is confirmed. */
const confirming = ({ database, mailer, baseUrl }: AuthOptions) =>
  ({
    expiresIn: LINK_SECONDS,
    // The link never signs anyone in. Whoever registered the address chose the password, and its
    // real owner must not end up working in an account that someone else can open.
    autoSignInAfterVerification: false,
    beforeEmailVerification: async ({ id }) => {
      if (!(await admit(database, id))) {
        throw inviteOnly();
      }
    },
    sendVerificationEmail: async ({ user, token, url: asked }) => {
      const next = new URL(asked).searchParams.get("callbackURL");
      const search = new URLSearchParams({ token, ...(next && next !== "/" ? { next } : null) });
      const url = baseUrl + "/verify-email?" + search.toString();
      inBackground("Confirmation", deliver(mailer, user.email, confirmEmail({ url })));
    },
  }) satisfies BetterAuthOptions["emailVerification"];

/** Checked before the address is looked up, so a refusal says nothing about the address. */
const checkSignUp = (database: Database) =>
  createAuthMiddleware(async ({ path, body }) => {
    if (path !== "/sign-up/email") {
      return undefined;
    }
    const named = checkedName(body);
    if ((await signUpsOn(database)) === "invited") {
      throw inviteOnly();
    }
    // The answer repeats the name, and must not show whether an account was stored under it.
    return { context: { body: named } };
  });

export function createAuth(options: AuthOptions) {
  const { baseUrl, mailer, answerDelay = 500 } = options;
  const resetUrl = (token: string) => baseUrl + "/reset-password?token=" + token;

  /** Whoever signed up first may not own the inbox, so its owner chooses the password that counts. */
  const mailExistingAccount = async (user: {
    id: string;
    email: string;
    emailVerified: boolean;
  }) => {
    const email = user.emailVerified
      ? existingAccount({ url: baseUrl + "/sign-in" })
      : finishSignUp({ url: await newResetLink(user.id) });
    await deliver(mailer, user.email, email);
  };

  const auth = betterAuth({
    baseURL: options.baseUrl,
    trustedOrigins: [options.baseUrl],
    secret: options.secret,
    database: options.database.accounts.authAdapter,
    advanced: {
      database: { generateId: "uuid" },
      ipAddress: { ipAddressHeaders: [CLIENT_ADDRESS_HEADER] },
      // Better Auth turns the origin check off under a test runner unless this is explicit.
      disableOriginCheck: false,
    },
    rateLimit: {
      enabled: options.rateLimit,
      // Every sign-up sends an email, so it gets a limit close to the one on reset links.
      customRules: { "/sign-up/email": { window: 60, max: 5 } },
    },
    // Unexpected errors reach the app's own handler, which logs them without their message.
    onAPIError: { throw: true },
    logger,
    verification: { storeIdentifier: "hashed" },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      // Signing up answers the same for a taken address. Only its inbox learns the difference.
      onExistingUserSignUp: async ({ user }) => {
        inBackground("Existing account", mailExistingAccount(user));
      },
      minPasswordLength: PASSWORD_LENGTH.min,
      maxPasswordLength: PASSWORD_LENGTH.max,
      resetPasswordTokenExpiresIn: LINK_SECONDS,
      revokeSessionsOnPasswordReset: true,
      onPasswordReset: async ({ user }) => {
        await options.database.accounts.forgetResetLinks(user.id);
        // The link came from their inbox, so using it confirms the address as well.
        if (!user.emailVerified && (await admit(options.database, user.id))) {
          const { internalAdapter } = await context();
          await internalAdapter.updateUser(user.id, { emailVerified: true });
        }
      },
      sendResetPassword: async ({ user, token }) => {
        const email = resetPassword({ url: resetUrl(token) });
        inBackground("Password reset", deliver(mailer, user.email, email));
      },
    },
    emailVerification: confirming(options),
    hooks: { before: checkSignUp(options.database) },
    databaseHooks: {
      user: {
        update: {
          before: async (user) =>
            user.name === undefined ? undefined : { data: { ...user, ...checkedName(user) } },
        },
      },
    },
  });

  // Declared as a function because the options above use it.
  function context() {
    return auth.$context;
  }

  /** Better Auth's own endpoint hides a failed email, so this stores the token the way it does. */
  async function newResetLink(userId: string) {
    const token = newToken();
    const { internalAdapter } = await context();
    await internalAdapter.createVerificationValue({
      identifier: "reset-password:" + token,
      value: userId,
      expiresAt: new Date(Date.now() + LINK_SECONDS * 1000),
    });
    return resetUrl(token);
  }

  return {
    handler: async (request: Request) => {
      const { pathname } = new URL(request.url);
      const earliest = sleep(revealsAccounts(pathname) ? answerDelay : 0);
      const response = await auth.handler(request);
      if (!(response.ok && pathname.includes("/sign-in/email"))) {
        await earliest;
      }
      return response;
    },
    getSession: auth.api.getSession,

    /** Creates an account whose address is already proven. */
    createConfirmed: async (person: { name: string; email: string; password: string }) => {
      const { password } = await context();
      const hashed = { ...person, password: await password.hash(person.password) };
      if (!(await options.database.accounts.createConfirmedUser(hashed))) {
        throw new Problem("already_registered");
      }
    },

    /** Resets a password on someone else's request and reports whether the email went out. */
    sendPasswordReset: async (user: { id: string; email: string }) => {
      await deliver(mailer, user.email, resetPassword({ url: await newResetLink(user.id) }));
    },
  };
}
