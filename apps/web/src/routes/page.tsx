import { endpoints } from "@company/shared";
import type { Page } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, FileText } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router";
import { Confirm } from "@/components/confirm";
import { Loaded } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { Markdown } from "@/components/markdown";
import { buttonVariants } from "@/components/ui/button";
import { call } from "@/lib/api";
import { describeReaders, formatInstant } from "@/lib/messages";
import { pagePath, pagesAbove } from "@/lib/pages";
import { pageQuery, pagesQuery, useChange } from "@/lib/queries";
import { useShell } from "@/routes/shell";

/** Loads the page that the URL names. */
export function usePage() {
  const { workspace } = useShell();
  const { pageId = "" } = useParams();
  return useQuery(pageQuery(workspace.id, pageId));
}

export function PageScreen() {
  const { workspace } = useShell();
  return (
    <Loaded query={usePage()} workspace={workspace}>
      {(page) => <PageView key={page.id} page={page} />}
    </Loaded>
  );
}

function PageView({ page }: { page: Page }) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const { data: pages = [] } = useQuery(pagesQuery(workspace.id));
  const trash = useChange(workspace.id, () =>
    call(endpoints.trashPage, { workspaceId: workspace.id, pageId: page.id }, null),
  );
  const path = pagePath(workspace.id, page.id);
  const below = pages.filter(({ parentId }) => parentId === page.id);
  return (
    <>
      <div className="mb-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <Breadcrumb page={page} />
        <div className="flex flex-wrap items-center gap-3">
          <Link to={`${path}/edit`} className={buttonVariants()}>
            Edit
          </Link>
          {page.canManageAccess ? (
            <Link to={`${path}/access`} className={buttonVariants({ variant: "outline" })}>
              Access
            </Link>
          ) : null}
          <Link to={`${path}/history`} className={buttonVariants({ variant: "outline" })}>
            History
          </Link>
          {page.id === workspace.id ? null : (
            <Confirm
              trigger="Move to Trash"
              title={`Move ${page.title} to Trash?`}
              body="It leaves the page list and search right away. You can restore it for 30 days. Pages below it stay."
              action="Move to Trash"
              mutation={trash}
              onDone={() => void navigate(`/w/${workspace.id}/brain/trash`, { replace: true })}
            />
          )}
        </div>
      </div>
      <Heading title={page.title} workspace={workspace.name} />
      <p className="mt-3 mb-10 text-sm text-muted wrap-anywhere">
        {describeReaders(page.access, workspace)} · Edited by {page.lastEdit.by},{" "}
        {formatInstant(page.lastEdit.at)}
      </p>
      <PageBody text={page.body} />
      {below.length > 0 ? (
        <section className="mt-14">
          <h2 className="text-heading">Pages below this one</h2>
          <ul className="mt-3">
            {below.map(({ id, title }) => (
              <li key={id}>
                <Link
                  to={pagePath(workspace.id, id)}
                  className="flex items-center gap-4 border-b border-border py-5 text-accent hover:bg-panel"
                >
                  <FileText aria-hidden className="size-4 shrink-0" />
                  <span className="min-w-0 grow font-semibold wrap-anywhere">{title}</span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

export function PageBody({ text }: { text: string }) {
  const { workspace } = useShell();
  return text.trim() ? (
    <Markdown workspaceId={workspace.id} text={text} />
  ) : (
    <p className="text-muted">This page is empty.</p>
  );
}

function Breadcrumb({ page }: { page: Page }) {
  const { workspace } = useShell();
  const { data: pages = [] } = useQuery(pagesQuery(workspace.id));
  const above = pagesAbove(pages, page.parentId);
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex flex-wrap gap-x-2 text-nav text-muted">
        <li className="wrap-anywhere">{workspace.name}</li>
        {above.map(({ id, title }) => (
          <li key={id} className="wrap-anywhere">
            <span aria-hidden>/ </span>
            <Link to={pagePath(workspace.id, id)} className="rounded-sm hover:text-foreground">
              {title}
            </Link>
          </li>
        ))}
        <li aria-current="page" className="text-foreground wrap-anywhere">
          <span aria-hidden>/ </span>
          {page.title}
        </li>
      </ol>
    </nav>
  );
}
