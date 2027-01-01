import { webAddress } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { FileText, Globe } from "lucide-react";
import { useState } from "react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { pagesQuery } from "@/features/pages/api/queries";
import { addressFrom, pastedPage } from "@/features/pages/model/address";
import { useShell } from "@/hooks/use-shell";

/** Finds a page to link, or takes a web address. */
export function LinkPicker({
  without,
  onPage,
  onAddress,
  onClose,
}: {
  without: ReadonlySet<string>;
  onPage: (pageId: string) => void;
  onAddress: (url: string) => void;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const { data: pages = [] } = useQuery(pagesQuery(workspace.id));
  const [text, setText] = useState("");
  const wanted = text.trim().toLowerCase();
  const pasted = pastedPage(text, location);
  const address = pasted ? null : webAddress(addressFrom(text) ?? "");
  const matches = pages.filter(
    ({ id, title }) =>
      !without.has(id) && (pasted ? id === pasted : title.toLowerCase().includes(wanted)),
  );
  return (
    <CommandDialog
      open
      onOpenChange={onClose}
      title="Add link"
      description="Find a page, or enter a web address."
    >
      <Command shouldFilter={false} label="Add link">
        <CommandInput
          value={text}
          onValueChange={setText}
          placeholder="Find a page, or enter a web address…"
        />
        <CommandList>
          <CommandEmpty>No other page has this title.</CommandEmpty>
          {address ? (
            <CommandGroup heading="Web address">
              <CommandItem
                value="address"
                onSelect={() => {
                  onClose();
                  onAddress(address);
                }}
              >
                <Globe aria-hidden />
                <span className="truncate">{address}</span>
              </CommandItem>
            </CommandGroup>
          ) : null}
          {matches.length > 0 ? (
            <CommandGroup heading="Pages">
              {matches.map(({ id, title }) => (
                <CommandItem
                  key={id}
                  value={id}
                  onSelect={() => {
                    onClose();
                    onPage(id);
                  }}
                >
                  <FileText aria-hidden />
                  <span className="truncate">{title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
