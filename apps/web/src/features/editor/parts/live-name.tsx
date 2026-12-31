import { CustomerName } from "@/features/customers/parts/customer-name";
import type { LiveTarget } from "@/features/editor/model/live-links";
import { IssueName } from "@/features/issues/parts/issue-name";
import { PageTitle } from "@/features/pages/parts/page-title";
import { RoutineName } from "@/features/routines/parts/routine-name";
import { useShell } from "@/hooks/use-shell";

/** What the target of a link is called now. A link shows this without words of its own. */
export function LiveName({ target }: { target: LiveTarget }) {
  const { workspace } = useShell();
  switch (target.kind) {
    case "page":
      return <PageTitle workspaceId={workspace.id} pageId={target.id} />;
    case "issue":
      return <IssueName number={target.number} />;
    case "routine":
      return <RoutineName id={target.id} />;
    default:
      return <CustomerName kind={target.kind} id={target.id} />;
  }
}
