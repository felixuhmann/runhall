import { z } from "zod";
import { SEAT_LIMIT } from "../limits.ts";
import { activityLine, projectRef, customerName } from "../names.ts";
import { UNPRINTABLE, id, printableLines, oneLine } from "../primitives.ts";

export const PAGE_BODY_LENGTH = 100_000;

const pageTitle = oneLine("Enter a title.");
const pageBody = z
  .string()
  .overwrite((text) => text.replaceAll(/\r\n?/gu, "\n"))
  .max(PAGE_BODY_LENGTH, `Use ${PAGE_BODY_LENGTH.toLocaleString("en")} characters or fewer.`)
  .regex(printableLines, UNPRINTABLE);

/** Whoever sends this always stays a reader, and so does the workspace owner. */
const pageAccessInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("everyone") }),
  z.object({
    kind: z.literal("selected"),
    readerIds: z.array(id).max(SEAT_LIMIT),
    roleIds: z.array(id).max(100),
  }),
]);
export const pageTextInput = z.object({ title: pageTitle, body: pageBody });
export const createPageInput = pageTextInput.extend({
  parentId: id.nullable(),
  access: pageAccessInput,
});
/** Null puts the page at the top level, and in front of those beside it. */
export const movePageInput = z.object({
  parentId: id.nullable(),
  afterId: id.nullable(),
});
/** `baseRevision` is the revision the writer started from. */
export const savePageInput = pageTextInput.extend({ baseRevision: z.int().positive() });
/** `baseRevision` is the newest revision the person saw. */
export const restoreRevisionInput = savePageInput.pick({ baseRevision: true });
/** How much of a page around the caret a suggestion is made from. */
export const NEARBY_LENGTH = { before: 6000, after: 800 };
export const completeInput = z.object({
  before: z.string().max(NEARBY_LENGTH.before),
  after: z.string().max(NEARBY_LENGTH.after),
});
/** `text` is Markdown, and so is the answer. */
export const rewriteInput = z.object({
  text: z.string().min(1).max(PAGE_BODY_LENGTH),
  instruction: z.string().trim().min(1).max(2000),
});
export const writtenText = z.object({ text: z.string() });
/** `base` is the access the person saw when they made their choice. */
export const setPageAccessInput = z.object({ access: pageAccessInput, base: pageAccessInput });

const pageAccess = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("everyone") }),
  z.object({
    kind: z.literal("selected"),
    readers: z.array(z.object({ userId: id, name: z.string() })),
    roles: z.array(z.object({ id, name: z.string() })),
  }),
]);
/** `parentId` is null when the reader cannot open the parent. */
export const pageListItem = z.object({
  id,
  parentId: id.nullable(),
  title: z.string(),
  restricted: z.boolean(),
});

export const page = z.object({
  id,
  parentId: id.nullable(),
  title: z.string(),
  body: z.string(),
  revision: z.int(),
  lastEdit: activityLine,
  access: pageAccess,
  canManageAccess: z.boolean(),
  /** Those that link to it, by name, and objectives that have it as their home. */
  projects: z.array(projectRef),
  /** Those that link to it, by name. */
  companies: z.array(customerName),
  deals: z.array(customerName),
});
export const trashedPage = z.object({ id, title: z.string(), daysLeft: z.int() });
export const pageRevisionSummary = activityLine.extend({ number: z.int(), title: z.string() });
export const pageRevision = pageRevisionSummary.extend({ body: z.string() });

/** Who can open a page, by name. The owner always can. */
export const readerNames = z.union([
  z.literal("everyone"),
  z.object({ people: z.array(z.string()), roles: z.array(z.string()) }),
]);

export type ReaderNames = z.infer<typeof readerNames>;

export type PageAccessInput = z.infer<typeof pageAccessInput>;
export type SetPageAccessInput = z.infer<typeof setPageAccessInput>;
export type PageTextInput = z.infer<typeof pageTextInput>;
export type CreatePageInput = z.infer<typeof createPageInput>;
export type MovePageInput = z.infer<typeof movePageInput>;
export type SavePageInput = z.infer<typeof savePageInput>;
export type CompleteInput = z.infer<typeof completeInput>;
export type RewriteInput = z.infer<typeof rewriteInput>;
export type WrittenText = z.infer<typeof writtenText>;
export type PageListItem = z.infer<typeof pageListItem>;
export type Page = z.infer<typeof page>;
export type TrashedPage = z.infer<typeof trashedPage>;
export type PageRevisionSummary = z.infer<typeof pageRevisionSummary>;
export type PageRevision = z.infer<typeof pageRevision>;
