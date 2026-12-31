import { NO_DEAL } from "@company/shared";
import type { DealChoice } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Handshake } from "lucide-react";
import { FirstOptions } from "@/components/common/first-options";
import type { PickerProps } from "@/components/common/picker";
import { SearchList, SearchOption, SearchPicker } from "@/components/common/search-list";
import { CommandGroup } from "@/components/ui/command";
import { dealsQuery } from "@/features/deals/api/queries";
import { usePick } from "@/hooks/use-pick";
import { useShell } from "@/hooks/use-shell";

/** The deal with this ID. It is gone when somebody moved it to Trash. */
export function useDeal(dealId: string | null) {
  const { workspace } = useShell();
  const { data } = useQuery(dealsQuery(workspace.id));
  const found = data?.deals.find(({ id }) => id === dealId);
  const deal: DealChoice | null = found
    ? { id: found.id, name: found.name, companyId: found.company.id, state: found.state }
    : null;
  return { deal, isGone: dealId !== null && data !== undefined && deal === null };
}

/** The open deal that an issue is a follow-up of, those of one company first. */
export function DealPicker({
  value,
  known = null,
  companyId,
  onChange,
  onOpen,
  isPlain = false,
}: PickerProps<string | null> & {
  /** Its name, for as long as the list of deals has not loaded. */
  known?: DealChoice | null;
  companyId: string | null;
}) {
  const { workspace } = useShell();
  const { data: { deals = [] } = {} } = useQuery(dealsQuery(workspace.id));
  const { deal } = useDeal(value);
  const pick = usePick(value, onChange, onOpen);
  const name = (deal ?? (known?.id === value ? known : null))?.name ?? NO_DEAL;
  return (
    <SearchPicker
      label="Deal"
      name={name}
      icon={<Handshake aria-hidden />}
      isPlain={isPlain}
      pick={pick}
    >
      <SearchList label="Deals" placeholder="Find a deal…" empty={() => "No deal matches."}>
        {(typed) => {
          const wanted = typed.toLowerCase();
          const fitting = deals.filter(
            ({ id, name, company, state }) =>
              (state === "open" || id === pick.seen) &&
              `${name} ${company.name}`.toLowerCase().includes(wanted),
          );
          return (
            <CommandGroup>
              {typed === "" ? (
                <SearchOption
                  value="none"
                  icon={<Handshake aria-hidden />}
                  isChosen={pick.seen === null}
                  onChoose={() => {
                    pick.choose(null);
                  }}
                >
                  {NO_DEAL}
                </SearchOption>
              ) : null}
              <FirstOptions
                options={[
                  ...fitting.filter(({ company }) => company.id === companyId),
                  ...fitting.filter(({ company }) => company.id !== companyId),
                ]}
              >
                {({ id, name, company }) => (
                  <SearchOption
                    key={id}
                    value={id}
                    icon={<Handshake aria-hidden />}
                    note={company.name}
                    isChosen={id === pick.seen}
                    onChoose={() => {
                      pick.choose(id);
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
    </SearchPicker>
  );
}
