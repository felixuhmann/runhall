import type { Lookup } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, FileText, History, ListCollapse, Search } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { use } from "react";
import { TaskContext } from "@/components/chat/task-group";
import { Link } from "react-router";
import { ErrorText } from "@/components/feedback";
import { Markdown } from "@/components/markdown";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { summaryOf } from "@/lib/ask";
import type { Work } from "@/lib/ask";
import { explain } from "@/lib/messages";
import { pagePath } from "@/lib/pages";
import { stepResultsQuery } from "@/lib/queries";
import { useShell } from "@/routes/shell";

const line =
  "group/line flex w-fit max-w-full items-center gap-2 rounded-sm text-left outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50";
const chevron = "size-3.5 shrink-0 transition-transform group-data-panel-open/line:rotate-90";

/** One line that says what Ask does or did. It opens to every step. */
export function WorkDone({ work, activity }: { work: Array<Work>; activity: string | undefined }) {
  const { workspace } = useShell();
  const shown = work.filter((it) => it.kind === "summary" || it.text || it.lookups.length);
  if (!shown.length) {
    return null;
  }
  return (
    <Collapsible className="text-sm text-muted-foreground">
      <CollapsibleTrigger className={line}>
        {activity ? <Spinner aria-hidden /> : null}
        <span className={activity ? "shimmer truncate" : "truncate"}>
          {activity ?? summaryOf(work)}
        </span>
        <ChevronRight aria-hidden className={chevron} />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ol aria-label="Steps" className="mt-3 grid gap-3 border-l pl-4">
          {shown.map((entry, index) =>
            entry.kind === "summary" ? (
              <li key={index}>
                <Opens
                  icon={ListCollapse}
                  label={`From here on, Ask worked with a summary of the first ${
                    entry.count === 1 ? "step" : `${entry.count} steps`
                  }`}
                >
                  <Markdown workspaceId={workspace.id} text={entry.text} />
                </Opens>
              </li>
            ) : (
              <li key={index} className="grid gap-2">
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

function Opens({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon;
  label: string;
  children: ReactNode;
}) {
  return (
    <Collapsible>
      <CollapsibleTrigger className={line}>
        <Icon aria-hidden className="size-4 shrink-0" />
        <span className="min-w-0 wrap-anywhere">{label}</span>
        <ChevronRight aria-hidden className={chevron} />
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2 max-h-96 overflow-y-auto rounded-lg border bg-muted/40 px-4 py-3">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}

const icons = { search: Search, read: FileText, step: History };

function labelOf(lookup: Lookup): string {
  switch (lookup.kind) {
    case "search": {
      const { query, found } = lookup;
      const pages = found === null ? "" : ` · ${found === 1 ? "1 page" : `${found || "no"} pages`}`;
      return `Searched for “${query}”${pages}`;
    }
    case "read":
      return lookup.page
        ? `Read ${lookup.page.title}`
        : lookup.isDone
          ? "Tried a page that is not there"
          : "Opening a page";
    case "step":
      return "Read an earlier step again";
  }
}

/** Once its step is finished, a lookup opens to show what the model got. */
function LookupLine({
  lookup,
  position,
  place,
}: {
  lookup: Lookup;
  position: number | undefined;
  place: number;
}) {
  const { workspace } = useShell();
  const Icon = icons[lookup.kind];
  if (position === undefined) {
    return (
      <p className="flex items-center gap-2">
        <Icon aria-hidden className="size-4 shrink-0" />
        <span className="min-w-0 wrap-anywhere">{labelOf(lookup)}</span>
      </p>
    );
  }
  return (
    <Opens icon={Icon} label={labelOf(lookup)}>
      {lookup.kind === "read" && lookup.page ? (
        <p className="mb-3">
          <Link
            to={pagePath(workspace.id, lookup.page.id)}
            className="font-medium text-foreground underline underline-offset-4"
          >
            Open {lookup.page.title}
          </Link>
        </p>
      ) : null}
      <StepResult position={position} place={place} />
    </Opens>
  );
}

function StepResult({ position, place }: { position: number; place: number }) {
  const { workspace } = useShell();
  const conversationId = use(TaskContext)?.conversation.id ?? "";
  const { data, error } = useQuery(stepResultsQuery(workspace.id, conversationId, position));
  if (error && !data) {
    return <ErrorText>{explain(error)}</ErrorText>;
  }
  return data ? (
    <Markdown workspaceId={workspace.id} text={data.results[place] ?? ""} />
  ) : (
    <Spinner />
  );
}
