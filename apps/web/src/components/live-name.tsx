import { IssueName } from "@/components/issues/issue-name";
import { PageTitle } from "@/components/page-title";
import { CustomerName } from "@/components/sales/customer-name";
import { useShell } from "@/hooks/use-shell";
import type { LiveTarget } from "@/lib/live-links";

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
