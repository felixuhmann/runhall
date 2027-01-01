import { NO_CUSTOMER, givenCustomerOf } from "@company/shared";
import type { Places } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Building2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { companiesQuery } from "@/features/customers/api/queries";
import { ChangeList } from "@/features/issues/components/change-list";
import type { ChangeListProps } from "@/features/issues/components/change-list";
import { describeGiven } from "@/features/issues/model/wording";
import { useShell } from "@/hooks/use-shell";

/** The customers that these issues can get. Those with the customer of their project or deal keep it. */
export function CustomerChanges({
  places,
  names,
  onClose,
  ...list
}: ChangeListProps & {
  places: Places;
  names: ReadonlyMap<string, string>;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const { data: companies = [] } = useQuery(companiesQuery(workspace.id));
  const free = list.issues.filter((issue) => givenCustomerOf(issue, places) === null);
  const why = describeGiven(list.issues, places, names);
  return (
    <>
      {why === null ? null : <p className="px-3 pt-3 text-sm text-muted-foreground">{why}</p>}
      {free.length > 0 ? (
        <ChangeList
          {...list}
          issues={free}
          options={[
            { value: null, label: NO_CUSTOMER, icon: <Building2 aria-hidden /> },
            ...companies.map(({ id, name }) => ({
              value: id,
              label: name,
              icon: <Building2 aria-hidden />,
            })),
          ]}
          readValue={({ companyId }) => companyId}
          change={(from, to) => ({ property: "customer", from, to })}
        />
      ) : (
        <div className="flex justify-end p-3">
          <Button variant="outline" onClick={onClose}>
            <X aria-hidden data-icon="inline-start" />
            Close
          </Button>
        </div>
      )}
    </>
  );
}
