import { toast } from "sonner";
import { issuePath } from "@/features/issues/model/issues";

/** Without the list it was found in, which is only for this window. */
export const copyLink = (workspaceId: string, number: number) =>
  navigator.clipboard
    .writeText(location.origin + issuePath(workspaceId, number))
    .then(() => toast.success("Link copied."));
