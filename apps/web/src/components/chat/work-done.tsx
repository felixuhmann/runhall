import type { Change, CommandOutcome, Lookup } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import {
  Blocks,
  ChevronRight,
  FilePen,
  FileText,
  History,
  ListCollapse,
  MessageSquareDot,
  MessageSquareShare,
  MessageSquareText,
  NotebookPen,
  Paperclip,
  Plug,
  Search,
  SquareTerminal,
  TextSearch,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { use, useState } from "react";
import { Whole } from "@/components/chat/request-content";
import { TaskContext } from "@/components/chat/task-group";
import { Link } from "react-router";
import { ErrorText } from "@/components/feedback";
import { Markdown } from "@/components/markdown";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { agentNotePath } from "@/lib/agents";
import {
  changeName,
  conversationPath,
  shortCommand,
  summaryOf,
  troubleOf,
  withoutOldLooks,
} from "@/lib/ask";
import type { Work } from "@/lib/ask";
import { explain } from "@/lib/messages";
import { pagePath } from "@/lib/pages";
import { agentsQuery, stepResultsQuery } from "@/lib/queries";
import { skillPath } from "@/lib/skills";
import { useShell } from "@/routes/shell";

const line =
  "group/line flex w-fit max-w-full items-center gap-2 rounded-sm text-left outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50";
const link = "font-medium text-foreground underline underline-offset-4";
const chevron = "size-3.5 shrink-0 transition-transform group-data-panel-open/line:rotate-90";

/** One line that says what Ask does or did. It opens to every step. */
export function WorkDone({ work, activity }: { work: Array<Work>; activity: string | undefined }) {
  const { workspace } = useShell();
  // Right after Stop there is nothing to show until the last command says how it ended.
  const [isOpen, setIsOpen] = useState(false);
  const shown = withoutOldLooks(work).filter(
    (it) => it.kind !== "step" || it.text || it.lookups.length,
  );
  if (!shown.length) {
    return null;
  }
  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen} className="text-sm text-muted-foreground">
      <CollapsibleTrigger className={line}>
        {activity ? <Spinner aria-hidden /> : null}
        <span className={activity ? "shimmer truncate" : "truncate"}>
          {activity ?? summaryOf(work)}
        </span>
        <ChevronRight aria-hidden className={chevron} />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ol aria-label="Steps" className="mt-3 grid grid-cols-1 gap-3 border-l pl-4">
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
            ) : entry.kind === "running" ? (
              <li key={entry.command.id}>
                <CommandLine
                  label={`Running ${shortCommand(entry.command.command)}`}
                  command={entry.command.command}
                >
                  <Output text={entry.command.output} />
                </CommandLine>
              </li>
            ) : entry.kind === "result" ? (
              <li key={entry.change?.kind === "command" ? entry.change.id : index}>
                {entry.change?.kind === "command" ? (
                  <CommandLine
                    label={changeName(entry.change, null, workspace.name)}
                    command={entry.change.command}
                    outcome={entry.change.outcome}
                  >
                    <StepResult position={entry.position} place={0} isOutput />
                  </CommandLine>
                ) : entry.change ? (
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

function Opens({
  icon: Icon,
  label,
  isOpen = false,
  children,
}: {
  icon: LucideIcon;
  label: string;
  /** Only at first. */
  isOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <Collapsible defaultOpen={isOpen}>
      <CollapsibleTrigger className={line}>
        <Icon aria-hidden className="size-4 shrink-0" />
        <span className="truncate">{label}</span>
        <ChevronRight aria-hidden className={chevron} />
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2 max-h-96 overflow-y-auto rounded-lg border bg-muted/40 px-4 py-3">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}

/** A command under way is open, and stays open once it has ended. */
const CommandLine = ({
  label,
  command,
  outcome,
  children,
}: {
  label: string;
  command: string;
  /** Absent while the agent waits for it. If the computer was off, the reason takes the place of the output. */
  outcome?: CommandOutcome;
  children: ReactNode;
}) => (
  <Opens icon={SquareTerminal} label={label} isOpen={!outcome}>
    <div className="grid gap-3">
      <pre
        aria-label="Command"
        className="font-mono text-xs whitespace-pre-wrap text-foreground wrap-anywhere"
      >
        {command}
      </pre>
      {(outcome && troubleOf(outcome)) ?? children}
    </div>
  </Opens>
);

/** The end of a long output is in sight, also while more of it arrives. */
const Output = ({ text }: { text: string }) => (
  <div className="flex max-h-60 flex-col-reverse overflow-y-auto">
    <pre aria-label="Output" className="font-mono text-xs whitespace-pre-wrap wrap-anywhere">
      {text || "No output yet"}
    </pre>
  </div>
);

const icons = {
  search: Search,
  read: FileText,
  step: History,
  threads: TextSearch,
  thread: MessageSquareText,
  skill: Blocks,
  skills: Blocks,
};
const counted = (count: number | null, one: string, many: string, hasMore = false) =>
  count === null
    ? ""
    : ` · ${count === 1 ? `1 ${one}` : `${count || "no"}${hasMore ? " or more" : ""} ${many}`}`;

function labelOf(lookup: Lookup): string {
  switch (lookup.kind) {
    case "search":
      return `Searched for “${lookup.query}”${counted(lookup.found, "page", "pages")}`;
    case "read":
      return lookup.page
        ? `Read ${lookup.page.title}`
        : lookup.isDone
          ? "Tried a page that is not there"
          : "Opening a page";
    case "step":
      return "Read an earlier step again";
    case "threads": {
      const what =
        lookup.query === null ? "Looked through threads" : `Searched threads for “${lookup.query}”`;
      return `${what}${counted(lookup.found, "thread", "threads", lookup.hasMore)}`;
    }
    case "thread":
      return lookup.thread
        ? `Read “${lookup.thread.title}”`
        : lookup.isDone
          ? "Tried a thread that is not there"
          : "Opening a thread";
    case "skill": {
      const { name, file, skill, isDone } = lookup;
      if (!skill) {
        return isDone ? `Tried ${file ?? "a skill"} that is not there` : `Loading ${name}`;
      }
      if ("server" in skill) {
        return file
          ? `Read ${file} of ${skill.name} from ${skill.server}`
          : `Read ${skill.name} from ${skill.server}`;
      }
      return file
        ? `Read ${file} of ${skill.name}, version ${skill.version}`
        : `Used ${skill.name}, version ${skill.version}`;
    }
    case "skills":
      return `Looked for skills about “${lookup.query}”${counted(lookup.found, "skill", "skills")}`;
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
    return <PlainLine icon={Icon} label={labelOf(lookup)} />;
  }
  return (
    <Opens icon={Icon} label={labelOf(lookup)}>
      {lookup.kind === "read" && lookup.page ? (
        <OpenLink to={pagePath(workspace.id, lookup.page.id)}>Open {lookup.page.title}</OpenLink>
      ) : null}
      {lookup.kind === "thread" && lookup.thread ? <ThreadLink {...lookup.thread} /> : null}
      {lookup.kind === "skill" && lookup.skill && !("server" in lookup.skill) ? (
        <OpenLink to={skillPath(workspace.id, lookup.skill.id)}>Open {lookup.skill.name}</OpenLink>
      ) : null}
      <StepResult position={position} place={place} />
    </Opens>
  );
}

/** What it read or wrote stays here for everyone, also without the roles of the other agent. */
function ThreadLink({ id, agentId }: { id: string; agentId: string }) {
  const { workspace } = useShell();
  const { data: agents } = useQuery(agentsQuery(workspace.id));
  return agents && !agents.some((it) => it.id === agentId && it.canUse) ? (
    <p className="mb-3">You cannot open it</p>
  ) : (
    <OpenLink to={conversationPath(workspace.id, agentId, id)}>Open the thread</OpenLink>
  );
}

const PlainLine = ({ icon: Icon, label }: { icon: LucideIcon; label: string }) => (
  <p className="flex items-center gap-2">
    <Icon aria-hidden className="size-4 shrink-0" />
    <span className="min-w-0 wrap-anywhere">{label}</span>
  </p>
);

const OpenLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <p className="mb-3">
    <Link to={to} className={link}>
      {children}
    </Link>
  </p>
);

/** What an agent changed. A thread never shows what a note says, only the way to it for its person. */
function ChangeLine({
  change,
  position,
}: {
  change: Exclude<Change, { kind: "command" }>;
  position: number;
}) {
  const { me, workspace } = useShell();
  const conversation = use(TaskContext)?.conversation;
  if (change.kind === "connected") {
    return (
      <Opens icon={Plug} label={changeName(change, null, workspace.name)}>
        <StepResult position={position} place={0} status={change.status} />
      </Opens>
    );
  }
  if (change.kind === "page") {
    return (
      <Opens icon={FilePen} label={changeName(change, null, workspace.name)}>
        {change.page ? (
          <OpenLink to={pagePath(workspace.id, change.page.id)}>Open {change.page.title}</OpenLink>
        ) : null}
        <StepResult position={position} place={0} />
      </Opens>
    );
  }
  if (change.kind === "thread") {
    return (
      <Opens icon={MessageSquareShare} label={changeName(change, null, workspace.name)}>
        {change.thread ? <ThreadLink {...change.thread} /> : null}
        <StepResult position={position} place={0} />
      </Opens>
    );
  }
  if (change.kind === "organized") {
    return <PlainLine icon={MessageSquareDot} label={change.text} />;
  }
  if (change.kind === "file") {
    return <PlainLine icon={Paperclip} label={changeName(change, null, workspace.name)} />;
  }
  const isYours = change.about === me.user.id;
  const name = isYours ? null : (conversation?.names[change.about] ?? "someone");
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <PlainLine icon={NotebookPen} label={changeName(change, name, workspace.name)} />
      {isYours && conversation?.agent ? (
        <Link to={agentNotePath(workspace.id, conversation.agent.id)} className={link}>
          Open the note
        </Link>
      ) : null}
    </div>
  );
}

function StepResult({
  position,
  place,
  status,
  isOutput = false,
}: {
  position: number;
  place: number;
  status?: Extract<Change, { kind: "connected" }>["status"];
  /** What a command wrote, which is no Markdown. */
  isOutput?: boolean;
}) {
  const { workspace } = useShell();
  const conversationId = use(TaskContext)?.conversation.id ?? "";
  const { data, error } = useQuery(stepResultsQuery(workspace.id, conversationId, position));
  if (error && !data) {
    return <ErrorText>{explain(error)}</ErrorText>;
  }
  if (data && status) {
    if (status === "unknown" || status === "blocked") {
      return <p className="wrap-anywhere">{data.results[place]}</p>;
    }
    return <Whole label="Server reply" text={data.results[place] ?? ""} />;
  }
  if (data && isOutput) {
    return <Output text={data.results[place] ?? ""} />;
  }
  return data ? (
    <Markdown workspaceId={workspace.id} text={data.results[place] ?? ""} />
  ) : (
    <Spinner />
  );
}
