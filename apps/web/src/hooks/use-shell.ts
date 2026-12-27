import type { Me, Workspace } from "@company/shared";
import { createContext, use } from "react";

export const ShellContext = createContext<{ me: Me; workspace: Workspace } | null>(null);

/** Who is here and in which workspace, for the screens and the sidebar beside them. */
export function useShell() {
  const shell = use(ShellContext);
  if (!shell) {
    throw new Error("There is no workspace around this.");
  }
  return shell;
}
