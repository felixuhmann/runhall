import { endpoints } from "@company/shared";
import type { Member, Page } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Navigate } from "react-router";
import { ErrorText, Loaded } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { BackLink } from "@/components/layout";
import { AccessFields, accessInput, draftOf, inputOf, letsMoreIn } from "@/components/page-access";
import { Button, buttonVariants } from "@/components/ui/button";
import { call, codeOf } from "@/lib/api";
import { describeReaders, explainPage } from "@/lib/messages";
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
  /** What the choice below started from. The page itself may load again underneath it. */
  const [base, setBase] = useState(page.access);
  const [draft, setDraft] = useState(() => draftOf(base));
  const path = pagePath(workspace.id, page.id);
  const access = accessInput(draft, members);
  const change = useChange(workspace.id, async () => {
    const saved = await call(
      endpoints.setPageAccess,
      { workspaceId: workspace.id, pageId: page.id },
      { access, base: inputOf(base) },
    );
    client.setQueryData(pageQuery(workspace.id, page.id).queryKey, saved);
  });
  if (change.isSuccess) {
    return <Navigate to={path} replace />;
  }
  const isConflict = codeOf(change.error) === "changed_elsewhere";
  return (
    <form
      className="mt-10"
      onSubmit={(event) => {
        event.preventDefault();
        change.mutate();
      }}
    >
      <AccessFields draft={draft} onChange={setDraft} members={members} />
      {letsMoreIn(base, access) ? (
        <p role="status" className="mt-6 rounded-lg bg-accent-faint px-4 py-3 text-nav">
          New readers can also open every earlier version of this page. Check its history for
          anything they should not see.
        </p>
      ) : null}
      {isConflict ? (
        <section role="alert" className="mt-6 rounded-lg bg-danger-soft px-4 py-4 text-nav">
          <h2 className="text-heading text-danger">Someone else changed who can read this page</h2>
          <p className="mt-1 wrap-anywhere">
            Your choice was not saved.
            {/* The same object until the page has loaded again with another access. */}
            {page.access === base
              ? null
              : ` Who can read it now: ${describeReaders(page.access, workspace)}.`}
          </p>
          {page.access === base ? null : (
            <div className="mt-4">
              <Button
                variant="outline"
                onClick={() => {
                  setBase(page.access);
                  setDraft(draftOf(page.access));
                  change.reset();
                }}
              >
                Start again from the current access
              </Button>
            </div>
          )}
        </section>
      ) : null}
      {change.error && !isConflict ? <ErrorText>{explainPage(change.error)}</ErrorText> : null}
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
