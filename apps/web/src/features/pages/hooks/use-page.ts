import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { pageQuery, pagesQuery } from "@/features/pages/api/queries";
import { pagePath } from "@/features/pages/model/address";
import { pagesAbove } from "@/features/pages/model/tree";
import { useShell } from "@/hooks/use-shell";

/** Loads the page that the URL names. */
export function usePage() {
  const { workspace } = useShell();
  const { pageId = "" } = useParams();
  return useQuery(pageQuery(workspace.id, pageId));
}

/** The pages above one, as steps on the way to it. */
export function useTrail(parentId: string | null) {
  const { workspace } = useShell();
  const { data: pages = [] } = useQuery(pagesQuery(workspace.id));
  return pagesAbove(pages, parentId).map(({ id, title }) => ({
    label: title,
    to: pagePath(workspace.id, id),
  }));
}
