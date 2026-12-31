import { useQuery } from "@tanstack/react-query";
import { FileText, Globe, Link2Off } from "lucide-react";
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
import { setLink } from "@/features/editor/model/links";
import { pagesQuery } from "@/features/pages/api/queries";
import { addressFrom, isOutside } from "@/features/pages/model/address";
import { useShell } from "@/hooks/use-shell";
import type { TextSession } from "./commands.ts";

export function LinkDialog({
  session: { editor },
  except,
  onClose,
}: {
  session: TextSession;
  /** The page being written, which needs no link to itself. */
  except?: string;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const { data: pages = [] } = useQuery(pagesQuery(workspace.id));
  const current: unknown = editor.getAttributes("link").href;
  const [text, setText] = useState(() =>
    typeof current === "string" && isOutside(current) ? current : "",
  );
  const address = addressFrom(text);
  const matches = pages.filter(
    ({ id, title }) => id !== except && title.toLowerCase().includes(text.trim().toLowerCase()),
  );
  const link = (href: string) => {
    onClose();
    setLink(editor, href);
  };
  return (
    <CommandDialog
      open
      onOpenChange={onClose}
      title="Link"
      description="Find a page, or enter a web address."
    >
      <Command shouldFilter={false} label="Link">
        <CommandInput
          value={text}
          onValueChange={setText}
          placeholder="Find a page, or enter a web address…"
        />
        <CommandList>
          <CommandEmpty>No page has this title.</CommandEmpty>
          {address ? (
            <CommandGroup heading="Web address">
              <CommandItem
                value="address"
                onSelect={() => {
                  link(address);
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
                    link(`page:${id}`);
                  }}
                >
                  <FileText aria-hidden />
                  <span className="truncate">{title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {current ? (
            <CommandGroup heading="This link">
              <CommandItem
                value="remove"
                onSelect={() => {
                  onClose();
                  editor.chain().focus().extendMarkRange("link").unsetLink().run();
                }}
              >
                <Link2Off aria-hidden />
                Remove link
              </CommandItem>
            </CommandGroup>
          ) : null}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
