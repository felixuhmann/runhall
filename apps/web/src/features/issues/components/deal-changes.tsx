import { NO_DEAL } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Handshake } from "lucide-react";
import { dealsQuery } from "@/features/deals/api/queries";
import { ChangeList } from "@/features/issues/components/change-list";
import type { ChangeListProps } from "@/features/issues/components/change-list";
import { useShell } from "@/hooks/use-shell";

/** The open deals that these issues can follow up. */
export function DealChanges(list: ChangeListProps) {
  const { workspace } = useShell();
  const { data: { deals = [] } = {} } = useQuery(dealsQuery(workspace.id));
  return (
    <ChangeList
      {...list}
      options={[
        { value: null, label: NO_DEAL, icon: <Handshake aria-hidden /> },
        ...deals
          .filter(({ state }) => state === "open")
          .map(({ id, name, company }) => ({
            value: id,
            label: `${name} · ${company.name}`,
            icon: <Handshake aria-hidden />,
          })),
      ]}
      readValue={({ dealId }) => dealId}
      change={(from, to) => ({ property: "deal", from, to })}
    />
  );
}
