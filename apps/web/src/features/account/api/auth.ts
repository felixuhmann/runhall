import { z } from "zod";
import { send } from "@/lib/api/call";

/** Better Auth's own endpoints, which use the session cookie and sit outside the contract. */
export async function callAuth(
  path:
    | "sign-up/email"
    | "request-password-reset"
    | "reset-password"
    | "send-verification-email"
    | "sign-out",
  body: Record<string, string>,
): Promise<void> {
  await send("POST", `/api/auth/${path}`, body, z.unknown());
}

const signedIn = z.object({ user: z.object({ id: z.string() }) });

/** Returns the ID of the account the session now belongs to. */
export async function signIn(input: { email: string; password: string }): Promise<string> {
  const { user } = await send("POST", "/api/auth/sign-in/email", input, signedIn);
  return user.id;
}

/** Works again when repeated, until the link expires. */
export async function verifyEmail(token: string): Promise<true> {
  const search = new URLSearchParams({ token });
  await send("GET", `/api/auth/verify-email?${search.toString()}`, null, z.unknown());
  return true;
}
