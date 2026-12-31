import { randomUUID } from "node:crypto";
import { pageTextInput } from "@company/shared";
import type { PageTextInput } from "@company/shared";
import type { Reader } from "../../database/database.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { applyEdits, explainRefusal } from "../../platform/text-edits.ts";
import type { Edit } from "../../platform/text-edits.ts";
import { NOT_FOUND } from "../tools/results.text.ts";
import type { Written } from "../tools/results.text.ts";
import { areSameReaders, readerNamesOf, readersOf, saveText } from "./pages.service.ts";
import type { PageRow, Selected } from "./pages.service.ts";

/**
 * Pages that an agent writes under its own name. These run inside the transaction of the caller,
 * which entered as whoever reads in the thread and holds the shared workspace lock. They refuse
 * instead of throwing, so that the caller can save the answer with the rest of its work.
 */
type Records = Pick<WorkspaceRecords, "pages" | "readRoles">;

/** The agent, the run it works in and whose access it has there. */
export interface Writer {
  reader: Reader;
  agentId: string;
  runId: string;
}

interface NewPage extends PageTextInput {
  parentId: string | null;
  /** Everyone, or the people in the roles with these names. */
  readers: "everyone" | { roles: Array<string> };
}

const receiptOf = (row: PageRow): Written["page"] => ({
  id: row.id,
  title: row.title,
  revision: row.revision,
  readers: readerNamesOf(row),
});
const refuse = (why: string): Written => ({ text: `${why} Nothing was saved.`, page: null });

const quoted = new Intl.ListFormat("en", { type: "conjunction" });
const listed = (names: Array<string>) => quoted.format(names.map((name) => `"${name}"`));

export const problemsIn = ({ issues }: { issues: Array<{ message: string }> }) =>
  issues.map(({ message }) => message).join(" ");

/**
 * Null means everyone. The person a private agent works for stays a reader, like someone who
 * restricts a page of their own. A public agent has no such place, so it has to hold one of the
 * roles, or it could not open its own page.
 */
async function chooseReaders(
  { readRoles }: Records,
  { reader }: Writer,
  { roles: names }: { roles: Array<string> },
): Promise<Selected | string> {
  const roles = await readRoles.all();
  const chosen = names.map((name) => ({
    name,
    role: roles.find((role) => role.name.toLowerCase() === name.trim().toLowerCase()),
  }));
  const unknown = chosen.flatMap(({ name, role }) => (role ? [] : [name]));
  if (unknown.length > 0) {
    return `There is no role ${listed(unknown)}. ${
      roles.length > 0
        ? `The roles are ${listed(roles.map(({ name }) => name))}.`
        : "There are none."
    }`;
  }
  const roleIds = [...new Set(chosen.flatMap(({ role }) => role?.id ?? []))];
  if ("userId" in reader) {
    return { readerIds: [reader.userId], roleIds };
  }
  const { roleIds: held, isUnrestricted } = await readRoles.held();
  if (!isUnrestricted && !roleIds.some((id) => held.includes(id))) {
    const own = roles.filter(({ id }) => held.includes(id)).map(({ name }) => name);
    return own.length > 0
      ? `You could not open this page yourself, because you read with none of its roles. You read with ${listed(own)}.`
      : "You have no role, so you could not open this page yourself. Ask the person who wants it how to go on.";
  }
  return { readerIds: [], roleIds };
}

/** Null means everyone. */
export interface Plan {
  readers: Selected | null;
}

/**
 * Whether a call still reaches the people whom a person saw on its card. Ask again if not. Anything
 * else that changed on a page meanwhile is no reason to, because the call only does what the card says.
 */
export const isSamePlan = (approved: Plan, now: Plan) =>
  areSameReaders(approved.readers, now.readers);

/**
 * The new page as `writePage` would save it, or why it would not. It saves nothing, so a person can
 * see the page first. The page above it stays as it is until the transaction ends.
 */
export async function plannedPage(
  records: Records,
  writer: Writer,
  { readers, parentId, ...input }: NewPage,
) {
  const checked = pageTextInput.safeParse(input);
  if (!checked.success) {
    return { refusal: problemsIn(checked.error) };
  }
  if (parentId !== null) {
    await records.pages.lock(parentId);
  }
  const parent = parentId === null ? null : await records.pages.find(parentId);
  if (parentId !== null && (!parent || parent.trashedAt)) {
    return { refusal: "There is no page with the ID in parentId." };
  }
  const selected = readers === "everyone" ? null : await chooseReaders(records, writer, readers);
  if (typeof selected === "string") {
    return { refusal: selected };
  }
  return { page: { parentId, ...checked.data }, parent, readers: selected };
}
type PlannedPage = Exclude<Awaited<ReturnType<typeof plannedPage>>, { refusal: string }>;

export async function writePage(
  records: Records,
  writer: Writer,
  input: NewPage,
): Promise<Written> {
  const plan = await plannedPage(records, writer, input);
  return "refusal" in plan ? refuse(plan.refusal) : savePlannedPage(records, writer, plan);
}

/** Looks nothing up again, so that it saves what a person saw. */
export async function savePlannedPage(
  records: Records,
  writer: Writer,
  { page, readers }: Pick<PlannedPage, "page" | "readers">,
): Promise<Written> {
  const id = randomUUID();
  await records.pages.create({ id: writer.agentId, runId: writer.runId }, { id, ...page });
  if (readers) {
    await records.pages.setReaders(id, readers);
  }
  const saved = await records.pages.find(id);
  if (!saved) {
    throw new Error("The agent cannot open its own page.");
  }
  return {
    text: `Created the page [${page.title}](page:${id}).`,
    page: receiptOf(saved),
  };
}

interface PageEdits {
  pageId: string;
  edits: ReadonlyArray<Edit>;
}

/**
 * The page as it is and as `editPage` would leave it, or why it would not change it. The passages
 * are looked for in the text as it is now, whatever the agent has read. It saves nothing, so a
 * person can see the change first. The page stays as it is until the transaction ends.
 */
export async function plannedEdit({ pages }: Records, { pageId, edits }: PageEdits) {
  await pages.lock(pageId);
  const row = await pages.find(pageId);
  if (!row || row.trashedAt) {
    return { refusal: NOT_FOUND };
  }
  const { title } = row;
  const edited = applyEdits(row.body, edits);
  if ("refusal" in edited) {
    const why = explainRefusal(edited.refusal, "page");
    return {
      refusal: edited.refusal.reason === "missing" ? `${why} Read the page again.` : why,
    };
  }
  const checked = pageTextInput.safeParse({ title, body: edited.text });
  if (!checked.success) {
    return { refusal: problemsIn(checked.error) };
  }
  return checked.data.body === row.body
    ? { refusal: "The page already says this." }
    : { row, text: checked.data, readers: readersOf(row) };
}

type PlannedEdit = Exclude<Awaited<ReturnType<typeof plannedEdit>>, { refusal: string }>;

export async function editPage(
  records: Records,
  writer: Writer,
  input: PageEdits,
): Promise<Written> {
  const plan = await plannedEdit(records, input);
  return "refusal" in plan ? refuse(plan.refusal) : savePlannedEdit(records, writer, plan);
}

/** Looks nothing up again, so that it saves what a person saw. */
export async function savePlannedEdit(
  records: Records,
  writer: Writer,
  { row, text }: Pick<PlannedEdit, "row" | "text">,
): Promise<Written> {
  await saveText(records, { id: writer.agentId, runId: writer.runId }, row, text);
  return {
    text: `Saved the page [${text.title}](page:${row.id}).`,
    page: receiptOf({ ...row, title: text.title, revision: row.revision + 1 }),
  };
}
