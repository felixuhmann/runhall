import type { ActivityTarget, Inbox } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { LinkButton } from "@/components/common/buttons";
import { LoadedScreen } from "@/components/common/loaded-screen";
import { customerPath } from "@/features/customers/model/address";
import { customerIcon } from "@/features/customers/parts/icons";
import { inboxQuery } from "@/features/inbox/api/queries";
import { WorkNews } from "@/features/inbox/components/work-news";
import { salesNewsPath } from "@/features/inbox/model/inbox";
import { useShell } from "@/hooks/use-shell";

/** Mounts again for each company and deal, so that its title gets the focus. */
export function SalesNewsScreen({ kind }: { kind: ActivityTarget["kind"] }) {
  const { id = "" } = useParams();
  const { workspace } = useShell();
  const query = useQuery(inboxQuery(workspace.id));
  return (
    <LoadedScreen query={query}>
      {(inbox) => <NewsOfSales key={id} inbox={inbox} target={{ kind, id }} />}
    </LoadedScreen>
  );
}

function NewsOfSales({ inbox, target }: { inbox: Inbox; target: ActivityTarget }) {
  const { workspace } = useShell();
  const news = inbox.sales.find(({ about }) => about.id === target.id);
  return (
    <WorkNews
      path={salesNewsPath(workspace.id, target)}
      title={news?.about.name}
      items={news?.items}
      target={target}
      gone={`You have read it, or the ${target.kind} is in Trash.`}
    >
      <LinkButton icon={customerIcon[target.kind]} to={customerPath(workspace.id, target)}>
        Open {target.kind}
      </LinkButton>
    </WorkNews>
  );
}
