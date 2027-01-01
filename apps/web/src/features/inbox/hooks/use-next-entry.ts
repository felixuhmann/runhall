import type { Inbox } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { inboxQuery, useLatestInbox } from "@/features/inbox/api/queries";
import { emptyInbox, nextPath, pathsOf } from "@/features/inbox/model/inbox";
import { useShell } from "@/hooks/use-shell";

/** Leads from the entry at `path` to the one after it, also when a teammate was faster with either. */
export function useNextEntry(path: string) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const latest = useLatestInbox(workspace.id);
  const { data: inbox = emptyInbox } = useQuery(inboxQuery(workspace.id));
  const [saved, setSaved] = useState(inbox);
  if (inbox !== saved && pathsOf(workspace.id, inbox).includes(path)) {
    setSaved(inbox);
  }
  const nextIn = (current: Inbox) =>
    nextPath(workspace.id, current, path, pathsOf(workspace.id, saved));
  /** For after a change that has reloaded the inbox. */
  const goOn = () => {
    void navigate(nextIn(latest()));
  };
  return {
    next: nextIn(inbox),
    goOn,
    /** The same for news that were read. Something new keeps them in the inbox, and then nothing happens. */
    goOnIfGone: () => {
      if (!pathsOf(workspace.id, latest()).includes(path)) {
        goOn();
      }
    },
  };
}
