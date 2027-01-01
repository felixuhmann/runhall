import type { ContactSummary, CustomerName } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { CircleUserRound } from "lucide-react";
import type { ReactNode } from "react";
import { FirstOptions } from "@/components/common/first-options";
import type { PickerProps } from "@/components/common/picker";
import { SearchList, SearchOption, SearchPicker } from "@/components/common/search-list";
import { CommandGroup } from "@/components/ui/command";
import { contactsQuery } from "@/features/customers/api/queries";
import { usePick } from "@/hooks/use-pick";
import { useShell } from "@/hooks/use-shell";

const NOBODY: Array<string> = [];

/** Contacts by name, those of one company first. */
export function ContactOptions({
  companyId,
  without = NOBODY,
  chosen = null,
  onChoose,
  none,
  children,
}: {
  companyId: string | null;
  without?: Array<string>;
  chosen?: string | null;
  onChoose: (contact: ContactSummary | null) => void;
  none?: string;
  children?: ReactNode;
}) {
  const { workspace } = useShell();
  const { data: contacts } = useQuery(contactsQuery(workspace.id));
  const isInside = ({ company }: ContactSummary) => companyId !== null && company?.id === companyId;
  return (
    <SearchList
      label="Contacts"
      placeholder="Find a contact…"
      empty={(typed) => {
        if (!contacts) {
          return "Loading contacts…";
        }
        return typed ? "No contact matches." : "No more contacts.";
      }}
    >
      {(typed) => {
        const wanted = typed.toLowerCase();
        const fitting = (contacts ?? []).filter(
          ({ id, name, company }) =>
            !without.includes(id) &&
            `${name} ${company?.name ?? ""}`.toLowerCase().includes(wanted),
        );
        return (
          <>
            <CommandGroup>
              {typed === "" && none !== undefined ? (
                <SearchOption
                  value="none"
                  icon={<CircleUserRound aria-hidden />}
                  isChosen={chosen === null}
                  onChoose={() => {
                    onChoose(null);
                  }}
                >
                  {none}
                </SearchOption>
              ) : null}
              <FirstOptions
                options={[
                  ...fitting.filter(isInside),
                  ...fitting.filter((contact) => !isInside(contact)),
                ]}
              >
                {(contact) => (
                  <SearchOption
                    key={contact.id}
                    value={contact.id}
                    icon={<CircleUserRound aria-hidden />}
                    note={contact.company?.id === companyId ? undefined : contact.company?.name}
                    isChosen={contact.id === chosen}
                    onChoose={() => {
                      onChoose(contact);
                    }}
                  >
                    {contact.name}
                  </SearchOption>
                )}
              </FirstOptions>
            </CommandGroup>
            {children}
          </>
        );
      }}
    </SearchList>
  );
}

export function ContactPicker({
  label,
  none,
  current,
  companyId,
  onChange,
  isPlain = false,
  onOpen,
}: Omit<PickerProps<string | null>, "value"> & {
  label: string;
  none: string;
  current: CustomerName | null;
  companyId: string | null;
}) {
  const pick = usePick(current?.id ?? null, onChange, onOpen);
  return (
    <SearchPicker
      label={label}
      name={current?.name ?? none}
      icon={<CircleUserRound aria-hidden />}
      isPlain={isPlain}
      pick={pick}
    >
      <ContactOptions
        companyId={companyId}
        chosen={pick.seen}
        none={none}
        onChoose={(contact) => {
          pick.choose(contact?.id ?? null);
        }}
      />
    </SearchPicker>
  );
}
