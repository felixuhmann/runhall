import { NO_UPDATE } from "@company/shared";
import type { Objective, Project, WorkUpdate } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, MessageSquareText } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { AuthorFace, ThreadLink } from "@/features/people/parts/author";
import { updatesQuery } from "@/features/projects/api/queries";
import { UpdateDay } from "@/features/projects/components/latest-health";
import { projectPath } from "@/features/projects/model/address";
import { Health } from "@/features/projects/parts/health";
import { useShell } from "@/hooks/use-shell";

function UpdateCard({
  update: { health, by, at, thread, body },
  children,
}: {
  update: WorkUpdate;
  children?: ReactNode;
}) {
  return (
    <Card size="sm">
      <CardContent>
        <div className="grid gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <Health health={health} />
            <AuthorFace by={by} />
            <span className="min-w-0 font-medium wrap-anywhere">{by.name}</span>
            <span className="text-muted-foreground">
              <UpdateDay at={at} />
              {thread ? (
                <>
                  {" · "}
                  <ThreadLink thread={thread} />
                </>
              ) : null}
            </span>
            {children}
          </div>
          <p className="wrap-anywhere whitespace-pre-wrap">{body}</p>
        </div>
      </CardContent>
    </Card>
  );
}

/** The newest update on the first tab, with the way to the others. */
export function LatestUpdate({ project }: { project: Project | Objective }) {
  const { workspace } = useShell();
  const { latest } = project;
  return (
    <section aria-label="Latest update">
      {latest ? (
        <UpdateCard update={latest}>
          <Link
            to={`${projectPath(workspace.id, project)}/updates`}
            className={`ml-auto ${buttonVariants({ variant: "ghost", size: "sm" })}`}
          >
            All updates
            <ChevronRight aria-hidden data-icon="inline-end" />
          </Link>
        </UpdateCard>
      ) : (
        <Health health={undefined} />
      )}
    </section>
  );
}

/** Every update, the newest first. */
export function Updates({ project }: { project: Project | Objective }) {
  const { workspace } = useShell();
  return (
    <Loaded query={useQuery(updatesQuery(workspace.id, project))}>
      {(updates) =>
        updates.length > 0 ? (
          <ol aria-label="Updates" className="grid gap-4">
            {updates.map((update) => (
              <li key={update.id}>
                <UpdateCard update={update} />
              </li>
            ))}
          </ol>
        ) : (
          <EmptyState
            icon={MessageSquareText}
            title={NO_UPDATE}
            body={`An update says in a few words how this ${project.kind} is going.`}
          />
        )
      }
    </Loaded>
  );
}
