import { salesKind } from "@company/shared";
import type { Change, ProjectKind, SalesKind, ThreadFile } from "@company/shared";
import { manyCustomers } from "@/features/customers/model/names";
import { formatNames } from "@/lib/format/names";
import type { Work } from "./messages.ts";

type CommandResult = Extract<Work, { kind: "result" }> & {
  change: Extract<Change, { kind: "command" }>;
};
export type CommandWork = Extract<Work, { kind: "running" }> | CommandResult;
export const isCommand = (entry: Work): entry is CommandWork =>
  entry.kind === "running" || (entry.kind === "result" && entry.change?.kind === "command");

/** Its agent went on without it. */
export const wasLeft = (entry: Work): entry is CommandResult =>
  isCommand(entry) && entry.kind === "result" && entry.change.outcome.kind === "running";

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
export const COMMAND_LENGTH = 80;
