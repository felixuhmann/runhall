import type { SignUps } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import type { Database } from "../../database/database.ts";
import { Problem } from "../../platform/problem.ts";

export async function signUpsOn(database: Database): Promise<SignUps> {
  const installation = await database.installation.find();
  if (!installation) {
    return "first";
  }
  return installation.openSignUps ? "open" : "invited";
}

/**
 * Decides whether an account that signed up without an invitation may be used, at the moment its
 * address is confirmed. The first one through claims the installation. Claiming at sign-up instead
 * would let a mistyped address lock everyone out.
 */
export async function admit(database: Database, userId: string): Promise<boolean> {
  await database.installation.claim(userId);
  const installation = await database.installation.find();
  return installation?.adminId === userId || installation?.openSignUps === true;
}

export async function editInstallation(
  { database }: Runtime,
  actor: Actor,
  input: { openSignUps: boolean },
): Promise<{ openSignUps: boolean }> {
  if (!(await database.installation.setOpenSignUps(actor.id, input.openSignUps))) {
    throw new Problem("forbidden");
  }
  return input;
}
