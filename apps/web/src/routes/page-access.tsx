import { endpoints } from "@company/shared";
import type { Member, Page } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Navigate } from "react-router";
import { ErrorText, Loaded } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { BackLink } from "@/components/layout";
import { AccessFields, accessInput, draftOf } from "@/components/page-access";
import { Button, buttonVariants } from "@/components/ui/button";
import { call } from "@/lib/api";
import { explainPage } from "@/lib/messages";
import { pagePath } from "@/lib/pages";
import { pageQuery, peopleQuery, useChange } from "@/lib/queries";
import { usePage } from "@/routes/page";
import { useShell } from "@/routes/shell";

export function AccessScreen() {
  const { workspace } = useShell();
  const people = useQuery(peopleQuery(workspace.id));
  return (
    <Loaded query={usePage()} workspace={workspace}>
      {(page) => (
        <>
          <BackLink to={pagePath(workspace.id, page.id)}>{page.title}</BackLink>
          <Heading title="Page access" workspace={workspace.name} />
          {page.canManageAccess ? (
            <Loaded query={people}>
              {({ members }) => <AccessForm key={page.id} page={page} members={members} />}
            </Loaded>
          ) : (
            <p className="mt-3 text-muted">
              You cannot change who reads this page. In a team, its creator can, and so can an owner
              or admin who can read it.
            </p>
          )}
        </>
      )}
    </Loaded>
  );
}

function AccessForm({ page, members }: { page: Page; members: Array<Member> }) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const [draft, setDraft] = useState(() => draftOf(page.access));
  const path = pagePath(workspace.id, page.id);
  const change = useChange(workspace.id, async () => {
    const saved = await call(
      endpoints.setPageAccess,
      { workspaceId: workspace.id, pageId: page.id },
      accessInput(draft, members),
    );
    client.setQueryData(pageQuery(workspace.id, page.id).queryKey, saved);
  });
  if (change.isSuccess) {
    return <Navigate to={path} replace />;
  }
  return (
    <form
      className="mt-10"
      onSubmit={(event) => {
        event.preventDefault();
        change.mutate();
      }}
    >
      <AccessFields draft={draft} onChange={setDraft} members={members} />
      {change.error ? <ErrorText>{explainPage(change.error)}</ErrorText> : null}
      <div className="mt-10 flex flex-wrap gap-3">
        <Button type="submit" pending={change.isPending}>
          Save access
        </Button>
        <Link to={path} className={buttonVariants({ variant: "outline" })}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
