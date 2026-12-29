import { todayIn } from "@company/shared";
import type { Me, Workspace } from "@company/shared";
import { createContext, use, useState } from "react";

export const ShellContext = createContext<{ me: Me; workspace: Workspace } | null>(null);

/** Who is here and in which workspace, for the screens and the sidebar beside them. */
export function useShell() {
  const shell = use(ShellContext);
  if (!shell) {
    throw new Error("There is no workspace around this.");
  }
  return shell;
}

/** The day it is where the workspace is. */
export function useToday() {
  const [now] = useState(() => new Date());
  return todayIn(useShell().workspace.timeZone, now);
}
