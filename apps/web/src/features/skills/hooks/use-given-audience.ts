import type { Audience } from "@company/shared";
import { useSearchParams } from "react-router";
import { z } from "zod";

/**
 * Whom it is for, when someone came from an agent or from a plugin to update. The address keeps it,
 * also after a reload.
 */
export function useGivenAudience(): Audience | null {
  const [params] = useSearchParams();
  const given = params.get("for");
  const kind = z.enum(["team", "mine"]).safeParse(given).data;
  const agentId = z.uuid().safeParse(given).data;
  if (kind) {
    return { kind };
  }
  return agentId ? { kind: "agent", agentId } : null;
}
