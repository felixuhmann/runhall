import { Plus, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ContactOptions } from "@/features/customers/parts/contact-picker";
import type { Details } from "@/features/sales-activity/model/logged";
import { useToday } from "@/hooks/use-shell";

export const PLACEHOLDER = "What was said and what comes next";

export function LogDetails({
  details: { day, contacts },
  companyId,
  onChange,
}: {
  details: Details;
  /** Whose contacts come first. */
  companyId: string;
  onChange: (details: Details) => void;
}) {
  const [isPicking, setIsPicking] = useState(false);
  const today = useToday();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        type="date"
        aria-label="Day"
        className="h-7 w-auto"
        value={day}
        max={today}
        onChange={({ target }) => {
          onChange({ day: target.value, contacts });
        }}
      />
      {contacts.map(({ id, name }) => (
        <Button
          key={id}
          type="button"
          variant="secondary"
          size="sm"
          className="max-w-full min-w-0"
          aria-label={`Remove ${name}`}
          onClick={() => {
            onChange({ day, contacts: contacts.filter((contact) => contact.id !== id) });
          }}
        >
          <span className="truncate">{name}</span>
          <X aria-hidden data-icon="inline-end" />
        </Button>
      ))}
      <Popover open={isPicking} onOpenChange={setIsPicking}>
        <PopoverTrigger render={<Button type="button" variant="ghost" size="sm" />}>
          <Plus aria-hidden data-icon="inline-start" />
          Contact
        </PopoverTrigger>
        <PopoverContent align="start" aria-label="Who took part">
          <ContactOptions
            companyId={companyId}
            without={contacts.map(({ id }) => id)}
            onChoose={(contact) => {
              setIsPicking(false);
              if (contact) {
                onChange({ day, contacts: [...contacts, contact] });
              }
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}
