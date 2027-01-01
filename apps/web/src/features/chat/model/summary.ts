import { projectKind, salesKind } from "@company/shared";
import type { Change, Lookup, ProjectKind, SalesKind } from "@company/shared";
import { manyCustomers } from "@/features/customers/model/names";
import { formatNames } from "@/lib/format/names";
import type { Work } from "./messages.ts";

/** Such as “read 2 pages”. Null for none. */
const times = (verb: string, count: number, one: string, many = `${one}s`) =>
  count === 0 ? null : `${verb} ${count === 1 ? `1 ${one}` : `${count} ${many}`}`;

const distinct = (ids: Array<string | number | undefined>) =>
  new Set(ids.filter((id) => id !== undefined)).size;

/** The same for things that have an ID, with each of them once. One without an ID was not there. */
const each = (verb: string, one: string, ids: Array<string | number | undefined>) =>
  times(verb, distinct(ids), one);

const many: Record<ProjectKind | SalesKind, string> = {
  ...manyCustomers,
  project: "projects",
  objective: "objectives",
};
/** The same for each kind, in the order of the kinds. */
const eachKind = <Kind extends keyof typeof many>(
  verb: string,
  kinds: ReadonlyArray<Kind>,
  all: Array<{ kind: Kind; id: string }>,
) =>
  kinds.map((kind) =>
    times(
      verb,
      distinct(all.map((it) => (it.kind === kind ? it.id : undefined))),
      kind,
      many[kind],
    ),
  );

const ofKind = <It extends { kind: string }, Kind extends It["kind"]>(all: Array<It>, kind: Kind) =>
  all.filter((it): it is Extract<It, { kind: Kind }> => it.kind === kind);

const searching = new Set<Lookup["kind"]>(["search", "threads", "issues", "projects", "customers"]);

function lookedAt(lookups: Array<Lookup>) {
  const searches = lookups.filter(({ kind }) => searching.has(kind)).length;
  const read = <Kind extends Lookup["kind"]>(
    kind: Kind,
    idOf: (lookup: Extract<Lookup, { kind: Kind }>) => string | number | undefined,
  ) => ofKind(lookups, kind).map(idOf);
  return [
    each(
      "used",
      "skill",
      read("skill", ({ skill }) => skill?.id),
    ),
    searches === 1 ? "searched once" : times("searched", searches, "time"),
    each(
      "read",
      "page",
      read("read", ({ page }) => page?.id),
    ),
    each(
      "read",
      "thread",
      read("thread", ({ thread }) => thread?.id),
    ),
    each(
      "read",
      "issue",
      read("issue", ({ issue }) => issue?.number),
    ),
    lookups.some(({ kind }) => kind === "report") ? "read the sales report" : null,
    ...eachKind(
      "read",
      projectKind.options,
      ofKind(lookups, "project").flatMap(({ of, project }) =>
        project ? [{ kind: of, id: project.id }] : [],
      ),
    ),
    ...eachKind(
      "read",
      salesKind.options,
      ofKind(lookups, "customer").flatMap(({ of, customer }) =>
        customer ? [{ kind: of, id: customer.id }] : [],
      ),
    ),
  ];
}

/** On its own computer, on that of a person and with connected tools. */
function workedWith(changes: Array<Change>) {
  const has = (...kinds: Array<Change["kind"]>) => changes.some(({ kind }) => kinds.includes(kind));
  return [
    has("browser", "picture") ? "used its computer" : null,
    has("connected") ? "used connected tools" : null,
    has("mac") ? "worked on your own computer" : null,
  ];
}

function changedWork(changes: Array<Change>) {
  const pages = ofKind(changes, "page").map(({ page }) => page?.id);
  const issues = (wanted: "created" | "changed" | "commented") =>
    ofKind(changes, "issue").map(({ did, issue }) => (did === wanted ? issue?.number : undefined));
  const projects = (wanted: "created" | "changed" | "posted") =>
    ofKind(changes, "project").flatMap(({ did, project }) =>
      did === wanted && project ? [project] : [],
    );
  return [
    each("wrote", "page", pages),
    each("created", "issue", issues("created")),
    each("changed", "issue", issues("changed")),
    each("commented on", "issue", issues("commented")),
    ...eachKind("created", projectKind.options, projects("created")),
    ...eachKind("changed", projectKind.options, projects("changed")),
    ...eachKind("posted an update on", projectKind.options, projects("posted")),
  ];
}

function changedSales(changes: Array<Change>) {
  const customers = (wanted: "created" | "changed" | "logged" | "merged") =>
    ofKind(changes, "customer").flatMap(({ did, customer }) =>
      did === wanted && customer ? [customer] : [],
    );
  const imports = (wanted: "imported" | "undone") =>
    ofKind(changes, "salesImport").filter(({ did, importId }) => did === wanted && importId).length;
  return [
    ...eachKind("created", salesKind.options, customers("created")),
    ...eachKind("changed", salesKind.options, customers("changed")),
    ...eachKind("wrote on", salesKind.options, customers("logged")),
    ...eachKind("merged another one into", salesKind.options, customers("merged")),
    imports("imported") === 1 ? "imported a file" : times("imported", imports("imported"), "file"),
    imports("undone") > 0 ? "undid an import" : null,
    times("created", ofKind(changes, "label").filter(({ isDone }) => isDone).length, "label"),
    ofKind(changes, "salesSettings").some(({ isDone }) => isDone)
      ? "changed the settings of Sales"
      : null,
  ];
}

function changedRest(changes: Array<Change>) {
  const trash = (wanted: "trashed" | "restored") =>
    ofKind(changes, "trash").filter(({ did, item }) => did === wanted && item).length;
  const threads = (wanted: boolean) =>
    ofKind(changes, "thread").map(({ isNew, thread }) =>
      isNew === wanted ? thread?.id : undefined,
    );
  const moved = times("moved", trash("trashed"), "item");
  return [
    moved && `${moved} to Trash`,
    times("restored", trash("restored"), "item"),
    each("wrote to", "thread", threads(false)),
    each("started", "thread", threads(true)),
    ofKind(changes, "note").some(({ isSaved }) => isSaved) ? "updated a note" : null,
    ofKind(changes, "organized").some(({ isDone }) => isDone) ? "organized a thread" : null,
  ];
}

function ranCommands(changes: Array<Change>) {
  const commands = ofKind(changes, "command");
  const didRun = commands.filter(({ outcome }) => outcome.kind !== "not_run");
  return [
    each(
      "ran",
      "command",
      didRun.map(({ id }) => id),
    ),
    times("could not run", commands.length - didRun.length, "command"),
    times("attached", ofKind(changes, "file").length, "file"),
    times("could not attach", ofKind(changes, "file_failed").length, "file"),
  ];
}

/** What was done, in a few words. */
export function summaryOf(work: Array<Work>): string {
  const changes = work.flatMap((entry) =>
    entry.kind === "result" && entry.change ? [entry.change] : [],
  );
  const parts = [
    ...lookedAt(work.flatMap((entry) => (entry.kind === "step" ? entry.lookups : []))),
    ...workedWith(changes),
    ...changedWork(changes),
    ...changedSales(changes),
    ...changedRest(changes),
    ...ranCommands(changes),
  ].filter((part) => part !== null);
  const text = formatNames(parts) || "worked on this";
  return text.charAt(0).toUpperCase() + text.slice(1);
}
