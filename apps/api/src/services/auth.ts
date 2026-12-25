import { PASSWORD_LENGTH, personName } from "@company/shared";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { newToken } from "../domain/token.ts";
import type { Database } from "../repositories/database.ts";
import { logFailure } from "./failure-log.ts";
import { admit, signUpsOn } from "./installation.ts";
import { deliver } from "./mail.ts";
import type { Mailer } from "./mail.ts";
import { Problem } from "./problem.ts";

/** The controllers overwrite this header on every request. Rate limits trust nothing else. */
export const CLIENT_ADDRESS_HEADER = "x-runhall-client-address";

const LINK_SECONDS = 60 * 60;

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

export function createAuth(options: {
  database: Database;
  mailer: Mailer;
  baseUrl: string;
  secret: string;
  rateLimit: boolean;
}) {
  const mailResetLink = (email: string, token: string) =>
    deliver(options.mailer, {
      to: email,
      subject: "Reset your Runhall password",
      text:
        "Open this link to choose a new password for Runhall.\n\n" +
        options.baseUrl +
        "/reset-password?token=" +
        token +
        "\n\nIt works once and expires in an hour. Choosing a new password signs you out everywhere.\n" +
        "If you did not expect this, ignore this email.\n",
    });

  const mailConfirmation = (email: string, token: string, next: string | null) =>
    deliver(options.mailer, {
      to: email,
      subject: "Confirm your email for Runhall",
      text:
        "Open this link to confirm your email address, then sign in.\n\n" +
        options.baseUrl +
        "/verify-email?" +
        new URLSearchParams({ token, ...(next && next !== "/" ? { next } : null) }).toString() +
        "\n\nIt expires in an hour.\n" +
        "If you did not create a Runhall account, ignore this email.\n",
    });

  const mailExistingAccount = (email: string) =>
    deliver(options.mailer, {
      to: email,
      subject: "You already have a Runhall account",
      text:
        "Someone tried to create a Runhall account with this address, and it already has one.\n\n" +
        "If it was you, sign in or choose a new password here.\n\n" +
        options.baseUrl +
        "/sign-in\n\nIf it was not you, ignore this email. Nothing has changed.\n",
    });

  const auth = betterAuth({
    baseURL: options.baseUrl,
    trustedOrigins: [options.baseUrl],
    secret: options.secret,
    database: options.database.authAdapter,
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
    logger: {
      log: (level, message) => {
        console[level]("[auth] " + message.replaceAll(/(https?:\/\/[^/\s]+)\S*/gu, "$1"));
      },
    },
    verification: { storeIdentifier: "hashed" },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      // Signing up answers the same for a taken address. Only its inbox learns the difference.
      onExistingUserSignUp: async ({ user }) => {
        inBackground("Existing account", mailExistingAccount(user.email));
      },
      minPasswordLength: PASSWORD_LENGTH.min,
      maxPasswordLength: PASSWORD_LENGTH.max,
      resetPasswordTokenExpiresIn: LINK_SECONDS,
      revokeSessionsOnPasswordReset: true,
      onPasswordReset: async ({ user }) => {
        await options.database.forgetResetLinks(user.id);
        // The link came from their inbox, so using it confirms the address as well.
        if (!user.emailVerified && (await admit(options.database, user.id))) {
          const { internalAdapter } = await context();
          await internalAdapter.updateUser(user.id, { emailVerified: true });
        }
      },
      sendResetPassword: async ({ user, token }) => {
        inBackground("Password reset", mailResetLink(user.email, token));
      },
    },
    emailVerification: {
      expiresIn: LINK_SECONDS,
      // The link never signs anyone in. Whoever registered the address chose the password, and its
      // real owner must not end up working in an account that someone else can open.
      autoSignInAfterVerification: false,
      beforeEmailVerification: async ({ id }) => {
        if (!(await admit(options.database, id))) {
          throw inviteOnly();
        }
      },
      sendVerificationEmail: async ({ user, token, url }) => {
        const next = new URL(url).searchParams.get("callbackURL");
        inBackground("Confirmation", mailConfirmation(user.email, token, next));
      },
    },
    hooks: {
      // Checked before the address is looked up, so a refusal says nothing about the address.
      before: createAuthMiddleware(async ({ path, body }) => {
        if (path === "/sign-up/email") {
          checkedName(body);
          if ((await signUpsOn(options.database)) === "invited") {
            throw inviteOnly();
          }
        }
      }),
    },
    databaseHooks: {
      user: {
        create: { before: async (user) => ({ data: { ...user, ...checkedName(user) } }) },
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

  return {
    handler: auth.handler,
    getSession: auth.api.getSession,

    /**
     * Creates an account whose address is already proven. An unconfirmed account in the way belongs
     * to nobody yet, so this one takes it over. Confirming comes last, so a retry can finish the job.
     */
    createConfirmed: async (person: { name: string; email: string; password: string }) => {
      const { internalAdapter, password } = await context();
      const existing = await internalAdapter.findUserByEmail(person.email);
      if (existing?.user.emailVerified) {
        throw new Problem("already_registered");
      }
      const hash = await password.hash(person.password);
      const { id } =
        existing?.user ??
        (await internalAdapter.createUser(
          {
            name: person.name,
            email: person.email,
            emailVerified: false,
          },
          { method: "email-password" },
        ));
      if (await internalAdapter.findCredentialAccount(id)) {
        await internalAdapter.updatePassword(id, hash);
      } else {
        await internalAdapter.linkAccount({
          userId: id,
          providerId: "credential",
          accountId: id,
          password: hash,
        });
      }
      await internalAdapter.updateUser(id, { name: person.name, emailVerified: true });
    },

    /**
     * Resets a password on someone else's request and reports whether the email went out. Better
     * Auth's own endpoint swallows that failure, so this stores the token the way it does.
     */
    sendPasswordReset: async (user: { id: string; email: string }) => {
      const token = newToken();
      const { internalAdapter } = await auth.$context;
      await internalAdapter.createVerificationValue({
        identifier: "reset-password:" + token,
        value: user.id,
        expiresAt: new Date(Date.now() + LINK_SECONDS * 1000),
      });
      await mailResetLink(user.email, token);
    },
  };
}
