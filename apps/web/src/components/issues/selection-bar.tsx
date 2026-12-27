import type { IssueSummary } from "@company/shared";
import { CircleDot, ChartNoAxesColumnIncreasing, Tag, Trash2, UserRound, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Changed } from "@/components/issues/change-dialog";
import { Hint } from "@/components/issues/hint";
import type { Items } from "@/components/issues/issue-item";
import { Button } from "@/components/ui/button";

const changes: Array<[Changed, string, string, LucideIcon]> = [
  ["status", "Status", "S", CircleDot],
  ["priority", "Priority", "P", ChartNoAxesColumnIncreasing],
  ["assignee", "Assignee", "A", UserRound],
  ["label", "Labels", "L", Tag],
];

export function SelectionBar({
  issues,
  items: { ask, trash },
  onClear,
}: {
  issues: Array<IssueSummary>;
  items: Pick<Items, "ask" | "trash">;
  onClear: () => void;
}) {
  return (
    <div
      role="group"
      aria-label="Selection"
      className="flex shrink-0 flex-wrap items-center gap-2 border-t px-4 py-2"
    >
      <span role="status" className="mr-2 text-sm font-medium tabular-nums">
        {issues.length} selected
      </span>
      {changes.map(([what, words, shortcut, Icon]) => (
        <Hint key={what} label={`Change ${words.toLowerCase()}`} shortcut={shortcut}>
          <Button
            variant="outline"
            size="sm"
            aria-keyshortcuts={shortcut.toLowerCase()}
            onClick={() => {
              ask(what, issues);
            }}
          >
            <Icon aria-hidden data-icon="inline-start" />
            <span className="max-sm:sr-only">{words}</span>
          </Button>
        </Hint>
      ))}
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          trash(issues);
        }}
      >
        <Trash2 aria-hidden data-icon="inline-start" />
        <span className="max-sm:sr-only">Move to Trash</span>
      </Button>
      <Hint label="Clear the selection" shortcut="Esc">
        <Button variant="ghost" size="sm" aria-keyshortcuts="Escape" onClick={onClear}>
          <X aria-hidden data-icon="inline-start" />
          <span className="max-sm:sr-only">Clear</span>
        </Button>
      </Hint>
    </div>
  );
}
