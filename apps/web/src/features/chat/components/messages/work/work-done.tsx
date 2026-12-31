import { endpoints } from "@company/shared";
import type { Change, Lookup, ProjectRef, SalesRef, TrashItem } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArchiveRestore,
  Blocks,
  Box,
  CircleDot,
  ChartColumn,
  ChevronRight,
  Clock,
  FilePen,
  FileText,
  Handshake,
  History,
  Laptop,
  ListCollapse,
  MessageSquareDot,
  MessageSquareShare,
  MessageSquareText,
  Monitor,
  NotebookPen,
  Paperclip,
  Plug,
  Search,
  Square,
  SquareTerminal,
  Tag,
  TextSearch,
  Trash2,
  Upload,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { use, useState } from "react";
import { Link } from "react-router";
import { ErrorText } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { agentsQuery } from "@/features/agents/api/queries";
import { agentNotePath } from "@/features/agents/model/agents";
import { commandQuery, stepResultsQuery } from "@/features/chat/api/queries";
import { SentFiles } from "@/features/chat/components/files";
import {
  aKind,
  changeName,
  commandName,
  conversationPath,
  shortCommand,
  summaryOf,
  troubleOf,
  withFilter,
  withoutOldLooks,
} from "@/features/chat/model/conversations";
import type { Work } from "@/features/chat/model/conversations";
import { TaskContext } from "@/features/chat/parts/thread-context";
import { customerPath, importPath, manyCustomers } from "@/features/customers/model/customers";
import { Markdown } from "@/features/editor/parts/markdown";
import { issuePath } from "@/features/issues/model/issues";
import { pagePath } from "@/features/pages/model/pages";
import { projectPath } from "@/features/projects/model/projects";
import { Whole } from "@/features/requests/parts/request-content";
import { skillPath } from "@/features/skills/model/skills";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";

type CommandResult = Extract<Work, { kind: "result" }> & {
  change: Extract<Change, { kind: "command" }>;
};
type CommandWork = Extract<Work, { kind: "running" }> | CommandResult;
const isCommand = (entry: Work): entry is CommandWork =>
  entry.kind === "running" || (entry.kind === "result" && entry.change?.kind === "command");

/** Its agent went on without it. */
const wasLeft = (entry: Work): entry is CommandResult =>
  isCommand(entry) && entry.kind === "result" && entry.change.outcome.kind === "running";

const line =
  "group/line flex w-fit max-w-full items-center gap-2 rounded-sm text-left outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50";
const link = "font-medium text-foreground underline underline-offset-4";
const chevron = "size-3.5 shrink-0 transition-transform group-data-panel-open/line:rotate-90";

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
      <CollapsibleTrigger className={line}>
        {activity ? <Spinner aria-hidden /> : null}
        <span className={activity ? "shimmer truncate" : "truncate"}>
          {activity ?? summaryOf(work)}
        </span>
        <ChevronRight aria-hidden className={chevron} />
      </CollapsibleTrigger>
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

function Opens({
  icon: Icon,
  label,
  isOpen = false,
  action,
  children,
}: {
  icon: LucideIcon;
  label: string;
  /** Stands beside the line. */
  action?: ReactNode;
  /** Only at first. */
  isOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <Collapsible defaultOpen={isOpen}>
      <div className="flex items-center gap-2">
        <CollapsibleTrigger className={line}>
          <Icon aria-hidden className="size-4 shrink-0" />
          <span className="min-w-0 truncate">{label}</span>
          <ChevronRight aria-hidden className={chevron} />
        </CollapsibleTrigger>
        {action}
      </div>
      <CollapsibleContent className="mt-2 max-h-96 overflow-y-auto rounded-lg border bg-muted/40 px-4 py-3">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * A command as it stands now. While it runs, anyone in the thread can stop it, also when its agent
 * went on without it. One that opened while it ran stays open once it has ended.
 */
function CommandLine({ entry }: { entry: CommandWork }) {
  const { workspace } = useShell();
  const conversationId = use(TaskContext)?.conversation.id ?? "";
  const client = useQueryClient();
  const awaited = entry.kind === "running" ? entry.command : null;
  const { id, command } = entry.kind === "running" ? entry.command : entry.change;
  const stored = entry.kind === "running" ? null : entry.change.outcome;
  const isLeft = wasLeft(entry);
  const query = commandQuery(workspace.id, conversationId, id);
  const { data: now } = useQuery({ ...query, enabled: isLeft });
  const stop = useMutation({
    mutationFn: () =>
      call(
        endpoints.stopCommand,
        { workspaceId: workspace.id, conversationId, commandId: id },
        null,
      ),
    onSuccess: (it) => client.setQueryData(query.queryKey, it),
  });
  const outcome = isLeft ? now?.outcome : (stored ?? { kind: "running" as const });
  const isRunning = outcome?.kind === "running" && !awaited?.isWaiting;
  const latest = awaited ?? (isLeft && now?.outcome.kind !== "unknown" ? now : null);
  return (
    <div className="grid grid-cols-1 gap-2">
      <Opens
        icon={SquareTerminal}
        label={
          awaited?.isWaiting
            ? `Waiting to run ${shortCommand(command)}`
            : commandName(command, outcome)
        }
        isOpen={awaited !== null}
        action={
          isRunning ? (
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Stop ${shortCommand(command)}`}
              disabled={stop.isPending}
              onClick={() => stop.mutate()}
            >
              <Square aria-hidden data-icon="inline-start" className="fill-current" />
              Stop
            </Button>
          ) : null
        }
      >
        <div className="grid gap-3">
          <pre
            aria-label="Command"
            className="font-mono text-xs wrap-anywhere whitespace-pre-wrap text-foreground"
          >
            {command}
          </pre>
          {(outcome && troubleOf(outcome)) ??
            (latest ? (
              <Output text={latest.output} isRunning={isRunning} />
            ) : entry.kind === "result" ? (
              <StepResult position={entry.position} place={0} isOutput />
            ) : null)}
        </div>
      </Opens>
      {stop.error ? <ErrorText>{explain(stop.error)}</ErrorText> : null}
    </div>
  );
}

/** The end of a long output is in sight, also while more of it arrives. */
const Output = ({ text, isRunning = false }: { text: string; isRunning?: boolean }) => (
  <div className="flex max-h-60 flex-col-reverse overflow-y-auto">
    <pre aria-label="Output" className="font-mono text-xs wrap-anywhere whitespace-pre-wrap">
      {text || (isRunning ? "No output yet" : "No output")}
    </pre>
  </div>
);

const icons = {
  search: Search,
  read: FileText,
  step: History,
  threads: TextSearch,
  thread: MessageSquareText,
  issues: Search,
  issue: CircleDot,
  projects: Search,
  project: Box,
  customers: Search,
  customer: Handshake,
  report: ChartColumn,
  skill: Blocks,
  skills: Blocks,
  routines: Clock,
  routine: Clock,
};
const counted = (count: number | null, one: string, many: string, hasMore = false) =>
  count === null
    ? ""
    : ` · ${count === 1 ? `1 ${one}` : `${count || "no"}${hasMore ? " or more" : ""} ${many}`}`;

function labelOf(lookup: Lookup): string {
  switch (lookup.kind) {
    case "search": {
      const { query, found, inSales, inRoutines } = lookup;
      const pages = found === 0 && inSales + inRoutines > 0 ? "" : counted(found, "page", "pages");
      return `Searched for “${query}”${pages}${inSales > 0 ? ` · ${inSales} in Sales` : ""}${inRoutines > 0 ? counted(inRoutines, "routine", "routines") : ""}`;
    }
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
    case "routines":
      return `Looked through its routines${counted(lookup.found, "routine", "routines")}`;
    case "routine":
      return lookup.routine
        ? `Read ${lookup.routine.name}`
        : lookup.isDone
          ? "Tried a routine that is not there"
          : "Opening a routine";
    case "issues": {
      const what =
        lookup.query === null ? "Looked through issues" : `Searched issues for “${lookup.query}”`;
      return `${withFilter(what, lookup.filter)}${counted(lookup.found, "issue", "issues")}`;
    }
    case "issue":
      return lookup.issue
        ? `Read ${lookup.issue.key} ${lookup.issue.title}`
        : lookup.isDone
          ? "Tried an issue that is not there"
          : "Opening an issue";
    case "projects": {
      const what =
        lookup.query === null
          ? `Looked through ${lookup.of}s`
          : `Searched ${lookup.of}s for “${lookup.query}”`;
      return `${withFilter(what, lookup.filter)}${counted(lookup.found, lookup.of, `${lookup.of}s`)}`;
    }
    case "project":
      return lookup.project
        ? `Read ${lookup.project.name}`
        : lookup.isDone
          ? `Tried ${aKind[lookup.of]} that is not there`
          : `Opening ${aKind[lookup.of]}`;
    case "customers": {
      const many = manyCustomers[lookup.of];
      const what =
        lookup.query === null ? `Looked through ${many}` : `Searched ${many} for “${lookup.query}”`;
      return `${withFilter(what, lookup.filter)}${counted(lookup.found, lookup.of, many)}`;
    }
    case "customer":
      return lookup.customer
        ? `Read ${lookup.customer.name}`
        : lookup.isDone
          ? `Tried a ${lookup.of} that is not there`
          : `Opening a ${lookup.of}`;
    case "report":
      return withFilter(`${lookup.isDone ? "Read" : "Reading"} the sales report`, lookup.filter);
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
      {lookup.kind === "issue" && lookup.issue ? <IssueLink {...lookup.issue} /> : null}
      {lookup.kind === "project" && lookup.project ? (
        <ProjectLink kind={lookup.of} {...lookup.project} />
      ) : null}
      {lookup.kind === "customer" && lookup.customer ? (
        <CustomerLink kind={lookup.of} {...lookup.customer} />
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

function IssueLink({ number, title }: { number: number; title: string }) {
  const { workspace } = useShell();
  return <OpenLink to={issuePath(workspace.id, number)}>Open {title}</OpenLink>;
}

function ProjectLink(project: ProjectRef) {
  const { workspace } = useShell();
  const { name } = project;
  return <OpenLink to={projectPath(workspace.id, project)}>Open {name}</OpenLink>;
}

function CustomerLink(customer: SalesRef) {
  const { workspace } = useShell();
  const { name } = customer;
  return <OpenLink to={customerPath(workspace.id, customer)}>Open {name}</OpenLink>;
}

function ImportLink({ importId }: { importId: string }) {
  const { workspace } = useShell();
  return <OpenLink to={importPath(workspace.id, importId)}>Open the import</OpenLink>;
}

function ItemLink({ item }: { item: TrashItem }) {
  switch (item.kind) {
    case "issue":
      return <IssueLink {...item} />;
    case "project":
    case "objective":
      return <ProjectLink {...item} />;
    case "company":
    case "contact":
    case "deal":
      return <CustomerLink {...item} />;
  }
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
  if (change.kind === "picture") {
    return <SentFiles files={[change.file]} isMine={false} />;
  }
  if (change.kind === "browser") {
    return (
      <Opens icon={Monitor} label={change.title}>
        <StepResult position={position} place={0} isOutput />
      </Opens>
    );
  }
  if (change.kind === "connected") {
    return (
      <Opens icon={Plug} label={changeName(change, null, workspace.name)}>
        <StepResult position={position} place={0} status={change.status} />
      </Opens>
    );
  }
  if (change.kind === "mac") {
    return (
      <Opens icon={Laptop} label={changeName(change, null, workspace.name)}>
        <StepResult position={position} place={0} isOutput />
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
  if (change.kind === "issue") {
    return (
      <Opens icon={CircleDot} label={change.text}>
        {change.issue ? <IssueLink {...change.issue} /> : null}
        <StepResult position={position} place={0} />
      </Opens>
    );
  }
  if (change.kind === "project") {
    return (
      <Opens icon={Box} label={change.text}>
        {change.project ? <ProjectLink {...change.project} /> : null}
        <StepResult position={position} place={0} />
      </Opens>
    );
  }
  if (change.kind === "customer") {
    return (
      <Opens icon={Handshake} label={change.text}>
        {change.customer ? <CustomerLink {...change.customer} /> : null}
        <StepResult position={position} place={0} />
      </Opens>
    );
  }
  if (change.kind === "salesImport") {
    return (
      <Opens icon={Upload} label={change.text}>
        {change.importId ? <ImportLink importId={change.importId} /> : null}
        <StepResult position={position} place={0} />
      </Opens>
    );
  }
  if (change.kind === "salesSettings") {
    return (
      <Opens icon={Handshake} label={change.text}>
        <StepResult position={position} place={0} />
      </Opens>
    );
  }
  if (change.kind === "trash") {
    return (
      <Opens icon={change.did === "trashed" ? Trash2 : ArchiveRestore} label={change.text}>
        {change.item ? <ItemLink item={change.item} /> : null}
        <StepResult position={position} place={0} />
      </Opens>
    );
  }
  if (change.kind === "routine") {
    return (
      <Opens icon={Clock} label={change.text}>
        <StepResult position={position} place={0} />
      </Opens>
    );
  }
  if (change.kind === "label") {
    return (
      <Opens icon={Tag} label={change.text}>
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
  if (change.kind === "file" || change.kind === "file_failed") {
    return <PlainLine icon={Paperclip} label={changeName(change, null, workspace.name)} />;
  }
  const isYours = change.about === me.user.id;
  const name = isYours ? null : (conversation?.names[change.about] ?? "someone");
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <PlainLine icon={NotebookPen} label={changeName(change, name, workspace.name)} />
      {isYours && conversation ? (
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
  /** Plain text from a command or a browser page. */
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
