import { PASSWORD_LENGTH, personName } from "@company/shared";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { newToken } from "../domain/token.ts";
import type { Database } from "../repositories/database.ts";
import { logFailure } from "./failure-log.ts";
import { deliver } from "./mail.ts";
import type { Mailer } from "./mail.ts";

/** The controllers overwrite this header on every request. Rate limits trust nothing else. */
export const CLIENT_ADDRESS_HEADER = "x-runhall-client-address";

const RESET_SECONDS = 60 * 60;

export type Auth = ReturnType<typeof createAuth>;

function checkedName(name: string) {
  const parsed = personName.safeParse({ name });
  if (!parsed.success) {
    throw new APIError("BAD_REQUEST", {
      error: "invalid",
      message: parsed.error.issues[0]?.message ?? "Enter a name.",
    });
  }
  return parsed.data;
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
    rateLimit: { enabled: options.rateLimit },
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
      autoSignIn: true,
      minPasswordLength: PASSWORD_LENGTH.min,
      maxPasswordLength: PASSWORD_LENGTH.max,
      resetPasswordTokenExpiresIn: RESET_SECONDS,
      revokeSessionsOnPasswordReset: true,
      onPasswordReset: async ({ user }) => {
        await options.database.forgetResetLinks(user.id);
      },
      // Not awaited. A slow or failing mail server would otherwise reveal that the address exists.
      sendResetPassword: async ({ user, token }) => {
        void mailResetLink(user.email, token).catch((error: unknown) =>
          logFailure("Password reset email failed", error),
        );
      },
    },
    databaseHooks: {
      user: {
        create: { before: async (user) => ({ data: { ...user, ...checkedName(user.name) } }) },
        update: {
          before: async (user) =>
            user.name === undefined ? undefined : { data: { ...user, ...checkedName(user.name) } },
        },
      },
    },
  });

  return {
    handler: auth.handler,
    getSession: auth.api.getSession,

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
        expiresAt: new Date(Date.now() + RESET_SECONDS * 1000),
      });
      await mailResetLink(user.email, token);
    },
  };
}
