import { salesKind } from "@company/shared";
import type { SalesKind } from "@company/shared";
import { Bot, Box, CircleDot, Goal, Inbox, ListTodo, Plus, Settings, Trash2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { agentsPath } from "@/features/agents/model/address";
import { customersPath, salesPath } from "@/features/customers/model/address";
import { customerIcon } from "@/features/customers/parts/icons";
import { followUpsPath, issuesPath } from "@/features/issues/model/address";
import { objectivesPath, projectsPath } from "@/features/projects/model/address";

/** What someone can begin from the search. */
export type New = "page" | SalesKind;
type Command = { label: string; icon: LucideIcon } & ({ to: string } | { makes: New });

const making = (makes: New): Command => ({ label: `New ${makes}`, icon: Plus, makes });

/** The screens to go to and the things to make whose name has these words. */
export function commandsFor(workspaceId: string, words: string): Array<Command> {
  const base = `/w/${workspaceId}`;
  const commands: Array<Command> = [
    { label: "Inbox", icon: Inbox, to: `${base}/inbox` },
    { label: "Issues", icon: CircleDot, to: issuesPath(workspaceId) },
    { label: "Projects", icon: Box, to: projectsPath(workspaceId) },
    { label: "Objectives", icon: Goal, to: objectivesPath(workspaceId) },
    { label: "Sales", icon: customerIcon.deal, to: salesPath(workspaceId) },
    { label: "Companies", icon: customerIcon.company, to: customersPath(workspaceId, "company") },
    { label: "Contacts", icon: customerIcon.contact, to: customersPath(workspaceId, "contact") },
    { label: "Deals", icon: customerIcon.deal, to: customersPath(workspaceId, "deal") },
    { label: "Follow-ups", icon: ListTodo, to: followUpsPath(workspaceId, "all") },
    { label: "Agents", icon: Bot, to: agentsPath(workspaceId) },
    making("page"),
    ...salesKind.options.map(making),
    { label: "Trash", icon: Trash2, to: `${base}/brain/trash` },
    { label: "Settings", icon: Settings, to: `${base}/settings` },
  ];
  const typed = words.trim().toLowerCase();
  return commands.filter(({ label }) => label.toLowerCase().includes(typed));
}
