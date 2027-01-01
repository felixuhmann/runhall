import type { SalesImportDetail } from "@company/shared";
import { CustomerLink } from "@/features/customers/parts/customer-link";
import { customerIcon } from "@/features/customers/parts/icons";
import { inFull } from "@/features/sales-import/model/sales-import";

const SHOWN = 100;
export const ChangedSince = ({ changed }: Pick<SalesImportDetail, "changed">) => (
  <ul className="grid gap-1 text-sm">
    {changed.slice(0, SHOWN).map((customer) => {
      const Icon = customerIcon[customer.kind];
      return (
        <li key={customer.id} className="flex min-w-0 items-center gap-2">
          <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <CustomerLink {...customer} />
        </li>
      );
    })}
    {changed.length > SHOWN ? (
      <li className="text-muted-foreground">and {inFull(changed.length - SHOWN)} more</li>
    ) : null}
  </ul>
);
