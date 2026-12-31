import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { pagesQuery } from "@/features/pages/api/queries";

/** What a page is called now. A link shows this when its writer gave it no words of its own. */
export function PageTitle({ workspaceId, pageId }: { workspaceId: string; pageId: string }) {
  const { data: pages } = useQuery(pagesQuery(workspaceId));
  const title = pages?.find(({ id }) => id === pageId)?.title;
  return (
    <>
      <FileText aria-hidden className="mr-1 inline size-4 align-text-bottom" />
      {title ?? (pages ? "A page you cannot open" : "…")}
    </>
  );
}
