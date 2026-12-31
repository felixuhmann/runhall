import { toolSignInInput } from "@company/shared";
import { z } from "zod";

/** Of one part of a sign-in, whoever sends it. */
export const value = z.string().min(1).max(8192);
const scope = z.string().regex(/^[!-~]{1,256}$/u);
export const scopeList = z.array(scope).max(64);
const registration = z.object({ clientId: value, tokenUrl: value, issuer: value, resource: value });
export type Registration = z.infer<typeof registration>;
const exchange = z.object({
  registration,
  verifier: value,
  redirect: value,
  requireIssuer: z.boolean(),
  scopes: scopeList,
});
const credentials = z.object({
  token: value.nullable(),
  refresh: value.nullable(),
  expires: z.number().nullable(),
  registration: registration.nullable(),
});
export type Credentials = z.infer<typeof credentials>;

/** As they are sealed in an account. The ID recognizes a sign-in that is sent twice. */
export const storedCredentials = credentials.extend({ requestId: z.uuid() });
/** As it is sealed while someone is at the sign-in of another company. */
export const signInAttempt = toolSignInInput.omit({ method: true }).extend({ exchange });
