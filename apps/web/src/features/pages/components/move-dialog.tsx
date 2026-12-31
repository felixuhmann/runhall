import { useQuery } from "@tanstack/react-query";
import { FileText, PanelLeft } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { pagesQuery } from "@/features/pages/api/queries";
import { isWithin, lastBelow } from "@/features/pages/model/pages";
import { useMovePage } from "@/features/pages/parts/use-move-page";

/** Moves a page without dragging it. It goes last at its new place. */
export function MoveDialog({
  workspaceId,
  page,
  onClose,
}: {
  workspaceId: string;
  page: { id: string; title: string };
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const { data: pages = [] } = useQuery(pagesQuery(workspaceId));
  const move = useMovePage(workspaceId);
  const wanted = text.trim().toLowerCase();
  const places = [
    { id: null, title: "Top level", icon: PanelLeft },
    ...pages
      .filter(({ id }) => !isWithin(pages, id, page.id))
      .map(({ id, title }) => ({ id, title, icon: FileText })),
  ].filter(({ title }) => title.toLowerCase().includes(wanted));
  return (
    <CommandDialog
      open
      onOpenChange={onClose}
      title={`Move ${page.title}`}
      description="Choose the page it goes below."
    >
      <Command shouldFilter={false} label="Move to">
        <CommandInput value={text} onValueChange={setText} placeholder="Move below…" />
        <CommandList>
          <CommandEmpty>No page has this title.</CommandEmpty>
          {places.map(({ id, title, icon: Icon }) => (
            <CommandItem
              key={id}
              value={id ?? "top"}
              onSelect={() => {
                onClose();
                const afterId = lastBelow(pages, workspaceId, id, page.id);
                move({ pageId: page.id, parentId: id, afterId }, () =>
                  toast.success(
                    id
                      ? `${page.title} is below ${title} now.`
                      : `${page.title} is at the top level now.`,
                  ),
                );
              }}
            >
              <Icon aria-hidden />
              <span className="truncate">{title}</span>
            </CommandItem>
          ))}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
