import { z } from "zod";
import { memberRole, role, workspaceKind } from "./access.ts";

/** Members plus unexpired invitations. */
export const SEAT_LIMIT = 20;

const id = z.uuid();
const name = z.string().trim().min(1, "Enter a name.").max(80, "Use 80 characters or fewer.");
const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address.").max(254));
const instant = z.iso.datetime();
const timeZone = z.string().refine((value) => {
  try {
    return Boolean(new Intl.DateTimeFormat("en", { timeZone: value }));
  } catch {
    return false;
  }
}, "Choose a time zone from the list.");

/** Better Auth serves these at /api/auth. It enforces the same password length. */
export const PASSWORD_LENGTH = { min: 8, max: 128 };
const newPassword = z
  .string()
  .min(PASSWORD_LENGTH.min, `Use at least ${PASSWORD_LENGTH.min} characters.`)
  .max(PASSWORD_LENGTH.max, `Use ${PASSWORD_LENGTH.max} characters or fewer.`);
export const signUpInput = z.object({ name, email, password: newPassword });
export const signInInput = z.object({ email, password: z.string().min(1, "Enter your password.") });
export const requestResetInput = z.object({ email });
export const resetPasswordInput = z.object({ newPassword });
export const personName = z.object({ name });
export const createWorkspaceInput = z.object({ name, kind: workspaceKind, timeZone });
export const editWorkspaceInput = z.object({ name, timeZone });
export const inviteInput = z.object({ email, role: memberRole });
export const changeRoleInput = z.object({ role: memberRole });
export const transferInput = z.object({ userId: id });
export const joinInput = z.object({ workspaceId: id, token: z.string().min(1).max(200) });

export const inviteeInput = joinInput.extend({ name, password: newPassword });

/**
 * Who can create an account. `first` lasts until someone confirms an address and becomes the admin.
 * After that it is `invited`, or `open` if the admin chooses so.
 */
export const signUps = z.enum(["first", "invited", "open"]);
export type SignUps = z.infer<typeof signUps>;
export const signUpPolicy = z.object({ signUps });
export const installation = z.object({ openSignUps: z.boolean() });

export const workspaceSummary = z.object({ id, name: z.string(), kind: workspaceKind, role });
export const me = z.object({
  user: z.object({ id, name: z.string(), email: z.string() }),
  workspaces: z.array(workspaceSummary),
  /** Null for everyone but the installation's admin. */
  installation: installation.nullable(),
});
export const workspace = workspaceSummary.extend({
  timeZone: z.string(),
  owner: z.object({ userId: id, name: z.string() }),
  lastEdit: z.object({ by: z.string(), at: instant }).nullable(),
});
export const member = z.object({
  userId: id,
  name: z.string(),
  email: z.string(),
  role,
  joinedAt: instant,
});
export const invitation = z.object({
  id,
  email: z.string(),
  role: memberRole,
  status: z.enum(["pending", "expired"]),
  expiresAt: instant,
});
export const people = z.object({
  seats: z.object({ used: z.int(), limit: z.int() }),
  members: z.array(member),
  invitations: z.array(invitation),
});
/** What someone holding a valid invitation link may see before joining. */
export const joinPreview = z.object({
  workspaceName: z.string(),
  email: z.string(),
  role: memberRole,
});

/** A page in Trash can be restored for this long. The database applies the same limit. */
export const TRASH_DAYS = 30;
export const PAGE_BODY_LENGTH = 100_000;
/** How many pages one search returns. */
export const SEARCH_LIMIT = 20;

const pickedId = id.toLowerCase();
/** Control characters and halves of characters, which PostgreSQL cannot store or would replace. */
const UNPRINTABLE = "This contains characters that cannot be saved.";
const printable = /^[^\p{Cc}\p{Cs}]*$/u;
const printableLines = /^(?:[^\p{Cc}\p{Cs}]|[\t\n])*$/u;

const pageTitle = z
  .string()
  .trim()
  .min(1, "Enter a title.")
  .max(200, "Use 200 characters or fewer.")
  .regex(printable, UNPRINTABLE);
const pageBody = z
  .string()
  .overwrite((text) => text.replaceAll(/\r\n?/gu, "\n"))
  .max(PAGE_BODY_LENGTH, `Use ${PAGE_BODY_LENGTH.toLocaleString("en")} characters or fewer.`)
  .regex(printableLines, UNPRINTABLE);

/** Whoever sends this always stays a reader, and so does the workspace owner. */
export const pageAccessInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("everyone") }),
  z.object({ kind: z.literal("selected"), readerIds: z.array(pickedId).max(SEAT_LIMIT) }),
]);
export const pageTextInput = z.object({ title: pageTitle, body: pageBody });
/** `key` is new for each page someone creates, and stays the same when they send the request again. */
export const createPageInput = pageTextInput.extend({
  key: pickedId,
  parentId: pickedId.nullable(),
  access: pageAccessInput,
});
/** `baseRevision` is the revision the writer started from. */
export const savePageInput = pageTextInput.extend({ baseRevision: z.int().positive() });
/** `base` is the access the person saw when they made their choice. */
export const setPageAccessInput = z.object({ access: pageAccessInput, base: pageAccessInput });
export const searchPagesInput = z.object({
  query: z.string().trim().min(1).max(200).regex(printable, UNPRINTABLE),
});

export const pageAccess = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("everyone") }),
  z.object({
    kind: z.literal("selected"),
    readers: z.array(z.object({ userId: id, name: z.string() })),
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
  lastEdit: z.object({ by: z.string(), at: instant }),
  access: pageAccess,
  canManageAccess: z.boolean(),
});
export const trashedPage = z.object({ id, title: z.string(), daysLeft: z.int() });
export const pageRevisionSummary = z.object({
  number: z.int(),
  title: z.string(),
  by: z.string(),
  at: instant,
});
export const pageRevision = pageRevisionSummary.extend({ body: z.string() });
export const pageMatch = z.object({
  id,
  title: z.string(),
  revision: z.int(),
  snippet: z.array(z.object({ text: z.string(), hit: z.boolean() })),
});

export const CONNECTION_LIMIT = 10;
export const MODEL_LIMIT = 10;

const modelAddress = z
  .string()
  .trim()
  .max(500, "Use 500 characters or fewer.")
  .pipe(z.url({ protocol: /^https?$/u, error: "Enter an address that starts with https://." }))
  .transform((value) => new URL(value))
  .refine(
    ({ username, password, search, hash }) => !(username || password || search || hash),
    "Use an address without a sign-in, a question mark or a #.",
  )
  .transform(({ origin, pathname }) => origin + pathname.replace(/\/+$/u, ""));
const modelName = z
  .string()
  .trim()
  .min(1, "Enter the name of a model.")
  .max(200, "Use 200 characters or fewer.")
  .regex(printable, UNPRINTABLE);
const TOKENS = "Enter a whole number of tokens, or leave it empty.";
const contextWindow = z.int(TOKENS).positive(TOKENS).max(100_000_000, TOKENS).nullable();
const modelInput = z.object({ name: modelName, contextWindow });

/** Without a `key`, a connection keeps the one it has. A new one then has none. */
export const saveConnectionInput = z.object({
  name,
  address: modelAddress,
  key: z
    .string()
    .trim()
    .max(4000, "Use 4,000 characters or fewer.")
    .regex(/^[\u0021-\u007e]+$/u, "A key has no spaces or special letters.")
    .nullable(),
  models: z
    .array(modelInput)
    .min(1, "Add a model.")
    .max(MODEL_LIMIT, `Use ${MODEL_LIMIT} models or fewer.`)
    .refine(
      (models) => new Set(models.map((model) => model.name)).size === models.length,
      "List each model once.",
    ),
});
export const askModel = z.object({ connectionId: pickedId, model: modelName });

/** `contextWindow` is null when neither the owner nor the endpoint said how long it is. */
export const modelConnection = z.object({
  id,
  name: z.string(),
  address: z.string(),
  hasKey: z.boolean(),
  models: z.array(z.object({ name: z.string(), contextWindow: z.int().nullable() })),
});
export const modelSettings = z.object({
  connections: z.array(modelConnection),
  ask: askModel.nullable(),
});
/** Why a model failed its test. The endpoint's own words can repeat the key, so they stay out. */
export const modelFailureReason = z.enum([
  "address_refused",
  "unreachable",
  "key_refused",
  "unknown_model",
  "no_tools",
  "no_answer",
  "timed_out",
  "endpoint_error",
]);
export const modelFailure = z.object({
  model: z.string(),
  reason: modelFailureReason,
  /** The HTTP status the endpoint answered with, if that was the failure. */
  status: z.int().optional(),
});
export const saveConnectionResult = z.discriminatedUnion("saved", [
  z.object({ saved: z.literal(true), connection: modelConnection }),
  z.object({ saved: z.literal(false), failures: z.array(modelFailure) }),
]);

export const QUESTION_LENGTH = 10_000;
export const askInput = z.object({
  question: z
    .string()
    .trim()
    .overwrite((text) => text.replaceAll(/\r\n?/gu, "\n"))
    .min(1, "Enter a question.")
    .max(QUESTION_LENGTH, `Use ${QUESTION_LENGTH.toLocaleString("en")} characters or fewer.`)
    .regex(printableLines, UNPRINTABLE),
});

/** What Ask looked at. `found` is null until it is known. A page is null until it opens. */
export const lookup = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("search"), query: z.string(), found: z.int().nullable() }),
  z.object({
    kind: z.literal("read"),
    page: z.object({ id, title: z.string() }).nullable(),
    isDone: z.boolean(),
  }),
]);
const reply = z.object({ text: z.string(), lookups: z.array(lookup) });
const position = z.int();
/** The part of an event that its asker sees, in the order it happened. */
export const conversationEvent = z.discriminatedUnion("kind", [
  z.object({ position, kind: z.literal("question"), text: z.string() }),
  /** The last step of a complete run has no lookups. Its text is the answer. */
  reply.extend({ position, kind: z.literal("step") }),
  z.object({ position, kind: z.literal("stopped"), text: z.string() }),
]);
export const runStatus = z.enum(["queued", "running", "complete", "stopped", "paused"]);
export const isUnderWay = (status: z.infer<typeof runStatus>) =>
  status === "queued" || status === "running";
export const pauseReason = z.enum(["model_failed", "no_model", "too_many_steps", "worker_lost"]);
export const conversation = z.object({
  id,
  events: z.array(conversationEvent),
  run: z.object({
    status: runStatus,
    /** Null unless the run is paused. */
    reason: pauseReason.nullable(),
    /** The step in progress, or the one that was cut off when the run paused. */
    draft: reply.nullable(),
  }),
});

export type AskInput = z.infer<typeof askInput>;
export type Lookup = z.infer<typeof lookup>;
export type Reply = z.infer<typeof reply>;
export type ConversationEvent = z.infer<typeof conversationEvent>;
export type RunStatus = z.infer<typeof runStatus>;
export type PauseReason = z.infer<typeof pauseReason>;
export type Conversation = z.infer<typeof conversation>;

export type SaveConnectionInput = z.infer<typeof saveConnectionInput>;
export type AskModel = z.infer<typeof askModel>;
export type ModelConnection = z.infer<typeof modelConnection>;
export type ModelSettings = z.infer<typeof modelSettings>;
export type ModelFailure = z.infer<typeof modelFailure>;
export type SaveConnectionResult = z.infer<typeof saveConnectionResult>;

export type PageAccessInput = z.infer<typeof pageAccessInput>;
export type SetPageAccessInput = z.infer<typeof setPageAccessInput>;
export type PageTextInput = z.infer<typeof pageTextInput>;
export type CreatePageInput = z.infer<typeof createPageInput>;
export type SavePageInput = z.infer<typeof savePageInput>;
export type PageAccess = z.infer<typeof pageAccess>;
export type PageListItem = z.infer<typeof pageListItem>;
export type Page = z.infer<typeof page>;
export type TrashedPage = z.infer<typeof trashedPage>;
export type PageRevisionSummary = z.infer<typeof pageRevisionSummary>;
export type PageRevision = z.infer<typeof pageRevision>;
export type PageMatch = z.infer<typeof pageMatch>;

export type Me = z.infer<typeof me>;
export type WorkspaceSummary = z.infer<typeof workspaceSummary>;
export type Workspace = z.infer<typeof workspace>;
export type Member = z.infer<typeof member>;
export type Invitation = z.infer<typeof invitation>;
export type People = z.infer<typeof people>;
export type JoinPreview = z.infer<typeof joinPreview>;

/**
 * Every expected failure. `not_found` is the same answer for a missing record, another workspace's
 * record and a workspace the caller does not belong to.
 */
export const problemCode = z.enum([
  "invalid",
  "unauthenticated",
  "forbidden",
  "not_found",
  "already_member",
  "owner_must_stay",
  "seats_full",
  "wrong_account",
  "mail_failed",
  "invite_only",
  "already_registered",
  "already_created",
  "changed_elsewhere",
  "too_many_emails",
  "key_required",
  "connections_full",
  "no_model",
]);
export type ProblemCode = z.infer<typeof problemCode>;
export const problem = z.object({ error: problemCode });
