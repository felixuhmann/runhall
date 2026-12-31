import type { MacCall } from "@company/shared";
import type { z } from "zod";
import type { cardOf } from "../runs/requests.schemas.ts";

type Named = Pick<z.infer<typeof cardOf>, "step" | "call">;
const nameOf = ({ step, call }: Named) => `call ${call} in step ${step}`;

export const macWaiting = (card: Named, folder: string | null) =>
  `Waiting for the person. Nothing was done yet. A card shows exactly this call, as ${nameOf(card)}${
    folder === null ? "" : `, in ${folder}`
  }. Do what does not depend on it, say in your answer what is waiting, and end. If they allow it, Runhall tells you, and then you make exactly this call again.`;
export const macDecided = (card: Named) =>
  `This is the same as ${nameOf(card)}, and the person did not allow that one while you wrote this. Nothing was done.`;
export const MAC_UNKNOWN =
  "The computer was lost before it said what came of this call. It may have been done, so Runhall does not make it again. Look for its effect first.";
export const MAC_STOPPED = "Someone pressed Stop while this ran. A part of it may have been done.";
export const MAC_NOT_TOLD =
  "The computer was lost before it heard that this is allowed. Nothing was done. Make exactly this call again.";
export const FILE_CHANGED =
  "The file changed after you allowed this, so nothing was done. A new card asks again.";
export const NOT_REPEATED =
  "It was allowed, but the agent did not make the call again. Nothing was done. A new call asks again.";

/**
 * Someone allowed a call. The coding tool ended its turn meanwhile, so it has to make it again. A model
 * that does not run on the device cannot.
 */
export const macAllowed = (
  card: Named,
  who: string | undefined,
  { tool, input, isMasked, isCut }: MacCall,
  onDevice: boolean,
) => {
  const allowed = `Note from Runhall, not from a person: ${who} allowed ${nameOf(card)} (${tool}). Nothing was done yet.`;
  return onDevice
    ? `${allowed} Make exactly this call again now, before anything else. ${tool === "exec_command" ? "Use the same workdir and permissions." : "If it was in another folder than that of the thread, go there first, with nothing but cd."} A different call or folder asks again.\n${JSON.stringify(input)}${
        isMasked || isCut ? "\nParts are left out here. Write them as you did before." : ""
      }`
    : allowed;
};
