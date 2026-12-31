import type { CustomerKind, CustomerName } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { FirstOptions } from "@/components/common/first-options";
import { SearchList, SearchOption } from "@/components/common/search-list";
import { CommandGroup } from "@/components/ui/command";
import { companiesQuery, contactsQuery } from "@/features/customers/api/queries";
import { manyCustomers } from "@/features/customers/model/names";
import { customerIcon } from "@/features/customers/parts/icons";
import { useShell } from "@/hooks/use-shell";

export function ChooseOther({
  kind,
  without,
  onChoose,
}: {
  kind: CustomerKind;
  without: string;
  onChoose: (other: CustomerName) => void;
}) {
  const { workspace } = useShell();
  const companies = useQuery({ ...companiesQuery(workspace.id), enabled: kind === "company" });
  const contacts = useQuery({ ...contactsQuery(workspace.id), enabled: kind === "contact" });
  const all =
    kind === "company"
      ? companies.data?.map(({ id, name, domain }) => ({ id, name, note: domain ?? "" }))
      : contacts.data?.map(({ id, name, company, emails: [email] }) => ({
          id,
          name,
          note: [company?.name, email].filter(Boolean).join(" · "),
        }));
  const Icon = customerIcon[kind];
  return (
    <SearchList
      label={manyCustomers[kind]}
      placeholder={`Find a ${kind}…`}
      empty={() => (all ? `No other ${kind} matches.` : "Loading…")}
    >
      {(typed) => {
        const wanted = typed.toLowerCase();
        const fitting = all?.filter(
          ({ id, name, note }) =>
            id !== without && `${name} ${note}`.toLowerCase().includes(wanted),
        );
        return (
          <CommandGroup>
            <FirstOptions options={fitting ?? []}>
              {({ id, name, note }) => (
                <SearchOption
                  key={id}
                  value={id}
                  icon={<Icon aria-hidden />}
                  note={note}
                  onChoose={() => {
                    onChoose({ id, name });
                  }}
                >
                  {name}
                </SearchOption>
              )}
            </FirstOptions>
          </CommandGroup>
        );
      }}
    </SearchList>
  );
}
