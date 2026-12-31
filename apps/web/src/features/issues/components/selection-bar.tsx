import type { IssueSummary } from "@company/shared";
import { Trash2, X } from "lucide-react";
import { Hint } from "@/components/common/hint";
import { Button } from "@/components/ui/button";
import { changeIcon } from "@/features/issues/components/change-icon";
import type { Items } from "@/features/issues/hooks/use-item";
import { changes } from "@/features/issues/model/changes";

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
      {changes.map(({ what, words, shortcut }) => {
        const Icon = changeIcon[what];
        return (
          <Hint key={what} label={`Change ${words.toLowerCase()}`} shortcut={shortcut}>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                ask(what, issues);
              }}
            >
              <Icon aria-hidden data-icon="inline-start" />
              <span className="max-sm:sr-only">{words}</span>
            </Button>
          </Hint>
        );
      })}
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
      <Hint label="Clear the selection" shortcut="Escape">
        <Button variant="ghost" size="sm" onClick={onClear}>
          <X aria-hidden data-icon="inline-start" />
          <span className="max-sm:sr-only">Clear</span>
        </Button>
      </Hint>
    </div>
  );
}
