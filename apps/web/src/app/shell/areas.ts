import type { Me, Workspace } from "@company/shared";
import { BookOpen, Bot, Box, CircleDot, Handshake, Inbox, Plug, Settings } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import { matchPath } from "react-router";
import { AgentsPanel } from "@/app/shell/agents-panel";
import { BrainPanel } from "@/app/shell/brain-panel";
import { ConnectionsPanel } from "@/app/shell/connections-panel";
import { SalesPanel } from "@/app/shell/sales-panel";
import { SettingsPanel } from "@/app/shell/settings-panel";
import { InboxPanel } from "@/features/inbox/components/inbox-panel";
import { IssuesPanel } from "@/features/issues/components/issues-panel";
import { ProjectsPanel } from "@/features/projects/components/projects-panel";

interface Area {
  /** Also the first part of its addresses in the workspace. */
  id: string;
  title: string;
  icon: LucideIcon;
  /** What stands next to the rail while the area is open. */
  Panel: ComponentType<{ me: Me; workspace: Workspace; onSearch: () => void }>;
}

const inbox: Area = { id: "inbox", title: "Inbox", icon: Inbox, Panel: InboxPanel };

export const areas: Array<Area> = [
  inbox,
  { id: "issues", title: "Issues", icon: CircleDot, Panel: IssuesPanel },
  { id: "projects", title: "Projects", icon: Box, Panel: ProjectsPanel },
  { id: "sales", title: "Sales", icon: Handshake, Panel: SalesPanel },
  { id: "brain", title: "Company brain", icon: BookOpen, Panel: BrainPanel },
  { id: "agents", title: "Agents", icon: Bot, Panel: AgentsPanel },
  { id: "connections", title: "Connections", icon: Plug, Panel: ConnectionsPanel },
  { id: "settings", title: "Settings", icon: Settings, Panel: SettingsPanel },
];

/** The area of an address. The welcome screen is in none and shows the inbox beside it. */
export const areaAt = (base: string, pathname: string) =>
  areas.find(({ id }) => matchPath({ path: `${base}/${id}`, end: false }, pathname)) ?? inbox;
