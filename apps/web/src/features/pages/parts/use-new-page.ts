import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useCreatePage } from "@/features/pages/api/mutations";
import { pagePath } from "@/features/pages/model/address";
import { explain } from "@/lib/api/explain";

/** Creates an empty page and opens it. It starts with the readers of the page above it, if any. */
export function useNewPage(workspaceId: string) {
  const navigate = useNavigate();
  const { mutate, isPending } = useCreatePage(workspaceId);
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
