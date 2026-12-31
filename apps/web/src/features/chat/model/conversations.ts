import { answerIn, isPlanPause, isUnderWay, salesKind } from "@company/shared";
import type {
  Change,
  CommandOutcome,
  Conversation,
  ConversationEvent,
  Lookup,
  PauseReason,
  ProjectKind,
  ReaderNames,
  Run,
  SalesKind,
  ThreadFile,
} from "@company/shared";
import { agentPath, agentsPath } from "@/features/agents/model/agents";
import { manyCustomers } from "@/features/customers/model/customers";
import { ownComputer } from "@/features/devices/model/wording";
import { mergeRequests } from "@/features/requests/model/requests";
import type { RunBegan } from "@/features/routines/model/routines";
import { formatNames } from "@/lib/format/names";
import { pauseText } from "./pauses.ts";
import { commandProblems } from "./work-text.ts";

export const conversationPath = (workspaceId: string, agentId: string, conversationId: string) =>
  `${agentPath(workspaceId, agentId)}/threads/${conversationId}`;

/** The same thread between the threads of all agents. */
export const threadAmongAllPath = (workspaceId: string, conversationId: string) =>
  `${agentsPath(workspaceId)}/threads/${conversationId}`;

const hasEnded = ({ status }: Run) => status === "complete" || status === "stopped";

/** Events never change, so it does not matter which are older. `isKept` decides that for a run. */
function merge(
  saved: Conversation | undefined,
  update: Conversation,
  isKept: (known: Run, news: Run) => boolean,
): Conversation {
  const events = new Map(
    [...(saved?.events ?? []), ...update.events].map((event) => [event.position, event]),
  );
  const runs = new Map(
    (saved ? [...saved.earlier, saved.run] : []).map((known) => [known.id, known]),
  );
  for (const news of [...update.earlier, update.run]) {
    const known = runs.get(news.id);
    runs.set(news.id, known && isKept(known, news) ? known : news);
  }
  const earlier = [...runs.values()];
  const run = earlier.pop() ?? update.run;
  return {
    id: update.id,
    tasks: update.tasks,
    requests: mergeRequests(saved?.requests ?? [], update.requests),
    agent: update.agent,
    shared: update.shared,
    // An update names only who wrote what it brings.
    names: { ...saved?.names, ...update.names },
    model: update.model,
    device: update.device,
    events: [...events.values()].toSorted((a, b) => a.position - b.position),
    earlier,
    run,
    isLookingBack: update.isLookingBack,
  };
}

/** Adds what the stream says is new. A run that has ended stays as it is. */
export const mergeConversation = (saved: Conversation | undefined, update: Conversation) =>
  merge(saved, update, (known, news) => hasEnded(known) && news.status !== "stopped");

/** Adds a response, which can be late. While a run is under way, its stream knows better. */
export const mergeResponse = (saved: Conversation | undefined, response: Conversation) =>
  merge(
    saved,
    response,
    (known, news) =>
      (hasEnded(known) && news.status !== "stopped") ||
      (isUnderWay(known.status) && !hasEnded(news)),
  );

/** What begins a run without a question. The first two also come in the middle of one. */
const beginsRun = (event: ConversationEvent) =>
  event.kind === "results" || event.kind === "decided" || event.kind === "company";
/** What the agent learned, and who took it back. */
export type Learned = Extract<ConversationEvent, { kind: "learned" }> & { undoneBy: string | null };
/** A message of a private thread that someone shared as this one. */
export type Copied = Extract<ConversationEvent, { kind: "copied" }>;
type Said = Exclude<ConversationEvent, { kind: "learned" | "undone" }>;
const isSaid = (event: ConversationEvent): event is Said =>
  event.kind !== "learned" && event.kind !== "undone";

export type Turn = ReturnType<typeof turnsOf>[number];
type Entry = Turn["entries"][number];

/**
 * Each question or run of a routine with what followed it, oldest first. A shared thread can open with
 * words for a teammate, which then stand where a question would.
 */
export function turnsOf({ events, earlier, run }: Conversation) {
  const runs = [...earlier, run];
  const starts: Array<number> = [];
  for (const [index, event] of events.entries()) {
    if (
      event.position === 1 ||
      event.kind === "question" ||
      event.kind === "routine" ||
      (beginsRun(event) && event.runId === runs[starts.length]?.id)
    ) {
      starts.push(index);
    }
  }
  return runs.map((it, index) => {
    const own = events.slice(starts[index], starts[index + 1]);
    /** Its person went on without the device, so the run below has its end. */
    const isLeft = events[starts[index + 1] ?? -1]?.kind === "company";
    return { run: it, isLeft, ...turnOf(own, it, events) };
  });
}

function turnOf(happened: Array<ConversationEvent>, run: Run, all: Array<ConversationEvent>) {
  const own = happened.filter(isSaid);
  const { draft } = run;
  const answer = answerIn(own, run);
  const asked = own.find((event) => event.kind === "question" || event.kind === "task");
  const end = answer ?? own.find((event) => event.kind === "stopped");
  const isAfter = (event: Said) =>
    event.kind === "note" && end !== undefined && event.position > end.position;
  const entries = own.flatMap((event) => {
    if (
      event.kind === "question" ||
      event.kind === "task" ||
      (event.kind === "result" && !event.change) ||
      event.kind === "decided" ||
      event.kind === "copied" ||
      event.kind === "routine" ||
      event === answer ||
      isAfter(event)
    ) {
      return [];
    }
    if (event.kind === "stopped") {
      const { position, change } = event;
      return change ? { position, kind: "result" as const, change } : [];
    }
    return event.kind === "summary"
      ? {
          kind: event.kind,
          text: event.text,
          count: all.filter(({ kind, position }) => kind === "step" && position <= event.upTo)
            .length,
        }
      : event;
  });
  const isDraftWork = draft !== null && draft.lookups.length > 0;
  const command = draft?.command;
  return {
    /** What came along from a private thread, before anything was said here. */
    history: own.filter((event) => event.kind === "copied"),
    /** What a run of a routine began with. */
    began: own.find((event) => event.kind === "routine"),
    /** Absent when the thread opened with words for a teammate, and nothing was asked yet. */
    question: asked?.text,
    isReport: own[0] !== undefined && (beginsRun(own[0]) || own[0].kind === "routine"),
    by: asked?.by,
    for: asked?.for,
    skills: asked?.kind === "question" ? asked.skills : undefined,
    files: asked?.files ?? [],
    /** What teammates wrote to each other once the work had ended. */
    after: own.flatMap((event) => (event.kind === "note" && isAfter(event) ? [event] : [])),
    /** Someone can take one back much later, while the thread goes on. */
    learned: happened.flatMap((event): Array<Learned> => {
      if (event.kind !== "learned") {
        return [];
      }
      const undone = all.find((it) => it.kind === "undone" && it.lesson === event.position);
      return [{ ...event, undoneBy: undone?.kind === "undone" ? undone.by : null }];
    }),
    entries: command
      ? [...entries, { kind: "running" as const, command }]
      : isDraftWork
        ? [...entries, { ...draft, kind: "step" as const }]
        : entries,
    answer: answer?.text,
    partial:
      (isDraftWork ? null : draft?.text) ?? own.find((event) => event.kind === "stopped")?.text,
  };
}

/** A skill that a message started with `/`. */
export type Started = Extract<ConversationEvent, { kind: "question" }>["skills"][number];
export type Work = Extract<Entry, { kind: "step" | "summary" | "result" | "running" }>;
export type ChatMessage =
  | {
      id: string;
      role: "user";
      text: string;
      /** Who wrote it. Absent while it is being sent. */
      by?: string | undefined;
      /** The person an agent works for that wrote it. */
      for?: string | null | undefined;
      files?: Array<ThreadFile> | undefined;
      skills?: Array<Started> | undefined;
      /** The teammates it is for, or nobody when an agent left it. Then it started nothing. */
      to?: Array<string> | undefined;
      /** The tasks whose results came back here, instead of words. The agent goes on with them. */
      results?: Extract<ConversationEvent, { kind: "results" }> | undefined;
      /** The model of the workspace that its person went on with, instead of words. */
      company?: string | undefined;
      /** What was shared from a private thread, instead of words. */
      history?: Array<Copied> | undefined;
      /** What a run of a routine began with, instead of words. */
      began?: RunBegan | undefined;
    }
  | {
      id: string;
      role: "assistant";
      /** What was done since the message above. */
      work: Array<Work>;
      text: string;
      /** Why it paused here, before someone continued, and who did. */
      continued?: { reason: PauseReason; by: string } | undefined;
      /** Only the last message of a question says how that ended. */
      ending?: Turn;
    };

/** The conversation as people read it. What someone adds during the work splits it in two. */
export const messagesOf = (turns: Array<Turn>): Array<ChatMessage> =>
  turns.flatMap((turn) => {
    const { run, history, began, question, by, files, skills, after, entries, answer, partial } =
      turn;
    if (question === undefined && !turn.isReport) {
      const notes = entries.flatMap((entry) => (entry.kind === "note" ? [said(run, entry)] : []));
      return history.length > 0
        ? [{ id: `${run.id}-history`, role: "user", text: "", history }, ...notes]
        : notes;
    }
    const messages: Array<ChatMessage> =
      question === undefined
        ? began
          ? [{ id: `${run.id}-routine`, role: "user", text: "", began }]
          : []
        : [
            {
              id: `${run.id}-question`,
              role: "user",
              text: question,
              by,
              for: turn.for,
              files,
              skills,
            },
          ];
    let work: Array<Work> = [];
    for (const entry of entries) {
      if (
        entry.kind === "step" ||
        entry.kind === "summary" ||
        entry.kind === "result" ||
        entry.kind === "running"
      ) {
        work.push(entry);
        continue;
      }
      const continued =
        entry.kind === "continued" ? { reason: entry.reason, by: entry.by } : undefined;
      if (work.length > 0 || continued) {
        const id = `${run.id}-${entry.position}-work`;
        messages.push({
          id,
          role: "assistant",
          work,
          text: "",
          continued,
        });
        work = [];
      }
      if (entry.kind === "results") {
        const id = `${run.id}-${entry.position}-results`;
        messages.push({ id, role: "user", text: "", results: entry });
      } else if (entry.kind === "company") {
        const id = `${run.id}-company`;
        messages.push({ id, role: "user", text: "", company: entry.model });
      } else if (entry.text !== null) {
        messages.push(said(run, entry));
      }
    }
    messages.push({
      id: run.id,
      role: "assistant",
      work,
      text: answer ?? partial ?? "",
      ending: turn,
    });
    return [...messages, ...after.map((note) => said(run, note))];
  });

/**
 * The answer that Continue and what goes on right now belong to. Words for a teammate can follow
 * it, and the run is still the one that waits.
 */
export const latestAnswer = (messages: Array<ChatMessage>) =>
  messages.findLast(({ role }) => role === "assistant");

/** Who writes in a shared thread, and which of them reads this. */
export interface Authors {
  me: string;
  names: Record<string, string>;
}

/** Who wrote a message, also when an agent did for a person. */
export const writerIn = (
  names: Record<string, string>,
  { by, for: person }: { by: string; for: string | null },
) => {
  const name = names[by] ?? "Someone";
  return person ? `${name}, working for ${names[person] ?? "someone"}` : name;
};

/** Who did something, for one reader. Only a shared thread has names. */
export const nameFor = (by: string, authors: Authors | undefined) =>
  !authors || by === authors.me ? "You" : (authors.names[by] ?? "Someone");

const said = (
  run: Run,
  entry: Extract<Entry, { kind: "message" | "note" | "continued" }>,
): ChatMessage => ({
  id: `${run.id}-${entry.position}`,
  role: "user",
  text: entry.text ?? "",
  by: entry.by,
  for: entry.kind === "continued" ? null : entry.for,
  skills: entry.kind === "note" ? undefined : entry.skills,
  files: entry.files,
  to: entry.kind === "note" ? entry.to : undefined,
});

const commandOf = (entry: Work): string | null =>
  entry.kind === "running"
    ? entry.command.id
    : entry.kind === "result" && entry.change?.kind === "command"
      ? entry.change.id
      : null;

/** Each command once, as it stood at the last look. */
export const withoutOldLooks = (work: Array<Work>) =>
  work.filter((entry, index) => {
    const id = commandOf(entry);
    return id === null || !work.slice(index + 1).some((later) => commandOf(later) === id);
  });

/** The files that the agent attached to its answer. */
export const attachedIn = (work: Array<Work>): Array<ThreadFile> =>
  work.flatMap((entry) =>
    entry.kind === "result" && entry.change?.kind === "file" ? [entry.change.file] : [],
  );

/** Such as “read 2 companies”, with each of them once. */
const customersIn = (all: Array<{ kind: SalesKind; id: string }>, verb: string) =>
  salesKind.options.map((kind) => {
    const { size } = new Set(all.flatMap((it) => (it.kind === kind ? [it.id] : [])));
    return size > 0 && `${verb} ${size === 1 ? `1 ${kind}` : `${size} ${manyCustomers[kind]}`}`;
  });

/** What was done, in a few words. */
export function summaryOf(work: Array<Work>): string {
  const lookups = work.flatMap((entry) => (entry.kind === "step" ? entry.lookups : []));
  const searches = lookups.filter(({ kind }) =>
    ["search", "threads", "issues", "projects", "customers"].includes(kind),
  ).length;
  const pages = new Set(
    lookups.flatMap((lookup) => (lookup.kind === "read" && lookup.page ? [lookup.page.id] : [])),
  ).size;
  const read = new Set(
    lookups.flatMap((it) => (it.kind === "thread" && it.thread ? [it.thread.id] : [])),
  ).size;
  const issues = new Set(
    lookups.flatMap((it) => (it.kind === "issue" && it.issue ? [it.issue.number] : [])),
  ).size;
  const opened = (of: ProjectKind) =>
    new Set(
      lookups.flatMap((it) =>
        it.kind === "project" && it.of === of && it.project ? [it.project.id] : [],
      ),
    ).size;
  const [projects, objectives] = [opened("project"), opened("objective")];
  const readCustomers = customersIn(
    lookups.flatMap((it) =>
      it.kind === "customer" && it.customer ? [{ kind: it.of, id: it.customer.id }] : [],
    ),
    "read",
  );
  const changes = work.flatMap((entry) =>
    entry.kind === "result" && entry.change ? [entry.change] : [],
  );
  const written = new Set(
    changes.flatMap((change) => (change.kind === "page" && change.page ? [change.page.id] : [])),
  ).size;
  const saved = (did: "created" | "changed" | "commented") =>
    new Set(
      changes.flatMap((change) =>
        change.kind === "issue" && change.did === did && change.issue ? [change.issue.number] : [],
      ),
    ).size;
  const [created, changed, commented] = [saved("created"), saved("changed"), saved("commented")];
  const didToProjects = (did: "created" | "changed" | "posted", verb: string) =>
    (["project", "objective"] as const).map((of) => {
      const { size } = new Set(
        changes.flatMap((change) =>
          change.kind === "project" && change.did === did && change.project?.kind === of
            ? [change.project.id]
            : [],
        ),
      );
      return size > 0 && `${verb} ${size === 1 ? `1 ${of}` : `${size} ${of}s`}`;
    });
  const didToCustomers = (did: "created" | "changed" | "logged" | "merged", verb: string = did) =>
    customersIn(
      changes.flatMap((it) =>
        it.kind === "customer" && it.did === did && it.customer ? [it.customer] : [],
      ),
      verb,
    );
  const inTrash = (did: "trashed" | "restored") =>
    changes.filter((it) => it.kind === "trash" && it.did === did && it.item).length;
  const [trashed, restored] = [inTrash("trashed"), inTrash("restored")];
  const imported = (did: "imported" | "undone") =>
    changes.filter((it) => it.kind === "salesImport" && it.did === did && it.importId).length;
  const labels = changes.filter((it) => it.kind === "label" && it.isDone).length;
  const threads = (isNew: boolean) =>
    new Set(
      changes.flatMap((change) =>
        change.kind === "thread" && change.isNew === isNew && change.thread
          ? [change.thread.id]
          : [],
      ),
    ).size;
  const [wroteTo, started] = [threads(false), threads(true)];
  const skills = new Set(
    lookups.flatMap((lookup) => (lookup.kind === "skill" && lookup.skill ? [lookup.skill.id] : [])),
  ).size;
  const commands = changes.filter((change) => change.kind === "command");
  const ran = new Set(
    commands.flatMap(({ id, outcome }) => (outcome.kind === "not_run" ? [] : [id])),
  ).size;
  const failed = commands.filter(({ outcome }) => outcome.kind === "not_run").length;
  const attached = attachedIn(work).length;
  const unattached = changes.filter(({ kind }) => kind === "file_failed").length;
  const hasReport = lookups.some(({ kind }) => kind === "report");
  const parts = [
    skills > 0 && `used ${skills === 1 ? "1 skill" : `${skills} skills`}`,
    searches > 0 && `searched ${searches === 1 ? "once" : `${searches} times`}`,
    pages > 0 && `read ${pages === 1 ? "1 page" : `${pages} pages`}`,
    read > 0 && `read ${read === 1 ? "1 thread" : `${read} threads`}`,
    issues > 0 && `read ${issues === 1 ? "1 issue" : `${issues} issues`}`,
    hasReport && "read the sales report",
    projects > 0 && `read ${projects === 1 ? "1 project" : `${projects} projects`}`,
    objectives > 0 && `read ${objectives === 1 ? "1 objective" : `${objectives} objectives`}`,
    ...readCustomers,
    changes.some((it) => it.kind === "browser" || it.kind === "picture") && "used its computer",
    changes.some((it) => it.kind === "connected") && "used connected tools",
    changes.some((it) => it.kind === "mac") && "worked on your own computer",
    written > 0 && `wrote ${written === 1 ? "1 page" : `${written} pages`}`,
    created > 0 && `created ${created === 1 ? "1 issue" : `${created} issues`}`,
    changed > 0 && `changed ${changed === 1 ? "1 issue" : `${changed} issues`}`,
    commented > 0 && `commented on ${commented === 1 ? "1 issue" : `${commented} issues`}`,
    ...didToProjects("created", "created"),
    ...didToProjects("changed", "changed"),
    ...didToProjects("posted", "posted an update on"),
    ...didToCustomers("created"),
    ...didToCustomers("changed"),
    ...didToCustomers("logged", "wrote on"),
    ...didToCustomers("merged", "merged another one into"),
    imported("imported") > 0 &&
      `imported ${imported("imported") === 1 ? "a file" : `${imported("imported")} files`}`,
    imported("undone") > 0 && "undid an import",
    labels > 0 && `created ${labels === 1 ? "1 label" : `${labels} labels`}`,
    changes.some((it) => it.kind === "salesSettings" && it.isDone) &&
      "changed the settings of Sales",
    trashed > 0 && `moved ${trashed === 1 ? "1 item" : `${trashed} items`} to Trash`,
    restored > 0 && `restored ${restored === 1 ? "1 item" : `${restored} items`}`,
    wroteTo > 0 && `wrote to ${wroteTo === 1 ? "1 thread" : `${wroteTo} threads`}`,
    started > 0 && `started ${started === 1 ? "1 thread" : `${started} threads`}`,
    changes.some((change) => change.kind === "note" && change.isSaved) && "updated a note",
    changes.some((change) => change.kind === "organized" && change.isDone) && "organized a thread",
    ran > 0 && `ran ${ran === 1 ? "1 command" : `${ran} commands`}`,
    failed > 0 && `could not run ${failed === 1 ? "1 command" : `${failed} commands`}`,
    attached > 0 && `attached ${attached === 1 ? "1 file" : `${attached} files`}`,
    unattached > 0 && `could not attach ${unattached === 1 ? "1 file" : `${unattached} files`}`,
  ].filter((part) => part !== false);
  const text = formatNames(parts) || "worked on this";
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Characters of a command that stand in a line. It opens to show all of it. */
const COMMAND_LENGTH = 80;
export function shortCommand(command: string): string {
  const whole = command.trim();
  const short = Array.from(whole.split("\n")[0] ?? "")
    .slice(0, COMMAND_LENGTH)
    .join("")
    .trimEnd();
  return short === whole ? short : short + "…";
}

/** `outcome` is undefined until the computer has said how the command stands. */
export function commandName(command: string, outcome: CommandOutcome | undefined): string {
  const short = shortCommand(command);
  switch (outcome?.kind) {
    case undefined:
      return `Started ${short}`;
    case "running":
      return `Running ${short}`;
    case "ended":
      return outcome.exitCode === 0
        ? `Ran ${short}`
        : `Ran ${short} · Failed with exit code ${outcome.exitCode}`;
    case "stopped":
      return `Ran ${short} · ${stops[outcome.because]}`;
    case "not_run":
      return `Did not run ${short}`;
    case "unknown":
      return `Sent ${short} · What came of it is unknown`;
  }
}
const stops = {
  asked: "Stopped",
  too_much_output: "Stopped, because it wrote too much",
  too_long: "Stopped, because it took too long",
  disk_full: "Stopped, because the disk is full",
};

/** Why the computer did not run a command, or cannot say what it did. */
export const troubleOf = (outcome: CommandOutcome): string | null =>
  "problem" in outcome && outcome.problem ? commandProblems[outcome.problem] : null;

/** `person` is whom a note is about, and null for the one who reads this. */
export function changeName(change: Change, person: string | null, workspace: string): string {
  if (change.kind === "picture") {
    return "Looked at " + change.file.name;
  }
  if (change.kind === "browser") {
    return change.title;
  }
  if (change.kind === "connected") {
    const label = {
      success: "Completed",
      failed: "Server error",
      blocked: "Not sent",
      unknown: "Result unknown",
    };
    return change.title + " · " + label[change.status];
  }
  if (change.kind === "note") {
    const about = `its note about ${person ?? "you"}`;
    return change.isSaved ? `Updated ${about}` : `Did not change ${about}`;
  }
  if (
    change.kind === "organized" ||
    change.kind === "issue" ||
    change.kind === "project" ||
    change.kind === "customer" ||
    change.kind === "salesSettings" ||
    change.kind === "salesImport" ||
    change.kind === "label" ||
    change.kind === "trash" ||
    change.kind === "routine"
  ) {
    return change.text;
  }
  if (change.kind === "thread") {
    const { isNew, thread } = change;
    return thread
      ? `${isNew ? "Started" : "Wrote to"} “${thread.title}”`
      : `Could not ${isNew ? "start" : "write to"} a thread`;
  }
  if (change.kind === "command") {
    return commandName(change.command, change.outcome);
  }
  if (change.kind === "file") {
    return `Attached ${change.file.name}`;
  }
  if (change.kind === "file_failed") {
    return `Could not attach ${change.path}`;
  }
  if (change.kind === "mac") {
    const { title, platform, status } = change;
    const end = {
      done: "",
      failed: " · Failed",
      unknown: " · Result unknown",
      not_run: " · Not done",
    };
    return `On ${ownComputer[platform]}: ${title}${end[status]}`;
  }
  const { isNew, page } = change;
  return page
    ? `${isNew ? "Wrote" : "Changed"} ${page.title} · ${reachOf(page.readers, workspace)}`
    : `Could not ${isNew ? "write" : "change"} a page`;
}

/** Who can open a page. */
export function reachOf(readers: ReaderNames, workspace: string): string {
  if (readers === "everyone") {
    return `Everyone at ${workspace}`;
  }
  const names = [...readers.roles, ...readers.people];
  return names.length > 0
    ? `Shared with ${formatNames(names)}`
    : "Only the owner and roles that read every page";
}

/** Such as “Looked through issues · Urgent, No assignee”. */
export const withFilter = (what: string, filter: Array<string>) =>
  [what, ...(filter.length > 0 ? [filter.join(", ")] : [])].join(" · ");

export const aKind: Record<ProjectKind, string> = {
  project: "a project",
  objective: "an objective",
};

export function nameOf(lookup: Lookup): string {
  switch (lookup.kind) {
    case "search":
      return `Searching for “${lookup.query}”`;
    case "read":
      return lookup.page ? `Opening “${lookup.page.title}”` : "Opening a page";
    case "step":
      return "Reading an earlier step again";
    case "threads":
      return lookup.query === null
        ? "Looking through threads"
        : `Searching threads for “${lookup.query}”`;
    case "thread":
      return lookup.thread ? `Opening “${lookup.thread.title}”` : "Opening a thread";
    case "routines":
      return "Looking through its routines";
    case "routine":
      return lookup.routine ? `Opening “${lookup.routine.name}”` : "Opening a routine";
    case "issues":
      return withFilter(
        lookup.query === null ? "Looking through issues" : `Searching issues for “${lookup.query}”`,
        lookup.filter,
      );
    case "issue":
      return lookup.issue ? `Opening ${lookup.issue.key}` : "Opening an issue";
    case "projects":
      return withFilter(
        lookup.query === null
          ? `Looking through ${lookup.of}s`
          : `Searching ${lookup.of}s for “${lookup.query}”`,
        lookup.filter,
      );
    case "project":
      return lookup.project ? `Opening “${lookup.project.name}”` : `Opening ${aKind[lookup.of]}`;
    case "customers":
      return withFilter(
        lookup.query === null
          ? `Looking through ${manyCustomers[lookup.of]}`
          : `Searching ${manyCustomers[lookup.of]} for “${lookup.query}”`,
        lookup.filter,
      );
    case "customer":
      return lookup.customer ? `Opening “${lookup.customer.name}”` : `Opening a ${lookup.of}`;
    case "report":
      return withFilter("Reading the sales report", lookup.filter);
    case "skill":
      return lookup.file
        ? `Reading ${lookup.file} of the skill “${lookup.name}”`
        : `Loading the skill “${lookup.name}”`;
    case "skills":
      return `Looking for skills about “${lookup.query}”`;
  }
}

function pauseOf({ run, entries }: Pick<Turn, "run" | "entries">): string | null {
  const { reason } = run;
  if (reason === null) {
    return null;
  }
  const text = pauseText(reason);
  if (typeof reason === "object" && reason.kind === "budget_used_up") {
    return `${text} If another provider is available, you can pick one of its models.`;
  }
  if (reason !== "repeated_call") {
    return text;
  }
  const last = entries.findLast((entry) => entry.kind === "step");
  return [text, ...(last?.lookups ?? []).map((it) => `${nameOf(it)}.`)].join(" ");
}

/** How a question ended when it did not end with an answer. */
export function interruptionOf(turn: Turn): { title: string; text: string } | null {
  const { run, entries, partial, isLeft } = turn;
  if (isLeft || (run.status !== "stopped" && !run.reason)) {
    return null;
  }
  const kept =
    entries.some(({ kind }) => kind !== "results" && kind !== "company") || partial
      ? "What it found so far stays here."
      : null;
  return {
    title: run.reason ? "Paused" : "Stopped",
    text: [pauseOf(turn), kept].filter(Boolean).join(" "),
  };
}

/** Whether another try can cost the person money beyond their plan. */
export const mayCostAgain = ({ reason }: Run) =>
  isPlanPause(reason) && reason.because === "extra_usage";

/** What happens right now, in words that change only when it does. */
export function activityOf({ status, draft }: Run): string {
  if (status === "queued") {
    return "Waiting to start";
  }
  if (draft?.doing && typeof draft.doing === "object") {
    return connectedActivity(draft.doing);
  }
  if (draft?.doing) {
    return draft.doing === "retrying"
      ? "The model is not answering. Trying again"
      : "Summarizing earlier steps";
  }
  if (draft?.command) {
    return draft.command.isWaiting
      ? "Waiting until another computer is asleep"
      : `Running ${shortCommand(draft.command.command)}`;
  }
  const current = draft?.lookups.at(-1);
  if (
    current &&
    (("found" in current && current.found === null) || ("isDone" in current && !current.isDone))
  ) {
    return nameOf(current);
  }
  return draft?.text && !current ? "Writing the answer" : "Thinking";
}

export function connectedActivity({ title, progress }: { title: string; progress: number | null }) {
  return "Waiting for " + title + (progress === null ? "" : " · Progress " + progress);
}
