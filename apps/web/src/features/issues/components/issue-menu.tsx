import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Link2,
  MoreHorizontal,
  SquareArrowOutUpRight,
  Trash2,
  UserRoundCheck,
} from "lucide-react";
import { useNavigate } from "react-router";
import { IconButton } from "@/components/common/icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { changeIcon } from "@/features/issues/components/change-icon";
import { copyLink } from "@/features/issues/components/copy-link";
import { Quiet } from "@/features/issues/components/item-parts";
import type { ItemProps } from "@/features/issues/hooks/use-item";
import { issuePath } from "@/features/issues/model/address";
import { changes } from "@/features/issues/model/changes";
import { useShell } from "@/hooks/use-shell";

export function IssueMenu({ issue, index, group, items, name }: ItemProps & { name: string }) {
  const { me, workspace } = useShell();
  const navigate = useNavigate();
  const { address, ask, place } = items;
  const last = group.issues.length - 1;
  return (
    <Quiet>
      <DropdownMenu>
        <DropdownMenuTrigger render={<IconButton label={`Actions for ${name}`} />}>
          <MoreHorizontal aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          {changes.map(({ what, words, shortcut }) => {
            const Icon = changeIcon[what];
            return (
              <DropdownMenuItem
                key={what}
                onClick={() => {
                  ask(what, [issue]);
                }}
              >
                <Icon />
                {words}…<DropdownMenuShortcut aria-hidden>{shortcut}</DropdownMenuShortcut>
              </DropdownMenuItem>
            );
          })}
          <DropdownMenuItem
            disabled={issue.assignee?.userId === me.user.id}
            onClick={() => {
              items.assignToMe([issue]);
            }}
          >
            <UserRoundCheck />
            Assign to me
            <DropdownMenuShortcut aria-hidden>I</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {address.order === "manual" ? (
            <>
              {(
                [
                  ["Move to top", ArrowUpToLine, 0],
                  ["Move up", ArrowUp, index - 1],
                  ["Move down", ArrowDown, index + 1],
                  ["Move to bottom", ArrowDownToLine, last],
                ] as const
              ).map(([words, Icon, to]) => (
                <DropdownMenuItem
                  key={words}
                  disabled={to < 0 || to > last || to === index}
                  onClick={() => {
                    place(issue, group, to);
                  }}
                >
                  <Icon />
                  {words}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
            </>
          ) : null}
          <DropdownMenuItem
            onClick={() => void navigate(issuePath(workspace.id, issue.number, address))}
          >
            <SquareArrowOutUpRight />
            Open
            <DropdownMenuShortcut aria-hidden>↵</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => void copyLink(workspace.id, issue.number)}>
            <Link2 />
            Copy link
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onClick={() => {
              items.trash([issue]);
            }}
          >
            <Trash2 />
            Move to Trash
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </Quiet>
  );
}
