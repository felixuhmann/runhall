import type { ProjectRef, SalesRef, TrashItem } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { agentsQuery } from "@/features/agents/api/queries";
import { OpenLink } from "@/features/chat/components/messages/work/opens";
import { conversationPath } from "@/features/chat/model/address";
import { customerPath, importPath } from "@/features/customers/model/address";
import { issuePath } from "@/features/issues/model/address";
import { projectPath } from "@/features/projects/model/address";
import { useShell } from "@/hooks/use-shell";

/** What it read or wrote stays here for everyone, also without the roles of the other agent. */
export function ThreadLink({ id, agentId }: { id: string; agentId: string }) {
  const { workspace } = useShell();
  const { data: agents } = useQuery(agentsQuery(workspace.id));
  return agents && !agents.some((it) => it.id === agentId && it.canUse) ? (
    <p className="mb-3">You cannot open it</p>
  ) : (
    <OpenLink to={conversationPath(workspace.id, agentId, id)}>Open the thread</OpenLink>
  );
}

export function IssueLink({ number, title }: { number: number; title: string }) {
  const { workspace } = useShell();
  return <OpenLink to={issuePath(workspace.id, number)}>Open {title}</OpenLink>;
}

export function ProjectLink(project: ProjectRef) {
  const { workspace } = useShell();
  const { name } = project;
  return <OpenLink to={projectPath(workspace.id, project)}>Open {name}</OpenLink>;
}

export function CustomerLink(customer: SalesRef) {
  const { workspace } = useShell();
  const { name } = customer;
  return <OpenLink to={customerPath(workspace.id, customer)}>Open {name}</OpenLink>;
}

export function ImportLink({ importId }: { importId: string }) {
  const { workspace } = useShell();
  return <OpenLink to={importPath(workspace.id, importId)}>Open the import</OpenLink>;
}

export function ItemLink({ item }: { item: TrashItem }) {
  switch (item.kind) {
    case "issue":
      return <IssueLink {...item} />;
    case "project":
    case "objective":
      return <ProjectLink {...item} />;
    case "company":
    case "contact":
    case "deal":
      return <CustomerLink {...item} />;
  }
}
