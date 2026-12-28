import { linkedPageIds } from "@company/shared";
import type { PageListItem } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Box, FileText } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Link } from "react-router";
import { Item, ItemContent, ItemMedia, ItemTitle } from "@/components/ui/item";
import { pagePath } from "@/lib/pages";
import { projectPath } from "@/lib/projects";
import { pageQuery, pagesQuery } from "@/lib/queries";

/** Ends a page with the page above it, the pages its text links to and the projects that link to it. */
export function PageRelations({ workspaceId, pageId }: { workspaceId: string; pageId: string }) {
  // The screen around this has just loaded the page.
  const { data: page } = useQuery({ ...pageQuery(workspaceId, pageId), refetchOnMount: false });
  const { data: pages = [] } = useQuery(pagesQuery(workspaceId));
  const named = (ids: Array<string | null | undefined>) =>
    ids.flatMap((id) => pages.find((listed) => listed.id === id) ?? []);
  const parent = named([page?.parentId]);
  const related = named(linkedPageIds(page?.body ?? "").filter((id) => id !== pageId));
  const projects = page?.projects ?? [];
  const toLink = ({ id, title }: PageListItem) => ({ id, title, to: pagePath(workspaceId, id) });
  return parent.length + related.length + projects.length > 0 ? (
    <aside aria-label="Relations" className="grid gap-4 border-t pt-6">
      <Links icon={FileText} label="Parent page" links={parent.map(toLink)} />
      <Links icon={FileText} label="Related pages" links={related.map(toLink)} />
      <Links
        icon={Box}
        label="Projects"
        links={projects.map(({ id, name }) => ({
          id,
          title: name,
          to: projectPath(workspaceId, id),
        }))}
      />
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
