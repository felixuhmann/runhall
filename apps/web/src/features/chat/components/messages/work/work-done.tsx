import { ListCollapse } from "lucide-react";
import { useState } from "react";
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { ChangeLine } from "@/features/chat/components/messages/work/change-line";
import { CommandLine } from "@/features/chat/components/messages/work/command-line";
import { LookupLine } from "@/features/chat/components/messages/work/lookup-line";
import { Opens, OpensLine } from "@/features/chat/components/messages/work/opens";
import type { Work } from "@/features/chat/model/messages";
import { isCommand, summaryOf, wasLeft, withoutOldLooks } from "@/features/chat/model/work";
import { Markdown } from "@/features/editor/parts/markdown";
import { useShell } from "@/hooks/use-shell";

/** One line that says what the agent does or did. It opens to every step. */
export function WorkDone({ work, activity }: { work: Array<Work>; activity: string | undefined }) {
  const { workspace } = useShell();
  const [isOpen, setIsOpen] = useState(false);
  const shown = withoutOldLooks(work).filter(
    (it) => it.kind !== "step" || it.text || it.lookups.length,
  );
  if (!shown.length) {
    return null;
  }
  // Nobody should have to look for a command that may still run.
  const left = isOpen ? [] : shown.filter(wasLeft);
  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen} className="text-sm text-muted-foreground">
      <OpensLine>
        {activity ? <Spinner aria-hidden /> : null}
        <span className={activity ? "shimmer truncate" : "truncate"}>
          {activity ?? summaryOf(work)}
        </span>
      </OpensLine>
      {left.map((entry) => (
        <div key={entry.change.id} className="mt-3 border-l pl-4">
          <CommandLine entry={entry} />
        </div>
      ))}
      <CollapsibleContent>
        <ol aria-label="Steps" className="mt-3 grid grid-cols-1 gap-3 border-l pl-4">
          {shown.map((entry, index) =>
            entry.kind === "summary" ? (
              <li key={index}>
                <Opens
                  icon={ListCollapse}
                  label={`From here on, the agent worked with a summary of the first ${
                    entry.count === 1 ? "step" : `${entry.count} steps`
                  }`}
                >
                  <Markdown workspaceId={workspace.id} text={entry.text} />
                </Opens>
              </li>
            ) : isCommand(entry) ? (
              <li key={entry.kind === "running" ? entry.command.id : entry.change.id}>
                <CommandLine entry={entry} />
              </li>
            ) : entry.kind === "result" ? (
              <li key={index}>
                {entry.change && entry.change.kind !== "command" ? (
                  <ChangeLine change={entry.change} position={entry.position} />
                ) : null}
              </li>
            ) : (
              <li key={index} className="grid grid-cols-1 gap-2">
                {entry.text ? <Markdown workspaceId={workspace.id} text={entry.text} /> : null}
                {entry.lookups.map((lookup, place) => (
                  <LookupLine
                    key={place}
                    lookup={lookup}
                    position={"position" in entry ? entry.position : undefined}
                    place={place}
                  />
                ))}
              </li>
            ),
          )}
        </ol>
      </CollapsibleContent>
    </Collapsible>
  );
}
