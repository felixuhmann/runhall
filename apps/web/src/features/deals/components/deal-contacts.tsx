import type { Deal } from "@company/shared";
import { CircleUserRound, Plus, UserMinus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CommandGroup, CommandItem, CommandSeparator } from "@/components/ui/command";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ContactOptions } from "@/features/customers/parts/contact-picker";
import { ContactMenu, ContactRow } from "@/features/customers/parts/contact-row";
import { NewContactDialog } from "@/features/customers/parts/new-contact-dialog";
import { useDealEdit } from "@/features/deals/hooks/use-deal-edit";

/** Whoever takes part in a deal at the customer, or anywhere else. */
export function DealContacts({ deal }: { deal: Deal }) {
  const { company, contacts, mainContact } = deal;
  const [isPicking, setIsPicking] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const { send, refusal, forget } = useDealEdit(deal);
  const set = (contactId: string, isOn: boolean) =>
    void send({ property: "contact", contactId, isOn });
  return (
    <section aria-label="Contacts" className="mt-6 grid content-start gap-1 text-sm">
      <h2 className="text-muted-foreground">Contacts</h2>
      {contacts.length > 0 ? (
        <ul className="grid gap-1">
          {contacts.map((contact) => (
            <ContactRow key={contact.id} contact={contact} isMain={contact.id === mainContact?.id}>
              <ContactMenu
                contact={contact}
                isMain={contact.id === mainContact?.id}
                onMain={(to) =>
                  void send({ property: "mainContact", from: mainContact?.id ?? null, to })
                }
              >
                <DropdownMenuItem
                  onClick={() => {
                    set(contact.id, false);
                  }}
                >
                  <UserMinus />
                  Remove from this deal
                </DropdownMenuItem>
              </ContactMenu>
            </ContactRow>
          ))}
        </ul>
      ) : null}
      {refusal ? (
        <p role="alert" className="wrap-anywhere text-destructive">
          {refusal}
        </p>
      ) : null}
      <div>
        <Popover
          open={isPicking}
          onOpenChange={(next) => {
            forget();
            setIsPicking(next);
          }}
        >
          <PopoverTrigger render={<Button variant="ghost" size="sm" className="-ml-2.5" />}>
            <Plus aria-hidden data-icon="inline-start" />
            Add contact
          </PopoverTrigger>
          <PopoverContent align="start" aria-label="Add contact">
            <ContactOptions
              companyId={company.id}
              without={contacts.map(({ id }) => id)}
              onChoose={(contact) => {
                setIsPicking(false);
                if (contact) {
                  set(contact.id, true);
                }
              }}
            >
              <CommandSeparator />
              <CommandGroup>
                <CommandItem
                  value="new"
                  onSelect={() => {
                    setIsPicking(false);
                    setIsAdding(true);
                  }}
                >
                  <CircleUserRound aria-hidden />
                  New contact at {company.name}
                </CommandItem>
              </CommandGroup>
            </ContactOptions>
          </PopoverContent>
        </Popover>
      </div>
      {isAdding ? (
        <NewContactDialog
          company={company}
          onCreated={(id) => {
            set(id, true);
          }}
          onClose={() => {
            setIsAdding(false);
          }}
        />
      ) : null}
    </section>
  );
}
