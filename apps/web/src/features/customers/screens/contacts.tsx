import { contactFilter, contactHasWords, contactMatches, noContactFilter } from "@company/shared";
import type { ContactFilter } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { MessageSquareOff } from "lucide-react";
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
      filters={{
        fields,
        values: address,
        // Every value comes from the choices of its own field, or stands in the address already.
        onChange: (field, values) =>
          void setAddress({ [field]: contactFilter.shape[field].parse(values) }),
        onClear: () => void setAddress(noContactFilter),
      }}
      table={ContactTable}
      csvOf={contactsTable}
    />
  );
}
