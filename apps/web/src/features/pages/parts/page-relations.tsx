import { linkedPageIds } from "@company/shared";
import type { CustomerName, PageListItem, ProjectKind, SalesKind } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Box, Building2, FileText, Goal, Handshake } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Link } from "react-router";
import { Item, ItemContent, ItemMedia, ItemTitle } from "@/components/ui/item";
import { customerPath } from "@/features/customers/model/customers";
import { pageQuery, pagesQuery } from "@/features/pages/api/queries";
import { pagePath } from "@/features/pages/model/pages";
import { projectPath } from "@/features/projects/model/projects";

/** Ends a page with the page above it, the pages it links to and what has it as a link or a home. */
export function PageRelations({ workspaceId, pageId }: { workspaceId: string; pageId: string }) {
  // The screen around this has just loaded the page.
  const { data: page } = useQuery({ ...pageQuery(workspaceId, pageId), refetchOnMount: false });
  const { data: pages = [] } = useQuery(pagesQuery(workspaceId));
  const named = (ids: Array<string | null | undefined>) =>
    ids.flatMap((id) => pages.find((listed) => listed.id === id) ?? []);
  const parent = named([page?.parentId]);
  const related = named(linkedPageIds(page?.body ?? "").filter((id) => id !== pageId));
  const projects = page?.projects ?? [];
  const companies = page?.companies ?? [];
  const deals = page?.deals ?? [];
  const toLink = ({ id, title }: PageListItem) => ({ id, title, to: pagePath(workspaceId, id) });
  const toProjects = (wanted: ProjectKind) =>
    projects
      .filter(({ kind }) => kind === wanted)
      .map((project) => ({
        id: project.id,
        title: project.name,
        to: projectPath(workspaceId, project),
      }));
  const toCustomers = (kind: SalesKind, rows: Array<CustomerName>) =>
    rows.map(({ id, name }) => ({ id, title: name, to: customerPath(workspaceId, { kind, id }) }));
  const links = [parent, related, projects, companies, deals];
  return links.some(({ length }) => length > 0) ? (
    <aside aria-label="Relations" className="grid gap-4 border-t pt-6">
      <Links icon={FileText} label="Parent page" links={parent.map(toLink)} />
      <Links icon={FileText} label="Related pages" links={related.map(toLink)} />
      <Links icon={Box} label="Projects" links={toProjects("project")} />
      <Links icon={Goal} label="Objectives" links={toProjects("objective")} />
      <Links icon={Building2} label="Companies" links={toCustomers("company", companies)} />
      <Links icon={Handshake} label="Deals" links={toCustomers("deal", deals)} />
    </aside>
  ) : null;
}

function Links({
  icon: Icon,
  label,
  links,
}: {
  icon: LucideIcon;
  label: string;
  links: Array<{ id: string; title: string; to: string }>;
}) {
  return links.length > 0 ? (
    <section aria-label={label} className="grid gap-2">
      <h2 className="text-sm font-medium text-muted-foreground">{label}</h2>
      {links.map(({ id, title, to }) => (
        <Item key={id} variant="outline" size="xs" render={<Link to={to} />}>
          <ItemMedia variant="icon">
            <Icon aria-hidden />
          </ItemMedia>
          <ItemContent className="min-w-0">
            <ItemTitle className="wrap-anywhere">{title}</ItemTitle>
          </ItemContent>
        </Item>
      ))}
    </section>
  ) : null;
}
