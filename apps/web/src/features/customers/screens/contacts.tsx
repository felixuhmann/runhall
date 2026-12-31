import { contactFilter, contactHasWords, contactMatches, noContactFilter } from "@company/shared";
import type { ContactFilter } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { MessageSquareOff } from "lucide-react";
import { FilterChips, FilterChoices } from "@/components/common/filters";
import type { FilterField } from "@/components/common/filters";
import { contactsQuery } from "@/features/customers/api/queries";
import { ContactTable } from "@/features/customers/components/contact-table";
import { CustomerList } from "@/features/customers/components/customer-list";
import { useContactAddress } from "@/features/customers/hooks/use-customer-address";
import { useOwnerField } from "@/features/customers/parts/filter-fields";
import { useFields } from "@/features/sales-fields/parts/use-fields";
import { contactsTable } from "@/features/sales-import/model/sales-export";
import { useShell } from "@/hooks/use-shell";

export function ContactsScreen() {
  const { me, workspace } = useShell();
  const [address, setAddress] = useContactAddress();
  const { fields: own } = useFields("contact");
  const fields: Array<FilterField<Exclude<keyof ContactFilter, "fields">>> = [
    useOwnerField(),
    {
      field: "contact",
      name: "Do not contact",
      icon: <MessageSquareOff aria-hidden />,
      choices: [
        { value: "allowed", name: "No" },
        { value: "never", name: "Yes" },
      ],
      gone: "",
    },
  ];
  return (
    <CustomerList
      kind="contact"
      query={useQuery(contactsQuery(workspace.id))}
      match={(contact) =>
        contactMatches(contact, address, me.user.id) && contactHasWords(contact, address.find, own)
      }
      address={address}
      change={(next) => void setAddress(next)}
      isFiltered={fields.some(({ field }) => address[field].length > 0)}
      clear={() => void setAddress(noContactFilter)}
      choices={
        <FilterChoices
          fields={fields}
          values={address}
          onChange={(field, values) =>
            void setAddress({ [field]: contactFilter.shape[field].parse(values) })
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
      table={ContactTable}
      csvOf={contactsTable}
    />
  );
}
