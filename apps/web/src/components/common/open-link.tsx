import type { CustomerName, ProjectName } from "@company/shared";
import { ArrowUpRight } from "lucide-react";
import { LinkButton } from "@/components/common/buttons";
import { useShell } from "@/hooks/use-shell";
import { customerPath } from "@/features/customers/model/customers";
import { dealPath } from "@/features/deals/model/deals";
import { projectPath } from "@/features/projects/model/projects";

const Open = ({ name, to }: { name: string; to: string }) => (
  <LinkButton icon={ArrowUpRight} variant="ghost" size="icon-sm" title={`Open ${name}`} to={to}>
    <span className="sr-only">Open {name}</span>
  </LinkButton>
);

/** Stands beside the picker of a company, whose name opens the menu. */
export function OpenCompany({ company: { id, name } }: { company: CustomerName }) {
  const { workspace } = useShell();
  return <Open name={name} to={customerPath(workspace.id, { kind: "company", id })} />;
}

export function OpenDeal({ deal: { id, name } }: { deal: CustomerName }) {
  const { workspace } = useShell();
  return <Open name={name} to={dealPath(workspace.id, id)} />;
}

export function OpenProject({ project: { id, name } }: { project: ProjectName }) {
  const { workspace } = useShell();
  return <Open name={name} to={projectPath(workspace.id, { kind: "project", id })} />;
}
