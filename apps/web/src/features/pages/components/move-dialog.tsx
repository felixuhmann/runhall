import { useQuery } from "@tanstack/react-query";
import { FileText, PanelLeft } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { SearchBox, SearchOption } from "@/components/common/search-list";
import { CommandDialog } from "@/components/ui/command";
import { pagesQuery } from "@/features/pages/api/queries";
import { isBelow, lastBelow } from "@/features/pages/model/tree";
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
      .filter(({ id }) => !isBelow(pages, id, page.id))
      .map(({ id, title }) => ({ id, title, icon: FileText })),
  ].filter(({ title }) => title.toLowerCase().includes(wanted));
  return (
    <CommandDialog
      open
      onOpenChange={onClose}
      title={`Move ${page.title}`}
      description="Choose the page it goes below."
    >
      <SearchBox
        label="Move to"
        placeholder="Move below…"
        text={text}
        onText={setText}
        empty="No page has this title."
      >
        {places.map(({ id, title, icon: Icon }) => (
          <SearchOption
            key={id}
            value={id ?? "top"}
            icon={<Icon aria-hidden />}
            onChoose={() => {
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
            {title}
          </SearchOption>
        ))}
      </SearchBox>
    </CommandDialog>
  );
}
