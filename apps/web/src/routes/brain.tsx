import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  FileText,
  Lock,
  MessageCircleQuestion,
  Plus,
  Search as SearchIcon,
  Trash2,
} from "lucide-react";
import { parseAsString, useQueryState } from "nuqs";
import { useEffect, useState } from "react";
import {
  createSearchParams,
  Link,
  Navigate,
  NavLink,
  useLocation,
  useMatch,
  useNavigate,
} from "react-router";
import { ErrorText } from "@/components/feedback";
import { Button } from "@/components/ui/button";
import { askPath } from "@/lib/ask";
import { explain } from "@/lib/messages";
import { newPagePath, pagePath, pageTree } from "@/lib/pages";
import type { PageNode } from "@/lib/pages";
import { pagesQuery } from "@/lib/queries";
import { Screen, useShell } from "@/routes/shell";

export function Home() {
  const { workspace } = useShell();
  return <Navigate to={pagePath(workspace.id, workspace.id)} replace />;
}

/** The pages of a workspace beside whichever one is open. */
export function Brain() {
  const { workspace } = useShell();
  const client = useQueryClient();
  const { pathname } = useLocation();
  const pages = useQuery(pagesQuery(workspace.id));
  const [openAt, setOpenAt] = useState("");
  const isOpen = openAt === pathname;

  // Each move checks which pages this person can still read.
  useEffect(() => {
    void client.invalidateQueries({ queryKey: pagesQuery(workspace.id).queryKey });
  }, [client, workspace.id, pathname]);

  const openPage = useMatch("/w/:workspaceId/brain/:pageId/*")?.params.pageId;
  const parent = pages.data?.find(({ id }) => id === openPage)?.id ?? workspace.id;
  const tree = pageTree(pages.data ?? [], workspace.id);
  const base = `/w/${workspace.id}/brain`;
  return (
    <div className="min-w-0 grow lg:flex">
      <aside className="border-b border-border px-4 py-3 lg:sticky lg:top-0 lg:h-dvh lg:w-64 lg:shrink-0 lg:overflow-y-auto lg:border-r lg:border-b-0 lg:py-6">
        <NavLink to={askPath(workspace.id)} end className={row}>
          <MessageCircleQuestion aria-hidden className="size-4 shrink-0" />
          Ask
        </NavLink>
        <SearchForm base={base} />
        <div className="mt-2 lg:hidden">
          <Button
            variant="outline"
            aria-expanded={isOpen}
            aria-controls="brain-pages"
            onClick={() => {
              setOpenAt(isOpen ? "" : pathname);
            }}
          >
            Pages
            <ChevronDown aria-hidden className="size-4" />
          </Button>
        </div>
        <nav
          id="brain-pages"
          aria-label="Pages"
          className={isOpen ? "mt-3 lg:mt-6" : "hidden lg:mt-6 lg:block"}
        >
          {pages.error && !pages.data ? <ErrorText>{explain(pages.error)}</ErrorText> : null}
          <PageList nodes={tree} />
          <ul className="mt-4 border-t border-border pt-4">
            <li>
              <Link to={newPagePath(workspace.id, parent)} className={row}>
                <Plus aria-hidden className="size-4 shrink-0" />
                New page
              </Link>
            </li>
            <li>
              <NavLink to={`${base}/trash`} className={row}>
                <Trash2 aria-hidden className="size-4 shrink-0" />
                Trash
              </NavLink>
            </li>
          </ul>
        </nav>
      </aside>
      <Screen />
    </div>
  );
}

const row =
  "flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 text-nav text-secondary hover:bg-selected aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent";

/** Deeper levels stop indenting, so a long chain of pages keeps its titles readable. */
const INDENTED_LEVELS = 6;

function PageList({ nodes, level = 0 }: { nodes: Array<PageNode>; level?: number }) {
  const { workspace } = useShell();
  return (
    <ul className={level > 0 && level < INDENTED_LEVELS ? "ml-3" : undefined}>
      {nodes.map(({ id, title, restricted, children }) => (
        <li key={id}>
          <NavLink to={pagePath(workspace.id, id)} className={row}>
            <FileText aria-hidden className="size-4 shrink-0" />
            <span className="min-w-0 truncate" title={title}>
              {title}
            </span>
            {restricted ? (
              <>
                <Lock aria-hidden className="size-3.5 shrink-0" />
                <span className="sr-only">Selected readers only</span>
              </>
            ) : null}
          </NavLink>
          {children.length > 0 ? <PageList nodes={children} level={level + 1} /> : null}
        </li>
      ))}
    </ul>
  );
}

function SearchForm({ base }: { base: string }) {
  const navigate = useNavigate();
  const [query] = useQueryState("q", parseAsString.withDefault(""));
  return (
    <form
      role="search"
      className="relative mt-2"
      onSubmit={(event) => {
        event.preventDefault();
        const q = new FormData(event.currentTarget).get("q");
        void navigate({
          pathname: `${base}/search`,
          search: createSearchParams({ q: typeof q === "string" ? q : "" }).toString(),
        });
      }}
    >
      <SearchIcon
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
      />
      <input
        key={query}
        name="q"
        type="search"
        aria-label="Search pages"
        placeholder="Search pages"
        maxLength={200}
        defaultValue={query}
        className="h-10 w-full rounded-lg border border-border bg-background pr-3 pl-9 text-nav"
      />
    </form>
  );
}
