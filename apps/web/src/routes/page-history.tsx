import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { Link, useParams } from "react-router";
import { Loaded } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { BackLink } from "@/components/layout";
import { formatInstant } from "@/lib/messages";
import { pagePath } from "@/lib/pages";
import { revisionQuery, revisionsQuery } from "@/lib/queries";
import { PageBody, usePage } from "@/routes/page";
import { useShell } from "@/routes/shell";

export function History() {
  const { workspace } = useShell();
  const { pageId = "" } = useParams();
  const path = pagePath(workspace.id, pageId);
  return (
    <Loaded query={useQuery(revisionsQuery(workspace.id, pageId))} workspace={workspace}>
      {(revisions) => (
        <>
          <BackLink to={path}>{revisions[0]?.title ?? "Page"}</BackLink>
          <Heading title="History" workspace={workspace.name} />
          <p className="mt-3 text-muted">Every save keeps the version before it.</p>
          <ol className="mt-10 border-t border-border">
            {revisions.map(({ number, title, by, at }, index) => (
              <li key={number} className="relative border-b border-border py-5 hover:bg-panel">
                <span className="flex items-center gap-4">
                  <span className="min-w-0 grow">
                    <Link
                      to={index === 0 ? path : `${path}/history/${number}`}
                      className="rounded-sm text-heading after:absolute after:inset-0"
                    >
                      Version {number}
                    </Link>
                    {index === 0 ? <span className="ml-2 text-sm text-accent">Current</span> : null}
                    <span className="mt-0.5 block text-nav text-muted wrap-anywhere">
                      {title} · {by}, {formatInstant(at)}
                    </span>
                  </span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-muted" />
                </span>
              </li>
            ))}
          </ol>
        </>
      )}
    </Loaded>
  );
}

export function OldRevision() {
  const { workspace } = useShell();
  const { pageId = "", revision = "" } = useParams();
  const path = pagePath(workspace.id, pageId);
  const page = usePage();
  const query = useQuery(revisionQuery(workspace.id, pageId, revision));
  return (
    <Loaded query={page} workspace={workspace}>
      {(current) => (
        <Loaded query={query} workspace={workspace}>
          {({ number, title, body, by, at }) => (
            <>
              <BackLink to={`${path}/history`}>History</BackLink>
              <p className="mb-8 rounded-lg bg-accent-faint px-4 py-3 text-nav wrap-anywhere">
                {number === current.revision
                  ? "This is the current version."
                  : `This is version ${number}, not the current one.`}{" "}
                Saved by {by}, {formatInstant(at)}.{" "}
                <Link to={path} className="rounded-sm text-accent underline underline-offset-4">
                  Open the current page
                </Link>
              </p>
              <Heading title={title} workspace={workspace.name} />
              <div className="mt-10">
                <PageBody text={body} />
              </div>
            </>
          )}
        </Loaded>
      )}
    </Loaded>
  );
}
