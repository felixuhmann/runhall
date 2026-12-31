import {
  companyFilter,
  companyHasWords,
  companyMatches,
  noCompanyFilter,
  relationship,
  relationshipName,
} from "@company/shared";
import type { CompanyFilter } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Star } from "lucide-react";
import { FilterChips, FilterChoices } from "@/components/common/filters";
import type { FilterField } from "@/components/common/filters";
import { companiesQuery } from "@/features/customers/api/queries";
import { CompanyTable } from "@/features/customers/components/company-table";
import { CustomerList } from "@/features/customers/components/customer-list";
import { useCompanyAddress } from "@/features/customers/hooks/use-customer-address";
import { useLabelField, useOwnerField } from "@/features/customers/parts/filter-fields";
import { RelationshipIcon } from "@/features/customers/parts/icons";
import { useFields } from "@/features/sales-fields/parts/use-fields";
import { companiesTable } from "@/features/sales-import/model/sales-export";
import { useShell } from "@/hooks/use-shell";

export function CompaniesScreen() {
  const { me, workspace } = useShell();
  const [address, setAddress] = useCompanyAddress();
  const { fields: own } = useFields("company");
  const fields: Array<FilterField<Exclude<keyof CompanyFilter, "fields">>> = [
    {
      field: "relationship",
      name: "Relationship",
      icon: <Star aria-hidden />,
      choices: relationship.options.map((value) => ({
        value,
        name: relationshipName[value],
        icon: <RelationshipIcon relationship={value} />,
      })),
      gone: "",
    },
    useOwnerField(),
    useLabelField(),
  ];
  return (
    <CustomerList
      kind="company"
      query={useQuery(companiesQuery(workspace.id))}
      match={(company) =>
        companyMatches(company, address, me.user.id) && companyHasWords(company, address.find, own)
      }
      address={address}
      change={(next) => void setAddress(next)}
      isFiltered={fields.some(({ field }) => address[field].length > 0)}
      clear={() => void setAddress(noCompanyFilter)}
      choices={
        <FilterChoices
          fields={fields}
          values={address}
          onChange={(field, values) =>
            void setAddress({ [field]: companyFilter.shape[field].parse(values) })
          }
        />
      }
      chips={
        <FilterChips
          fields={fields}
          values={address}
          onChange={(field) => void setAddress({ [field]: [] })}
        />
      }
      table={CompanyTable}
      csvOf={companiesTable}
    />
  );
}
