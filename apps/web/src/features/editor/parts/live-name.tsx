import { IssueName } from "@/features/issues/parts/issue-name";
import { PageTitle } from "@/features/pages/parts/page-title";
import { CustomerName } from "@/features/customers/parts/customer-name";
import { useShell } from "@/hooks/use-shell";
import type { LiveTarget } from "@/features/editor/model/live-links";

/** What the target of a link is called now. A link shows this without words of its own. */
export function LiveName({ target }: { target: LiveTarget }) {
  const { workspace } = useShell();
  switch (target.kind) {
    case "page":
      return <PageTitle workspaceId={workspace.id} pageId={target.id} />;
    case "issue":
      return <IssueName number={target.number} />;
    default:
      return <CustomerName kind={target.kind} id={target.id} />;
  }
}
