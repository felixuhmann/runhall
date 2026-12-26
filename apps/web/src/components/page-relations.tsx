import { linkedPageIds } from "@company/shared";
import type { PageListItem } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { Link } from "react-router";
import { Item, ItemContent, ItemMedia, ItemTitle } from "@/components/ui/item";
import { pagePath } from "@/lib/pages";
import { pageQuery, pagesQuery } from "@/lib/queries";

/** Ends a page with the page above it and the pages its text links to. Leaves out hidden ones. */
export function PageRelations({ workspaceId, pageId }: { workspaceId: string; pageId: string }) {
  // The screen around this has just loaded the page.
  const { data: page } = useQuery({ ...pageQuery(workspaceId, pageId), refetchOnMount: false });
  const { data: pages = [] } = useQuery(pagesQuery(workspaceId));
  const named = (ids: Array<string | null | undefined>) =>
    ids.flatMap((id) => pages.find((listed) => listed.id === id) ?? []);
  const parent = named([page?.parentId]);
  const related = named(linkedPageIds(page?.body ?? "").filter((id) => id !== pageId));
  return parent.length + related.length > 0 ? (
    <aside aria-label="Relations" className="grid gap-4 border-t pt-6">
      <PageLinks workspaceId={workspaceId} label="Parent page" pages={parent} />
      <PageLinks workspaceId={workspaceId} label="Related pages" pages={related} />
    </aside>
  ) : null;
}

function PageLinks({
  workspaceId,
  label,
  pages,
}: {
  workspaceId: string;
  label: string;
  pages: Array<PageListItem>;
}) {
  return pages.length > 0 ? (
    <section aria-label={label} className="grid gap-2">
      <h2 className="text-sm font-medium text-muted-foreground">{label}</h2>
      {pages.map(({ id, title }) => (
        <Item key={id} variant="outline" size="xs" render={<Link to={pagePath(workspaceId, id)} />}>
          <ItemMedia variant="icon">
            <FileText aria-hidden />
          </ItemMedia>
          <ItemContent className="min-w-0">
            <ItemTitle className="wrap-anywhere">{title}</ItemTitle>
          </ItemContent>
        </Item>
      ))}
    </section>
  ) : null;
}
