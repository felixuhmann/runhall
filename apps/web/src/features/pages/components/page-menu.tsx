import type { Page } from "@company/shared";
import { Eye, FolderInput, History, MoreHorizontal, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { IconButton } from "@/components/common/icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { pagePath } from "@/features/pages/model/address";
import { useShell } from "@/hooks/use-shell";

/** What someone has opened around the text of a page. */
export type Open = "menu" | "visibility" | "move" | "trash" | null;

/** What can be done with a page. `children` are the items of the editor. */
export function PageMenu({
  page,
  open,
  onOpen,
  children,
}: {
  page: Page;
  open: Open;
  onOpen: (open: Open) => void;
  children: ReactNode;
}) {
  const { workspace } = useShell();
  return (
    <DropdownMenu
      open={open === "menu"}
      onOpenChange={(isOpen) => {
        onOpen(isOpen ? "menu" : null);
      }}
    >
      <DropdownMenuTrigger render={<IconButton label="More actions" />}>
        <MoreHorizontal aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        {children}
        {page.canManageAccess ? (
          <DropdownMenuItem
            closeOnClick={false}
            onClick={() => {
              onOpen("visibility");
            }}
          >
            <Eye />
            Visibility
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem render={<Link to={`${pagePath(workspace.id, page.id)}/history`} />}>
          <History />
          History
        </DropdownMenuItem>
        {page.id === workspace.id ? null : (
          <>
            <DropdownMenuItem
              closeOnClick={false}
              onClick={() => {
                onOpen("move");
              }}
            >
              <FolderInput />
              Move to…
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              closeOnClick={false}
              onClick={() => {
                onOpen("trash");
              }}
            >
              <Trash2 />
              Move to Trash
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
