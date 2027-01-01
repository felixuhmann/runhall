import type { Inbox as Entries } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { inboxQuery } from "@/features/inbox/api/queries";
import { nextPath, pathsOf } from "@/features/inbox/model/inbox";
import { useShell } from "@/hooks/use-shell";

export const nothing: Entries = { waiting: [], news: [], routines: [], issues: [], sales: [] };

/** Leads from the entry at `path` to the one after it, also when a teammate was faster with either. */
export function useNext(path: string) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const navigate = useNavigate();
  const query = inboxQuery(workspace.id);
  const { data: inbox = nothing } = useQuery(query);
  const [saved, setSaved] = useState(inbox);
  if (inbox !== saved && pathsOf(workspace.id, inbox).includes(path)) {
    setSaved(inbox);
  }
  const nextIn = (current: Entries) =>
    nextPath(workspace.id, current, path, pathsOf(workspace.id, saved));
  return {
    next: nextIn(inbox),
    /** For after a change that has reloaded the inbox. */
    goOn: () => {
      void navigate(nextIn(client.getQueryData(query.queryKey) ?? nothing));
    },
  };
}
