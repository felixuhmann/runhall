import { ListCollapse } from "lucide-react";
import { useState } from "react";
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { ChangeLine } from "@/features/chat/components/messages/work/change-line";
import { CommandLine } from "@/features/chat/components/messages/work/command-line";
import { LookupLine } from "@/features/chat/components/messages/work/lookup-line";
import { Opens, OpensLine } from "@/features/chat/components/messages/work/opens";
import type { Work } from "@/features/chat/model/messages";
import { summaryOf } from "@/features/chat/model/summary";
import { commandOf, isCommand, wasLeft, withoutOldLooks } from "@/features/chat/model/work";
import { Markdown } from "@/features/editor/parts/markdown";
import { useShell } from "@/hooks/use-shell";

/** One line that says what the agent does or did. It opens to every step. */
export function WorkDone({ work, activity }: { work: Array<Work>; activity: string | undefined }) {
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
          {shown.map((entry, index) => (
            <li
              key={commandOf(entry) ?? index}
              className={entry.kind === "step" ? "grid grid-cols-1 gap-2" : undefined}
            >
              <Entry entry={entry} />
            </li>
          ))}
        </ol>
      </CollapsibleContent>
    </Collapsible>
  );
}

function Entry({ entry }: { entry: Work }) {
  const { workspace } = useShell();
  if (isCommand(entry)) {
    return <CommandLine entry={entry} />;
  }
  if (entry.kind === "result") {
    return entry.change && entry.change.kind !== "command" ? (
      <ChangeLine change={entry.change} position={entry.position} />
    ) : null;
  }
  if (entry.kind === "summary") {
    const steps = entry.count === 1 ? "step" : `${entry.count} steps`;
    return (
      <Opens
        icon={ListCollapse}
        label={`From here on, the agent worked with a summary of the first ${steps}`}
      >
        <Markdown workspaceId={workspace.id} text={entry.text} />
      </Opens>
    );
  }
  return (
    <>
      {entry.text ? <Markdown workspaceId={workspace.id} text={entry.text} /> : null}
      {entry.lookups.map((lookup, place) => (
        <LookupLine
          key={place}
          lookup={lookup}
          position={"position" in entry ? entry.position : undefined}
          place={place}
        />
      ))}
    </>
  );
}
