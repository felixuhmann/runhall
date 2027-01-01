import type { Agent, AgentRoles } from "@company/shared";
import { useState } from "react";
import { isSameRoles, NO_ROLES } from "@/features/agents/model/roles";

interface Choice {
  /** The roles as they were when someone chose. */
  on: AgentRoles;
  roles: AgentRoles;
}

/** What someone chooses for a public agent, over the roles that it has now. */
export function useRolesDraft({ access }: Agent) {
  const saved = access.kind === "public" ? access : NO_ROLES;
  const [written, setWritten] = useState<Choice | null>(null);
  /**
   * What the question about opening the agent to everyone was asked for. Once the saved roles are
   * others, the question is gone, and someone has to choose Save over it first.
   */
  const [asked, setAsked] = useState<Choice | null>(null);
  const edit = written && !isSameRoles(written.roles, saved) ? written : null;
  const asking = asked?.on === saved ? asked : null;
  const roles = edit?.roles ?? saved;
  const { reads, edits } = asking?.roles ?? roles;
  return {
    saved,
    roles,
    isUnsaved: edit !== null,
    /** Someone else changed the roles on screen. */
    isBehind: edit !== null && !isSameRoles(edit.on, saved),
    isAsking: asking !== null,
    opensToAll: saved.reads.length > 0 && roles.reads.length === 0,
    /** Naming what is there now is how someone saves over the choice of another editor. */
    toSave: { reads, edits, base: asking?.on ?? saved },
    write: (next: AgentRoles) => {
      setWritten({ on: edit?.on ?? saved, roles: next });
    },
    forget: () => {
      setWritten(null);
    },
    ask: () => {
      setAsked({ on: saved, roles });
    },
    stopAsking: () => {
      setAsked(null);
    },
  };
}
