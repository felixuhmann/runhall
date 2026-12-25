import { endpoints } from "@company/shared";
import type { Member, Page, PageTextInput } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Suspense, lazy, useState } from "react";
import { Navigate, useSearchParams } from "react-router";
import { Loading } from "@/components/feedback";
import { AccessFields, accessInput, draftOf } from "@/components/page-access";
import { Screen } from "@/components/screen";
import { call, codeOf } from "@/lib/api";
import { explainPage } from "@/lib/messages";
import { pagePath } from "@/lib/pages";
import { draftStartQuery, pageQuery, pagesQuery, peopleQuery, useChange } from "@/lib/queries";
import { useTrail } from "@/routes/page";
import { LoadedScreen, useShell } from "@/routes/shell";

const NewPageEditor = lazy(() => import("@/components/editor/new-page"));

export function NewPage() {
  const { workspace } = useShell();
  const [search] = useSearchParams();
  const parentId = search.get("parent") ?? workspace.id;
  const parent = useQuery(draftStartQuery(workspace.id, parentId));
  const people = useQuery(peopleQuery(workspace.id));
  return (
    <LoadedScreen query={parent} workspace={workspace}>
      {(page) => (
        <LoadedScreen query={people}>
          {({ members }) => <NewPageForm key={page.id} parent={page} members={members} />}
        </LoadedScreen>
      )}
    </LoadedScreen>
  );
}

function NewPageForm({ parent, members }: { parent: Page; members: Array<Member> }) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [access, setAccess] = useState(() => draftOf(parent.access));
  const create = useChange(workspace.id, async (text: PageTextInput) => {
    const created = await call(
      endpoints.createPage,
      { workspaceId: workspace.id },
      { ...text, key, parentId: parent.id, access: accessInput(access, members) },
    );
    const { id, title, parentId, access: saved } = created;
    client.setQueryData(pageQuery(workspace.id, id).queryKey, created);
    client.setQueryData(pagesQuery(workspace.id).queryKey, (pages) =>
      pages
        ?.filter((listed) => listed.id !== id)
        .concat({ id, title, parentId, restricted: saved.kind === "selected" }),
    );
    return id;
  });
  const parentPath = pagePath(workspace.id, parent.id);
  const trail = useTrail(parent.parentId);
  if (create.isSuccess) {
    return <Navigate to={pagePath(workspace.id, create.data)} replace />;
  }
  return (
    <Suspense
      fallback={
        <Screen>
          <Loading />
        </Screen>
      }
    >
      <NewPageEditor
        trail={[...trail, { label: parent.title, to: parentPath }]}
        cancelTo={parentPath}
        isPending={create.isPending}
        problem={create.error ? explainPage(create.error) : null}
        onSubmit={(text) => {
          create.mutate(text, {
            onError: (error) => {
              if (codeOf(error) === "already_created") {
                setKey(crypto.randomUUID());
              }
            },
          });
        }}
      >
        {workspace.kind === "team" ? (
          <AccessFields draft={access} onChange={setAccess} members={members} />
        ) : null}
      </NewPageEditor>
    </Suspense>
  );
}
