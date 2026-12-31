import { endpoints } from "@company/shared";
import type { PageAccessInput } from "@company/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { pageQuery, pagesQuery } from "@/features/pages/api/queries";
import { NEW_PAGE_TITLE, accessInput, pagePath } from "@/features/pages/model/pages";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { useChange } from "@/lib/api/use-change";

/** Creates an empty page and opens it. It starts with the readers of the page above it, if any. */
export function useNewPage(workspaceId: string) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const { mutate, isPending } = useChange(workspaceId, async (parentId: string | null) => {
    const access: PageAccessInput = parentId
      ? accessInput((await client.query(pageQuery(workspaceId, parentId))).access)
      : { kind: "everyone" };
    const created = await call(
      endpoints.createPage,
      { workspaceId },
      { title: NEW_PAGE_TITLE, body: "", parentId, access },
    );
    const { id, title } = created;
    client.setQueryData(pageQuery(workspaceId, id).queryKey, created);
    client.setQueryData(pagesQuery(workspaceId).queryKey, (pages) =>
      pages?.concat({ id, title, parentId, restricted: access.kind === "selected" }),
    );
    return id;
  });
  return {
    isPending,
    /** Null adds a page at the top level. `onCreated` runs before the page opens. */
    create: (parentId: string | null, onCreated?: (pageId: string) => void) => {
      mutate(parentId, {
        onSuccess: (id) => {
          onCreated?.(id);
          void navigate(pagePath(workspaceId, id));
        },
        onError: (error) => toast.error(explain(error)),
      });
    },
  };
}
