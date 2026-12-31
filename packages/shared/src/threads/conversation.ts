import { z } from "zod";
import { computerProblem, sentFileIds, threadFile } from "../computers/computer.ts";
import { chosenTools } from "../connections/connection.ts";
import { deviceModel, devicePlatform, planPause, readyHarness } from "../devices/turn.ts";
import type { PlanPause } from "../devices/turn.ts";
import { lesson, undoneLesson } from "../learning/lesson.ts";
import { budgetUsedUp } from "../learning/recording.ts";
import type { DraftProblem } from "../learning/recording.ts";
import { happened } from "../routines/happened.ts";
import { agentSkillIds, namedAgent, startedSkillIds } from "../skills/skill.ts";
import { memberRole, role } from "../workspaces/access.ts";

/** Members plus unexpired invitations. */
export const SEAT_LIMIT = 20;

/** Browsers may send an ID in capitals. PostgreSQL and every comparison here use small letters. */
const id = z.uuid().toLowerCase();
export { id as uuid };
const name = z.string().trim().min(1, "Enter a name.").max(80, "Use 80 characters or fewer.");
const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address.").max(254));
export { email as emailAddress };
export const instant = z.iso.datetime();
export const timeZone = z.string().refine((value) => {
  try {
    return Boolean(new Intl.DateTimeFormat("en", { timeZone: value }));
  } catch {
    return false;
  }
}, "Choose a time zone from the list.");
/** What stands before the number of an issue, such as FOR in FOR-12. */
const issuePrefix = z
  .string()
  .regex(/^[A-Z][A-Z0-9]{1,4}$/u, "Use 2 to 5 capital letters or digits, a letter first.");

/** All of them count in hundredths. */
export const currency = z.enum([
  "EUR",
  "USD",
  "GBP",
  "CHF",
  "AUD",
  "BRL",
  "CAD",
  "CZK",
  "DKK",
  "INR",
  "MXN",
  "NOK",
  "NZD",
  "PLN",
  "RON",
  "SEK",
  "SGD",
  "ZAR",
]);
export type Currency = z.infer<typeof currency>;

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
export const createWorkspaceInput = z.object({ name, timeZone });
export const editWorkspaceInput = z.object({ name, timeZone, issuePrefix });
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

export const workspaceSummary = z.object({ id, name: z.string(), role });
export const me = z.object({
  user: z.object({ id, name: z.string(), email: z.string() }),
  workspaces: z.array(workspaceSummary),
  /** Null for everyone but the installation's admin. */
  installation: installation.nullable(),
});
export const timeZoneInput = z.object({ timeZone });
export const workspace = workspaceSummary.extend({
  timeZone: z.string(),
  issuePrefix: z.string(),
  currency,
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
/**
 * People grouped by what they may read. What they may change is `role`. Whoever holds an
 * `unrestricted` one reads every page, like the owner.
 */
export const readRole = z.object({
  id,
  name: z.string(),
  unrestricted: z.boolean(),
  memberIds: z.array(id),
});
export const people = z.object({
  seats: z.object({ used: z.int(), limit: z.int() }),
  members: z.array(member),
  readRoles: z.array(readRole),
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
/** How much of its first message names a thread without a title. */
export const THREAD_NAME_LENGTH = 200;
/** How many pages, issues and threads one search returns, of each. */
export const SEARCH_LIMIT = 20;

/** Control characters and halves of characters, which PostgreSQL cannot store or would replace. */
const UNPRINTABLE = "This contains characters that cannot be saved.";
const printable = /^[^\p{Cc}\p{Cs}]*$/u;
const printableLines = /^(?:[^\p{Cc}\p{Cs}]|[\t\n])*$/u;

/** `missing` is what to say when it is empty. */
export const oneLine = (missing: string) =>
  z
    .string()
    .trim()
    .min(1, missing)
    .max(200, "Use 200 characters or fewer.")
    .regex(printable, UNPRINTABLE);
/** What every list keeps under a name. `revision` counts how often the settings were saved. */
export const savedViewOf = <Kind extends string, Settings extends z.ZodType>(
  kind: Kind,
  settings: Settings,
) =>
  z.object({
    kind: z.literal(kind),
    id,
    name: z.string().trim().min(1, "Enter a name.").max(80, "Use 80 characters or fewer."),
    settings,
    revision: z.int().positive(),
  });
const pageTitle = oneLine("Enter a title.");
const pageBody = z
  .string()
  .overwrite((text) => text.replaceAll(/\r\n?/gu, "\n"))
  .max(PAGE_BODY_LENGTH, `Use ${PAGE_BODY_LENGTH.toLocaleString("en")} characters or fewer.`)
  .regex(printableLines, UNPRINTABLE);

export const saveReadRoleInput = z.object({
  name: name.max(40, "Use 40 characters or fewer."),
  unrestricted: z.boolean(),
  memberIds: z.array(id).max(SEAT_LIMIT),
});

/** Whoever sends this always stays a reader, and so does the workspace owner. */
export const pageAccessInput = z.discriminatedUnion("kind", [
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
export const searchInput = z.object({
  query: z.string().trim().min(1).max(200).regex(printable, UNPRINTABLE),
});

export const pageAccess = z.discriminatedUnion("kind", [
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
/** `face` is the emoji of an agent, and null for a person. */
export const author = z.object({ name: z.string(), face: z.string().nullable() });
/** Who saved something, and when. */
export const lastEdit = z.object({ by: author, at: instant });
/** A day and never a moment, such as 2027-01-05. PostgreSQL has no year 0. */
export const day = z.iso.date().refine((value) => !value.startsWith("0000"), "Choose a day.");
/** Whoever is responsible for something. */
export const workPerson = z.object({ userId: id, name: z.string() });
/** `thread` is where an agent did it. Null for a person, and unless the caller can open it. */
export const activityLine = lastEdit.extend({
  thread: z.object({ agentId: id, conversationId: id }).nullable(),
});

/** An objective is a goal that projects serve. */
export const projectKind = z.enum(["project", "objective"]);
export type ProjectKind = z.infer<typeof projectKind>;
export const projectName = z.object({ id, name: z.string() });
export type ProjectName = z.infer<typeof projectName>;
/** Names either of the two. */
export const projectRef = projectName.extend({ kind: projectKind });
export type ProjectRef = z.infer<typeof projectRef>;

/** Whom the team sells to, and whoever works there. */
export const customerKind = z.enum(["company", "contact"]);
export type CustomerKind = z.infer<typeof customerKind>;
export const customerName = z.object({ id, name: z.string() });
export type CustomerName = z.infer<typeof customerName>;
/** Names either of the two. */
export const customerRef = customerName.extend({ kind: customerKind });
export type CustomerRef = z.infer<typeof customerRef>;
export const salesKind = z.enum([...customerKind.options, "deal"]);
export type SalesKind = z.infer<typeof salesKind>;
export const salesRef = customerName.extend({ kind: salesKind });
export const relationship = z.enum(["prospect", "customer", "former_customer", "partner", "other"]);
export type Relationship = z.infer<typeof relationship>;
export const relationshipName: Record<Relationship, string> = {
  prospect: "Prospect",
  customer: "Customer",
  former_customer: "Former customer",
  partner: "Partner",
  other: "Other",
};
export type SalesRef = z.infer<typeof salesRef>;
/** What people write about and agents work on. A contact has none of its own. */
export const aboutKind = salesKind.exclude(["contact"]);
export const aboutSales = customerName.extend({ kind: aboutKind });
export type AboutSales = z.infer<typeof aboutSales>;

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
/** The words around a hit, in segments. */
export const snippet = z.array(z.object({ text: z.string(), hit: z.boolean() }));
export const pageMatch = z.object({
  id,
  title: z.string(),
  revision: z.int(),
  snippet,
});

export const CONNECTION_LIMIT = 10;
export const MODEL_LIMIT = 20;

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
});
export const modelInput = z.object({ name: modelName });
/** A model of a connection. The owner picks one as the default, and each agent can have its own. */
export const pickedModel = z.object({ connectionId: id, model: modelName });
/** What a thread runs on and keeps. `"deviceId" in` tells them apart, so neither may have more keys. */
export const threadModel = z.union([pickedModel.strict(), deviceModel.strict()]);
export type ThreadModel = z.infer<typeof threadModel>;
/** The same for the same model of the same connection or device. */
export const modelKey = (model: ThreadModel) =>
  "deviceId" in model
    ? `${model.deviceId}/${model.harness}/${model.model}`
    : `${model.connectionId}/${model.model}`;

const BUDGET = "Enter an amount above zero, or leave it empty.";
const amount = z.number(BUDGET).positive(BUDGET);
/** What a provider may use in a calendar month, or a person in a week from Monday, both in UTC. */
export const budget = z.discriminatedUnion("unit", [
  z.object({ unit: z.literal("usd"), amount: amount.max(1_000_000, "Use 1,000,000 or less.") }),
  z.object({
    unit: z.literal("tokens"),
    amount: amount
      .int("Enter a whole number of tokens.")
      .max(1_000_000_000_000, "Use 1,000,000,000,000 or less."),
  }),
]);
/** Dollars only count what an endpoint reports, so they need all its models to report it. */
export const budgetUnitOf = (models: Array<{ reportsCost: boolean }>): Budget["unit"] =>
  models.every(({ reportsCost }) => reportsCost) ? "usd" : "tokens";

export const modelConnection = z.object({
  id,
  name: z.string(),
  address: z.string(),
  hasKey: z.boolean(),
  models: z.array(
    z.object({
      name: z.string(),
      /** Whether its endpoint says what a request costs. */
      reportsCost: z.boolean(),
      readsPictures: z.boolean(),
    }),
  ),
  budget: budget.nullable(),
  /** What it reported this month. `usd` leaves out requests without a charge. */
  used: z.object({ usd: z.number(), tokens: z.number() }),
});
/** `unpriced` are the models that a budget in dollars cannot count. */
export const personBudget = z.object({
  budget: budget.nullable(),
  /** What counted for this person this week, with all agents and providers. */
  used: modelConnection.shape.used,
  unpriced: z.array(z.object({ provider: z.string(), model: z.string() })),
});
/** A model that an endpoint lists. `title` is what its provider calls it. */
export const offeredModel = z.object({ name: z.string(), title: z.string().nullable() });

/** What the caller may pick from, without addresses or keys. */
export const modelChoices = z.object({
  endpoints: z.array(z.object({ id, name: z.string(), models: z.array(z.string()) })),
  /** Their own computers that offer something, for Only me threads. */
  devices: z.array(
    z.object({
      id,
      name: z.string(),
      isOnline: z.boolean(),
      harnesses: z.array(readyHarness),
    }),
  ),
  default: pickedModel.nullable(),
});
export const modelSettings = z.object({
  connections: z.array(modelConnection),
  default: pickedModel.nullable(),
});
/** Why an endpoint or a model failed its test. The endpoint's own words can repeat the key, so they stay out. */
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
  /** Absent when the endpoint itself failed. */
  model: z.string().optional(),
  reason: modelFailureReason,
  /** The HTTP status the endpoint answered with, if that was the failure. */
  status: z.int().optional(),
});
export const connectionResult = z.discriminatedUnion("saved", [
  z.object({ saved: z.literal(true), connection: modelConnection }),
  z.object({ saved: z.literal(false), failure: modelFailure }),
]);

export const QUESTION_LENGTH = 10_000;
/** Empty for a message of files alone. */
export const messageText = z
  .string()
  .trim()
  .overwrite((text) => text.replaceAll(/\r\n?/gu, "\n"))
  .max(QUESTION_LENGTH, `Use ${QUESTION_LENGTH.toLocaleString("en")} characters or fewer.`)
  .regex(printableLines, UNPRINTABLE);
export const words = (missing: string) => messageText.refine((text) => text !== "", missing);
const saysSomething = (text: string, files: Array<unknown>) => text !== "" || files.length > 0;

export const INSTRUCTIONS_LENGTH = 20_000;
/** The constructor, because the compiler targets a version without the flag. */
const oneEmoji = new RegExp(String.raw`^\p{RGI_Emoji}$`, "v");
const agentFace = z.string().regex(oneEmoji, "Choose one emoji.");
const agentName = name.max(40, "Use 40 characters or fewer.").regex(printable, UNPRINTABLE);
/** `model` is what new threads start on. Null when there is none to pick. */
export const agentInput = z.object({
  name: agentName,
  face: agentFace,
  instructions: z
    .string()
    .trim()
    .overwrite((text) => text.replaceAll(/\r\n?/gu, "\n"))
    .min(1, "Write what the agent should do.")
    .max(
      INSTRUCTIONS_LENGTH,
      `Use ${INSTRUCTIONS_LENGTH.toLocaleString("en")} characters or fewer.`,
    )
    .regex(printableLines, UNPRINTABLE),
  model: pickedModel.nullable(),
  /** The skills switched on. Someone else’s Mine skill can be among them. It works only for them. */
  skillIds: agentSkillIds,
});
/** More roles than a workspace of this size ever has. */
const roleIds = z.array(id).max(100);
/**
 * The roles a public agent reads with, and the roles whose people may edit it. Whoever holds every
 * role in `reads` can use it, so everyone can when there is none.
 */
export const agentRoles = z.object({ reads: roleIds, edits: roleIds });
/** `base` is what the person saw, so that the choice of someone else is never lost unseen. */
export const setAgentRolesInput = agentRoles.extend({ base: agentRoles });
/**
 * A private agent works with the access of whoever talks to it. A public one works with its own
 * roles. The kind never changes.
 */
export const agentAccess = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("private") }),
  agentRoles.extend({ kind: z.literal("public") }),
]);
export const createAgentInput = agentInput.extend({ access: agentAccess });
const versionNumber = z.int().positive();
/** `base` is what the person saw when they began to edit. */
export const saveAgentInput = agentInput.extend({
  base: z.object({ version: versionNumber, name: z.string(), face: z.string() }),
});
/** `base` is the newest version the person saw. */
export const restoreAgentInput = z.object({ base: versionNumber });
export const shareAgentInput = z.object({ userIds: z.array(id).min(1).max(SEAT_LIMIT) });
/** The newest version the person saw. */
export const updateAgentInput = z.object({ version: versionNumber });

export const NOTE_LENGTH = 2000;
const noteText = z
  .string()
  .overwrite((text) => text.replaceAll(/\r\n?/gu, "\n"))
  .trim()
  .max(NOTE_LENGTH, `Use ${NOTE_LENGTH.toLocaleString("en")} characters or fewer.`)
  .regex(printableLines, UNPRINTABLE);
/** `baseRevision` is the revision the writer started from. An empty text clears the note. */
export const saveNoteInput = z.object({ text: noteText, baseRevision: z.int().min(0) });
/** What an agent knows about the caller. The revision is 0 before the first note. */
export const personNote = z.object({
  revision: z.int(),
  text: z.string(),
  /** Null while the note is empty. */
  lastEdit: lastEdit.nullable(),
});

export const agentSummary = namedAgent.extend({
  access: agentAccess,
  canEdit: z.boolean(),
  /** False for someone who can only edit it. */
  canUse: z.boolean(),
  /** Whether a version waits that is newer than the one the caller uses. */
  isNewer: z.boolean(),
});
/** The last change that an agent made to a page, under the title that the page has now. */
export const agentChange = z.object({
  page: z.object({ id, title: z.string() }),
  at: instant,
  /** Where it did that. Null for someone who cannot open the thread. */
  thread: z.object({ agentId: id, conversationId: id }).nullable(),
});
export const agentVersion = z.object({
  tools: chosenTools,
  number: versionNumber,
  instructions: z.string(),
  /** Null when it has none, also because that model was removed. */
  model: pickedModel.nullable(),
  skillIds: agentSkillIds,
  by: z.string(),
  at: instant,
});
export const agent = agentSummary.extend({
  /** The first line of the instructions that the caller's version has. */
  job: z.string(),
  creator: z.object({ userId: id, name: z.string() }),
  /** What it does in the threads that the caller can open. Waiting means for a person. */
  state: z.enum(["working", "waiting", "idle"]),
  /** Whether it looks back on longer work and improves its skills. */
  learns: z.boolean(),
  newest: agentVersion,
  /**
   * The version the caller uses, which is always the newest for a public agent. Null for someone
   * who can only edit it.
   */
  yours: agentVersion.nullable(),
  /**
   * What the caller chose last for an Only me thread with it, as long as that is still there. Null
   * when their next one starts on the model of the agent.
   */
  lastPicked: threadModel.nullable(),
  /** Who else uses it, and on which version. Empty for whoever cannot edit it. */
  shares: z.array(z.object({ userId: id, name: z.string(), version: versionNumber })),
});

/**
 * Without a model, the thread starts on the agent's. Everyone who can use the agent sees and writes
 * in a `shared` thread, which only a public agent has.
 */
export const mention = z.object({ kind: z.enum(["person", "agent"]), id });
export const mentions = z.array(
  z.discriminatedUnion("kind", [
    namedAgent.extend({ kind: z.literal("agent"), job: z.string() }),
    z.object({ id, kind: z.literal("person"), name: z.string(), email: z.string() }),
  ]),
);
export type Mention = z.infer<typeof mention>;
export type MentionChoice = z.infer<typeof mentions>[number];

export const askInput = z
  .object({
    mention: mention.optional(),
    agentId: id,
    shared: z.boolean(),
    question: messageText,
    files: sentFileIds,
    /** Those the question starts with `/`, also ones that the agent has not switched on. */
    skills: startedSkillIds,
    model: threadModel.optional(),
  })
  .refine(({ question, files }) => saysSomething(question, files), "Enter a question.");
/**
 * `id` is new for each thing someone says, and stays the same when they send the request again. When
 * `text` is null, it only continues a paused run and brings no files. `model` is for a thread whose
 * model was removed.
 */
export const sayInput = z
  .object({
    id,
    mention: mention.optional(),
    text: messageText.nullable(),
    files: sentFileIds,
    /** Those the text starts with `/`. */
    skills: startedSkillIds,
    model: threadModel.optional(),
  })
  .refine(
    ({ text, files }) => (text === null ? files.length === 0 : saysSomething(text, files)),
    "Enter a message.",
  );

/** Names the run, because a follow-up may have begun since. */
export const stopInput = z.object({ runId: id });

/**
 * Goes on with a model of the workspace. `runId` and `claim` are of the run that the person saw wait or
 * pause, so that nothing happens when it went on since. The browser chose `id`.
 */
export const companyInput = z.object({ id, runId: id, claim: z.int(), model: pickedModel });

const threadName = z.object({ id, title: z.string(), agentId: id });
/** As it was when an agent saw or saved it. */
export const issueName = z.object({ number: z.int(), key: z.string(), title: z.string() });
/** What an agent can move to Trash and restore. */
export const trashItem = z.discriminatedUnion("kind", [
  salesRef.extend({ kind: z.literal("company") }),
  salesRef.extend({ kind: z.literal("contact") }),
  salesRef.extend({ kind: z.literal("deal") }),
  projectRef.extend({ kind: z.literal("project") }),
  projectRef.extend({ kind: z.literal("objective") }),
  issueName.extend({ kind: z.literal("issue") }),
]);
export type TrashItem = z.infer<typeof trashItem>;
export const routineStart = z.enum(["time", "hand", "event"]);
export type RoutineStart = z.infer<typeof routineStart>;
/** What stands for a routine wherever its name shows. */
export const routineRef = z.object({ id, name: z.string() });
export type RoutineRef = z.infer<typeof routineRef>;
/** A skill, in the version that a run works with. */
const runSkill = z.object({ id, name: z.string(), version: versionNumber });
/** What a step looked at. `found` is null until it is known. A page or thread is null until it opens. */
export const lookup = z.discriminatedUnion("kind", [
  /** `found` counts pages, and `inSales` companies, contacts and deals. */
  z.object({
    kind: z.literal("search"),
    query: z.string(),
    found: z.int().nullable(),
    inSales: z.int(),
  }),
  z.object({
    kind: z.literal("read"),
    page: z.object({ id, title: z.string() }).nullable(),
    isDone: z.boolean(),
  }),
  z.object({ kind: z.literal("step"), position: z.int() }),
  /** `query` is null when it looked for threads by agent or status only. */
  z.object({
    kind: z.literal("threads"),
    query: z.string().nullable(),
    found: z.int().nullable(),
    hasMore: z.boolean(),
  }),
  z.object({ kind: z.literal("thread"), thread: threadName.nullable(), isDone: z.boolean() }),
  z.object({ kind: z.literal("routines"), found: z.int().nullable() }),
  z.object({ kind: z.literal("routine"), routine: routineRef.nullable(), isDone: z.boolean() }),
  /** `query` is null when it asked for no words. `filter` is what else has to fit, in words. */
  z.object({
    kind: z.literal("issues"),
    query: z.string().nullable(),
    filter: z.array(z.string()),
    found: z.int().nullable(),
  }),
  z.object({ kind: z.literal("issue"), issue: issueName.nullable(), isDone: z.boolean() }),
  /** `filter` is as for issues. */
  z.object({
    kind: z.literal("projects"),
    of: projectKind,
    query: z.string().nullable(),
    filter: z.array(z.string()),
    found: z.int().nullable(),
  }),
  z.object({
    kind: z.literal("project"),
    of: projectKind,
    project: projectName.nullable(),
    isDone: z.boolean(),
  }),
  /** `filter` is as for issues. */
  z.object({
    kind: z.literal("customers"),
    of: salesKind,
    query: z.string().nullable(),
    filter: z.array(z.string()),
    found: z.int().nullable(),
  }),
  z.object({
    kind: z.literal("customer"),
    of: salesKind,
    customer: customerName.nullable(),
    isDone: z.boolean(),
  }),
  /** That of Sales. `filter` is as for issues. */
  z.object({ kind: z.literal("report"), filter: z.array(z.string()), isDone: z.boolean() }),
  /** `file` is null for its instructions. `skill` is null until it loads, and when there is none. */
  z.object({
    kind: z.literal("skill"),
    name: z.string(),
    file: z.string().nullable(),
    skill: z
      .union([runSkill, z.object({ id: z.string(), server: z.string(), name: z.string() })])
      .nullable(),
    isDone: z.boolean(),
  }),
  z.object({ kind: z.literal("skills"), query: z.string(), found: z.int().nullable() }),
]);
/** Who can open a page, by name. The owner always can. */
export const readerNames = z.union([
  z.literal("everyone"),
  z.object({ people: z.array(z.string()), roles: z.array(z.string()) }),
]);
export const connectedChange = z.object({
  kind: z.literal("connected"),
  title: z.string(),
  status: z.enum(["success", "failed", "blocked", "unknown"]),
});
/** How a command stands, as far as Runhall knows. */
export const commandOutcome = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("running") }),
  z.object({ kind: z.literal("ended"), exitCode: z.number() }),
  /** Someone stopped it, or the computer did because of its output or its time. */
  z.object({
    kind: z.literal("stopped"),
    because: z.enum(["asked", "too_much_output", "too_long", "disk_full"]),
  }),
  /** It never ran. `problem` is why the computer is off, if that is the reason. */
  z.object({ kind: z.literal("not_run"), problem: computerProblem.nullable() }),
  /** It may have run, and nobody can say to what end. */
  z.object({ kind: z.literal("unknown"), problem: computerProblem.nullable() }),
]);
export type CommandOutcome = z.infer<typeof commandOutcome>;
/** How a command stands right now, with the end of its output. */
export const commandNow = z.object({ outcome: commandOutcome, output: z.string() });
export type CommandNow = z.infer<typeof commandNow>;
/** The command that a run waits for, with the end of its output. */
export const awaitedCommand = z.object({
  id: z.string(),
  command: z.string(),
  output: z.string(),
  /** As many computers are awake as the server allows. */
  isWaiting: z.boolean(),
});
export type AwaitedCommand = z.infer<typeof awaitedCommand>;
/** What a coding tool did with one of its own tools, on the computer of the person. */
export const macChange = z.object({
  kind: z.literal("mac"),
  title: z.string(),
  platform: devicePlatform,
  /** `unknown` when the computer was lost before it said what came of the call. */
  status: z.enum(["done", "failed", "unknown", "not_run"]),
});
/** What a call of an agent changed. */
export const change = z.discriminatedUnion("kind", [
  connectedChange,
  z.object({ kind: z.literal("browser"), title: z.string() }),
  z.object({ kind: z.literal("picture"), file: threadFile }),
  /** `page` is null when nothing was saved. */
  z.object({
    kind: z.literal("page"),
    isNew: z.boolean(),
    /** With who could open it when it was saved. */
    page: z.object({ id, title: z.string(), readers: readerNames }).nullable(),
  }),
  /** `issue` is null when nothing was saved. The words say what was, or why not. */
  z.object({
    kind: z.literal("issue"),
    did: z.enum(["created", "changed", "commented"]),
    text: z.string(),
    issue: issueName.nullable(),
  }),
  z.object({
    kind: z.literal("project"),
    did: z.enum(["created", "changed", "posted"]),
    text: z.string(),
    project: projectRef.nullable(),
  }),
  z.object({
    kind: z.literal("customer"),
    did: z.enum(["created", "changed", "logged", "merged"]),
    text: z.string(),
    customer: salesRef.nullable(),
  }),
  z.object({ kind: z.literal("salesSettings"), text: z.string(), isDone: z.boolean() }),
  /** `importId` is null when it only looked at a file, or could not do it. */
  z.object({
    kind: z.literal("salesImport"),
    did: z.enum(["imported", "undone"]),
    text: z.string(),
    importId: id.nullable(),
  }),
  /** Null when nothing changed. `text` says when it runs, or why nothing changed. */
  z.object({
    kind: z.literal("routine"),
    did: z.enum(["created", "changed", "paused", "resumed", "started", "ended", "deleted"]),
    text: z.string(),
    routine: routineRef.nullable(),
  }),
  z.object({ kind: z.literal("label"), text: z.string(), isDone: z.boolean() }),
  z.object({
    kind: z.literal("trash"),
    did: z.enum(["trashed", "restored"]),
    text: z.string(),
    item: trashItem.nullable(),
  }),
  /** Null when nothing was sent. `isNew` for one that it started. */
  z.object({ kind: z.literal("thread"), isNew: z.boolean(), thread: threadName.nullable() }),
  /** Its note about this person. Nobody gets what it says from here. */
  z.object({ kind: z.literal("note"), about: id, isSaved: z.boolean() }),
  /** What became of a thread that it renamed, snoozed, settled, reopened or assigned, in words. */
  z.object({ kind: z.literal("organized"), text: z.string(), isDone: z.boolean() }),
  /** A command on its computer. Looking at it again gives the same `id`, and the last one counts. */
  z.object({
    kind: z.literal("command"),
    id: z.string(),
    command: z.string(),
    outcome: commandOutcome,
  }),
  macChange,
  /** A file that it attached to its answer. */
  z.object({ kind: z.literal("file"), file: threadFile }),
  z.object({ kind: z.literal("file_failed"), path: z.string() }),
]);
/** What someone sent with their words. */
const files = z.array(threadFile);
const reply = z.object({ text: z.string(), lookups: z.array(lookup) });
const position = z.int();
/** Why work waits for a person. */
export const pauseReason = z.union([
  z.enum([
    "model_failed",
    "model_removed",
    "too_many_steps",
    "too_many_hand_offs",
    "worker_lost",
    "repeated_call",
    "too_long",
    /** The connection to the device broke again and again while it worked. */
    "device_lost",
  ]),
  budgetUsedUp,
  planPause,
]);
/**
 * A thread keeps its model. Only when it pauses because of that model or its provider, whoever goes
 * on may pick another one. The budget of a person covers every model, so another one does not help.
 * From a device it then goes only to another one of the same person. `continueOnCompany` does the rest.
 */
export const mayChangeModel = (reason: z.infer<typeof pauseReason> | null) =>
  reason !== null &&
  (typeof reason === "object"
    ? reason.kind !== "weekly_budget_used_up"
    : ["model_removed", "model_failed", "too_long", "device_lost"].includes(reason));
/** The plan or key of a device failed. Only its person goes on, because another try may cost them money. */
export const isPlanPause = (
  reason: z.infer<typeof waitReason> | DraftProblem | null,
): reason is PlanPause => typeof reason === "object" && reason?.kind === "plan_failed";
/** The skills that someone started with their words. */
const startedSkills = z.array(runSkill);
/**
 * The part of an event that people in the thread see, in the order it happened. `by` is whoever
 * said it, `to` whoever a note is for, and `names` of the conversation has their names. When an agent
 * wrote into the thread, `for` is the person it works for. Otherwise it is null.
 */
export const conversationEvent = z.discriminatedUnion("kind", [
  z.object({ position, kind: z.literal("task"), text: z.string(), by: id, for: id, files }),
  /**
   * A routine began the thread with this instruction and for this time, or came back to it. A person can
   * start one by hand. `happened` is what started it, or null for a time or a person.
   */
  z.object({
    position,
    kind: z.literal("routine"),
    routine: routineRef,
    text: z.string(),
    at: instant,
    startedBy: routineStart,
    happened: happened.nullable(),
    isBack: z.boolean(),
    /** When it really began, for one that came late because Runhall was off or its thread was busy. */
    lateAt: instant.nullable(),
  }),
  /**
   * The tasks of the run `runId` whose results came back here, and those that still wait: with a
   * question that the agent here may answer, for the decision of a person, or paused.
   */
  z.object({
    position,
    kind: z.literal("results"),
    runId: id,
    done: z.array(z.object({ taskId: id, state: z.enum(["complete", "stopped"]), files })),
    waiting: z.array(z.object({ taskId: id, state: z.enum(["asks", "undecided", "paused"]) })),
  }),
  /** A call that changes something has ended. Null when the change shows elsewhere or not at all. */
  z.object({ position, kind: z.literal("result"), change: change.nullable() }),
  /** Someone decided about a card. */
  z.object({ position, kind: z.literal("decided"), runId: id, requestId: id }),
  z.object({
    position,
    kind: z.literal("question"),
    text: z.string(),
    by: id,
    for: id.nullable(),
    delegateTo: id.nullable(),
    skills: startedSkills,
    files,
  }),
  /** Something a person added while the run was going on. */
  z.object({
    position,
    kind: z.literal("message"),
    text: z.string(),
    by: id,
    for: id.nullable(),
    delegateTo: id.nullable(),
    skills: startedSkills,
    files,
  }),
  /**
   * Words for the teammates in `to`, which begin with @ and their name, or a note of another agent,
   * which names nobody. They start nothing.
   */
  z.object({
    position,
    kind: z.literal("note"),
    text: z.string(),
    by: id,
    for: id.nullable(),
    to: z.array(id),
    files,
  }),
  /** A step without lookups is an answer. Another one can follow after a message or Continue. */
  reply.extend({ position, kind: z.literal("step") }),
  /** From here on, the model works with this text instead of the steps up to and with `upTo`. */
  z.object({ position, kind: z.literal("summary"), text: z.string(), upTo: position }),
  /** The person chose Continue after the run had paused for this reason. */
  z.object({
    position,
    kind: z.literal("continued"),
    delegateTo: id.nullable(),
    text: z.string().nullable(),
    reason: pauseReason,
    by: id,
    skills: startedSkills,
    files,
  }),
  /**
   * Begins the run `runId`, or stands after its question. Its person went on with a model of the
   * workspace after `device`, the name of the computer that the thread had run on.
   */
  z.object({
    position,
    kind: z.literal("company"),
    runId: id,
    by: id,
    device: z.string(),
    model: z.string(),
  }),
  /** `change` is about the command that it waited for. */
  z.object({
    position,
    kind: z.literal("stopped"),
    text: z.string(),
    change: change.nullable(),
  }),
  lesson.extend({ position, kind: z.literal("learned") }),
  undoneLesson.extend({ position, kind: z.literal("undone") }),
  /**
   * A message of the private thread that `sharedBy` shared as this one. It is history. `at` is when
   * it was written there, and `isAnswer` says that the agent in `by` answered with it.
   */
  z.object({
    position,
    kind: z.literal("copied"),
    text: z.string(),
    by: id,
    for: id.nullable(),
    isAnswer: z.boolean(),
    at: instant,
    files,
    sharedBy: id,
  }),
]);
export const runStatus = z.enum(["queued", "running", "complete", "stopped", "paused"]);
export const isUnderWay = (status: z.infer<typeof runStatus>) =>
  status === "queued" || status === "running";
/** A thread can wait for its next run, or for a person who decides about a card. */
export const waitReason = z.union([pauseReason, z.literal("request")]);
const doing = z
  .union([
    z.enum(["retrying", "summarizing"]),
    z.object({ title: z.string(), progress: z.number().nullable() }),
  ])
  .nullable();
/** The work on one question. */
export const run = z.object({
  id,
  status: runStatus,
  /** Rises each time a worker takes it. */
  claim: z.int(),
  /** Whether it goes on by itself once the device of the thread is back. It is `queued` until then. */
  waitsForDevice: z.boolean(),
  /** Null unless the run is paused. */
  reason: pauseReason.nullable(),
  /** The step in progress, or the one that was cut off when the run paused. */
  draft: reply
    .extend({
      doing,
      command: awaitedCommand.nullable(),
    })
    .nullable(),
  /**
   * What it used, or null while it is under way. `usd` is null unless every request that the
   * workspace pays for reported its charge. `isAtLeast` says that a request ended without reporting.
   */
  used: z
    .object({ usd: z.number().nullable(), tokens: z.number(), isAtLeast: z.boolean() })
    .nullable(),
});
export const task = z.object({
  id,
  step: position,
  title: z.string(),
  agent: namedAgent,
  conversationId: id.nullable(),
  state: z.enum(["working", "waiting", "complete", "stopped"]),
  reason: z.union([waitReason, z.literal("deleted")]).nullable(),
  waitingOn: namedAgent.nullable(),
  since: instant,
  endedAt: instant.nullable(),
  /** Still part of the caller's work, even between finishing and delivery. */
  open: z.boolean(),
  activity: z
    .object({
      status: runStatus,
      /** The device that it waits for. */
      waitsFor: z.string().nullable(),
      doing,
      lookup: lookup.nullable(),
      command: z.string().nullable(),
      writing: z.boolean(),
    })
    .nullable(),
});
export type Task = z.infer<typeof task>;

export const allowance = z.enum(["once", "thread", "routine", "always"]);
/**
 * Something an agent waits for a person with. What it asks or wants to do is `requestContent`, which
 * never changes. The first decision counts, and everyone sees whose it was.
 */
export const requestCard = z.object({
  id,
  kind: z.enum(["question", "approval", "takeover"]),
  /** The thread whose agent asked. */
  conversationId: id,
  /**
   * That thread and those it works for, as far as the caller can open them. In each, the card stands
   * under the step that asked or handed over the work.
   */
  threads: z.array(z.object({ conversationId: id, step: position })),
  agent: namedAgent,
  /** How the settings of the agent call what it wants to do. */
  tool: z.string(),
  title: z.string(),
  /** The person the agent wants to hear from. Anyone in the thread can answer. */
  asked: z.string().nullable(),
  since: instant,
  /** `expired` once the next run of its routine came first, or the routine ended. */
  state: z.enum(["open", "answered", "allowed", "declined", "closed", "expired"]),
  /**
   * A person, or for a question the agent that handed over the work. Null while it is open, and when
   * nobody decided before a message, Stop or a routine closed it.
   */
  by: z.object({ id, name: z.string() }).nullable(),
  at: instant.nullable(),
  answers: z.array(z.string()).nullable(),
  allowance: allowance.nullable(),
  /** Whether what someone allowed for the thread, the routine or always still holds. */
  isStillAllowed: z.boolean(),
  /**
   * The routine that this work is for, as long as the caller can see it. Someone can allow the tool for
   * it, also on a card that expired. Null for a card with nothing to allow any more.
   */
  routine: routineRef.nullable(),
  connected: connectedChange.shape.status.nullable(),
  /**
   * For a call on the computer of the person: what became of it. `waiting` until the model has made
   * the allowed call again, and `running` from then on.
   */
  mac: macChange.shape.status.or(z.enum(["waiting", "running"])).nullable(),
  /** Whether the caller can allow it always, which needs the right to use the agent. */
  canAllowAlways: z.boolean(),
  /**
   * Whether it can be allowed only once, because it shows others something from an Only me thread or
   * acts on the computer of the person.
   */
  asksEachTime: z.boolean(),
  /** Whether a public agent asks, so that Always holds for everyone. */
  isPublic: z.boolean(),
  reason: z.string().nullable(),
  /** What the agent got back from the allowed call, and whether that changed anything. */
  result: z.string().nullable(),
  isDone: z.boolean().nullable(),
});
export type RequestCard = z.infer<typeof requestCard>;

/** The names of the people and roles that can read a page, or null for everyone. */
const askedQuestion = z.object({ question: z.string(), choices: z.array(z.string()) });
const shownFields = z.array(z.object({ name: z.string(), value: z.string() }));
/** Each `new` takes the place of its `old`. An empty `old` adds to the end. */
const shownEdits = z.array(z.object({ old: z.string(), new: z.string() }));
/** Everything the call will do, whole and in words for people. */
export const requestContent = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("takeover") }),
  z.object({ kind: z.literal("questions"), questions: z.array(askedQuestion) }),
  z.object({
    kind: z.literal("edits"),
    page: z.object({ id, title: z.string() }),
    edits: shownEdits,
    readers: readerNames,
  }),
  z.object({
    kind: z.literal("page"),
    title: z.string(),
    body: z.string(),
    /** The title of the page it goes below. */
    parent: z.string().nullable(),
    readers: readerNames,
  }),
  z.object({
    kind: z.literal("connected"),
    account: z.string(),
    label: z.string(),
    fields: z.array(z.object({ name: z.string(), value: z.string(), isText: z.boolean() })),
  }),
  z.object({
    kind: z.literal("fields"),
    fields: shownFields,
  }),
  /** Passages of something other than a page. The fields say what else changes. */
  z.object({
    kind: z.literal("changes"),
    fields: shownFields,
    /** The text that the passages are in. */
    text: z.string(),
    edits: shownEdits,
    /** The skills it names. Another one can have the same name by the time it runs. */
    skillIds: z.array(id),
  }),
  /** Runs on the computer of the agent, exactly as it stands here. */
  z.object({ kind: z.literal("command"), command: z.string() }),
  /**
   * Acts on the computer of the person. Keys and passwords are masked before they leave it, and so
   * is everything after its first 8 KB.
   */
  z.object({
    kind: z.literal("mac"),
    platform: devicePlatform,
    /** Where it runs. */
    folder: z.string(),
    /** Whether it names a file or folder with a whole path, which can be anywhere. */
    hasPath: z.boolean(),
    /** One for each file that a patch changes. Every other call has one. */
    parts: z.array(z.object({ fields: shownFields, edits: shownEdits })),
    isMasked: z.boolean(),
    isCut: z.boolean(),
  }),
]);
export type RequestContent = z.infer<typeof requestContent>;

const allow = z.literal("allow");
/** One answer for each question, in their order. A card takes one kind of decision. */
export const decideInput = z.discriminatedUnion("decision", [
  z.object({
    decision: z.literal("answer"),
    answers: z.array(words("Answer every question.")).min(1).max(4),
  }),
  z.discriminatedUnion("allowance", [
    z.object({ decision: allow, allowance: allowance.exclude(["thread"]) }),
    /** Holds in this thread and in the tasks below it. */
    z.object({ decision: allow, allowance: allowance.extract(["thread"]), conversationId: id }),
  ]),
  z.object({ decision: z.literal("decline"), reason: words("Enter a reason.").nullable() }),
]);
export type DecideInput = z.infer<typeof decideInput>;

export const toolRule = z.enum(["on", "ask", "off"]);
export type ToolRule = z.infer<typeof toolRule>;
/** A tool of an agent that people can change. */
export const agentTool = z.object({
  tool: z.string(),
  title: z.string(),
  about: z.string(),
  rule: toolRule,
  /** Reading never asks. */
  choices: z.array(toolRule),
  /** Who chose the rule, or null while nobody has. */
  set: z.object({ by: z.string(), at: instant }).nullable(),
  /** What people allowed on a card and nobody took back, oldest first. Only while it asks. */
  grants: z.array(
    z.object({
      by: z.string(),
      at: instant,
      /** For themselves, for one thread and its tasks, for one routine, or for everyone who uses the agent. */
      scope: z.enum(["person", "thread", "routine", "everyone"]),
    }),
  ),
});
export type AgentTool = z.infer<typeof agentTool>;
/** `base` is the rule the person saw. Choosing Ask also takes back what anyone allowed. */
export const setAgentToolInput = z.object({ rule: toolRule, base: toolRule });

export const conversation = z.object({
  tasks: z.array(task),
  /** Its own and those of tasks that began here, oldest first. */
  requests: z.array(requestCard),
  id,
  agent: namedAgent.extend({ kind: z.enum(["private", "public"]) }),
  /** Whether everyone who can use the agent sees it and can write in it. */
  shared: z.boolean(),
  /** The names of those who said something in `events`, by their ID. */
  names: z.record(id, z.string()),
  /**
   * Null once its model or device was removed, and in a copy for an agent without one. The next
   * follow-up or Continue then needs another one.
   */
  model: threadModel.nullable(),
  /** The name of the computer it runs on. Null for a model of the workspace. */
  device: z.string().nullable(),
  /** A `question`, `routine` or `company`, or `results` or `decided` of a new run, begins the events of the next. */
  events: z.array(conversationEvent),
  /** The runs of earlier questions, oldest first. They are complete or stopped. */
  earlier: z.array(run),
  /** The run of the newest question. */
  run,
  /** Whether the agent looks back at its longer work, or is about to, and may add what it learned. */
  isLookingBack: z.boolean(),
});

export const threadPlace = z.enum(["active", "snoozed", "settled"]);
const threadPerson = z.object({ userId: id, name: z.string() });
/** A thread as the lists show it. */
export const thread = z.object({
  id,
  /** What someone called it. Null shows `question`. */
  title: z.string().nullable(),
  /** How its first message begins. */
  question: z.string(),
  agent: namedAgent,
  /** The name of its model. Null once that one was removed. */
  model: z.string().nullable(),
  /** The name of the computer it runs on. Null for a model of the workspace. */
  device: z.string().nullable(),
  shared: z.boolean(),
  /** Who started it, and whether that is the caller. */
  starter: z.string(),
  isYours: z.boolean(),
  /** Who is responsible for it, by name. Never empty. */
  owners: z.array(threadPerson),
  status: runStatus,
  /** Whether its work goes on by itself once `device` is back. */
  waitsForDevice: z.boolean(),
  /** Whether a card in it or in a task below waits for a person. It is why a snoozed one came back. */
  isWaiting: z.boolean(),
  /** The issue that it is the work on. Null for any other thread, and while the issue is in Trash. */
  issueNumber: z.int().nullable(),
  /** The company or deal that it is the work on, by the same rule. */
  sales: aboutSales.nullable(),
  /** The routine that opened it for a run. Null for any other thread, and once that was deleted. */
  routine: routineRef.nullable(),
  /**
   * The routines that answer here, and when each runs next. A time that has passed waits for this
   * thread. It is null for one that only comes back when something happens.
   */
  returns: z.array(routineRef.extend({ nextAt: instant.nullable() })),
  /** When something last happened in it, or a snooze ended. */
  at: instant,
  /** `by` is the person or agent that put it there. Null when it settled after seven quiet days. */
  place: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("active") }),
    z.object({ kind: z.literal("snoozed"), until: instant, by: z.string() }),
    z.object({ kind: z.literal("settled"), by: z.string().nullable(), at: instant }),
  ]),
  /** Rises when a person writes, work fails, or someone snoozes, settles or wakes the thread. */
  revision: z.int(),
});
/** The work of an agent on an issue, a company or a deal. */
export const workThread = thread.pick({
  id: true,
  agent: true,
  status: true,
  waitsForDevice: true,
  isWaiting: true,
  at: true,
});
export type WorkThread = z.infer<typeof workThread>;
/** What someone calls a thread. Empty takes the name away. */
export const threadTitle = z
  .string()
  .trim()
  .max(120, "Use 120 characters or fewer.")
  .regex(printable, UNPRINTABLE);
/**
 * Changes a thread for everyone in it. `base` is what the person saw: the title for a new name, and
 * the `revision` for the rest.
 */
export const organizeInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("rename"), title: threadTitle, base: z.string().nullable() }),
  z.object({ action: z.literal("snooze"), until: instant, base: z.int() }),
  z.object({ action: z.literal("settle"), base: z.int() }),
  /** Ends a snooze, and reopens a settled thread. */
  z.object({ action: z.literal("wake"), base: z.int() }),
  /** Takes back a snooze or Settle. `snoozedUntil` is the snooze it had before. */
  z.object({ action: z.literal("undo"), snoozedUntil: instant.nullable(), base: z.int() }),
  /** Adds an owner. Naming someone else gives up the caller's own place. */
  z.object({ action: z.literal("assign"), userId: id }),
]);
export const threadPeople = z.array(threadPerson);

/** Where a page of threads ended. */
export const lastSeen = z.object({ at: instant, id });
/** `after` is the `next` of the page before, or null for the first page. */
export const conversationsInput = z.object({
  /** Null for the threads of all agents. */
  agentId: id.nullable(),
  place: threadPlace,
  after: lastSeen.nullable(),
});
export const conversationList = z.object({
  conversations: z.array(thread),
  /** How many there are in each place. */
  counts: z.record(threadPlace, z.int()),
  /** Null on the last page. */
  next: lastSeen.nullable(),
});

export const sharePreviewInput = z.object({ agentId: id });
/** What sharing an Only me thread with this public agent would show, and to whom. */
export const sharePreview = z.object({
  /** Stands for all of this and for the newest run. Sharing sends it back. */
  review: z.string(),
  agent: namedAgent,
  /** What the new thread starts on. Null when whoever writes first has to pick one. */
  model: pickedModel.nullable(),
  /** Everyone who can use the agent, by name. */
  people: threadPeople,
  /** The names of those who wrote the messages, by their ID. */
  names: z.record(id, z.string()),
  /** The first one that is included names the new thread. */
  messages: z.array(
    z.object({
      position,
      by: id,
      for: id.nullable(),
      isAnswer: z.boolean(),
      at: instant,
      /** As it will be copied. */
      text: z.string(),
      /** How many links it lost, because the agent cannot open what they lead to. */
      linksRemoved: z.int(),
      /** Offered. Only those that `shareInput` names are copied. */
      files,
    }),
  ),
});
export const shareInput = z.object({
  /** Of the new thread. It stays the same when they send the request again. */
  id,
  agentId: id,
  review: z.string(),
  /** The positions of the messages that stay private. */
  leftOut: z.array(position),
  files: z.array(id),
});

/** A thread that has something in the inbox. */
const inboxThread = z.object({ id, agentId: id, name: z.string() });
/**
 * A card that waits for the caller. `thread` is where the work began. Without `isOrigin`, the caller
 * cannot open that one, and it is the thread of the agent.
 */
export const inboxRequest = z.object({
  card: requestCard,
  thread: inboxThread,
  isOrigin: z.boolean(),
});
/** What an agent put there, or work that only a person can continue. */
const inboxItem = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("flagged"), agent: namedAgent, line: z.string(), at: instant }),
  z.object({ kind: z.literal("paused"), agent: namedAgent, reason: pauseReason, at: instant }),
]);
/** What happened in one thread since the caller last saw it, newest first. */
export const inboxNews = z.object({ thread: inboxThread, items: z.array(inboxItem).min(1) });
export const NEWS_LIMIT = 50;
/** `through` is from the newest item that the caller saw. Anything after it stays news. */
export const readInput = z.object({ through: instant });

export const threadMatch = z.object({
  id,
  /** How it begins, or what the task was called. */
  title: z.string(),
  agent: namedAgent,
  snippet,
  /** Who wrote the snippet in a private thread, when it is history that was copied from there. */
  copiedFrom: z.string().nullable(),
  /** Whether an agent handed it over. */
  isTask: z.boolean(),
});
/** What each lookup of one step gave the model, or one change, as Markdown, in the order of the lookups. */
export const stepResults = z.object({ results: z.array(z.string()) });

export type WaitReason = z.infer<typeof waitReason>;
export type Allowance = z.infer<typeof allowance>;
export type AgentInput = z.infer<typeof agentInput>;
export type AgentRoles = z.infer<typeof agentRoles>;
export type SetAgentRolesInput = z.infer<typeof setAgentRolesInput>;
export type AgentAccess = z.infer<typeof agentAccess>;
export type CreateAgentInput = z.infer<typeof createAgentInput>;
export type SaveAgentInput = z.infer<typeof saveAgentInput>;
export type AgentSummary = z.infer<typeof agentSummary>;
export type AgentVersion = z.infer<typeof agentVersion>;
export type Agent = z.infer<typeof agent>;
export type AskInput = z.infer<typeof askInput>;
export type SayInput = z.infer<typeof sayInput>;
export type StopInput = z.infer<typeof stopInput>;
export type CompanyInput = z.infer<typeof companyInput>;
export type Lookup = z.infer<typeof lookup>;
export type ReaderNames = z.infer<typeof readerNames>;
export type Change = z.infer<typeof change>;
export type Reply = z.infer<typeof reply>;
export type ConversationEvent = z.infer<typeof conversationEvent>;
export type SharePreviewInput = z.infer<typeof sharePreviewInput>;
export type SharePreview = z.infer<typeof sharePreview>;
export type ShareInput = z.infer<typeof shareInput>;
export type RunStatus = z.infer<typeof runStatus>;
export type PauseReason = z.infer<typeof pauseReason>;
export type Run = z.infer<typeof run>;
export type Conversation = z.infer<typeof conversation>;
export type ThreadPlace = z.infer<typeof threadPlace>;
export type Thread = z.infer<typeof thread>;
export type OrganizeInput = z.infer<typeof organizeInput>;
export type ThreadPeople = z.infer<typeof threadPeople>;
export type ConversationsInput = z.infer<typeof conversationsInput>;
export type ConversationList = z.infer<typeof conversationList>;
export type InboxRequest = z.infer<typeof inboxRequest>;
export type InboxNews = z.infer<typeof inboxNews>;
export type InboxItem = InboxNews["items"][number];
export type ReadInput = z.infer<typeof readInput>;
export type StepResults = z.infer<typeof stepResults>;

export type SaveConnectionInput = z.infer<typeof saveConnectionInput>;
export type PickedModel = z.infer<typeof pickedModel>;
export type ModelChoices = z.infer<typeof modelChoices>;
export type ModelConnection = z.infer<typeof modelConnection>;
export type Budget = z.infer<typeof budget>;
export type PersonBudget = z.infer<typeof personBudget>;
export type ModelSettings = z.infer<typeof modelSettings>;
export type OfferedModel = z.infer<typeof offeredModel>;
export type ModelFailure = z.infer<typeof modelFailure>;
export type ConnectionResult = z.infer<typeof connectionResult>;

export type PageAccessInput = z.infer<typeof pageAccessInput>;
export type SetPageAccessInput = z.infer<typeof setPageAccessInput>;
export type PageTextInput = z.infer<typeof pageTextInput>;
export type CreatePageInput = z.infer<typeof createPageInput>;
export type MovePageInput = z.infer<typeof movePageInput>;
export type SavePageInput = z.infer<typeof savePageInput>;
export type CompleteInput = z.infer<typeof completeInput>;
export type RewriteInput = z.infer<typeof rewriteInput>;
export type WrittenText = z.infer<typeof writtenText>;
export type PageAccess = z.infer<typeof pageAccess>;
export type PageListItem = z.infer<typeof pageListItem>;
export type Page = z.infer<typeof page>;
export type TrashedPage = z.infer<typeof trashedPage>;
export type PageRevisionSummary = z.infer<typeof pageRevisionSummary>;
export type PageRevision = z.infer<typeof pageRevision>;
export type PageMatch = z.infer<typeof pageMatch>;

export type PageEdit = z.infer<typeof activityLine>;
export type AgentChange = z.infer<typeof agentChange>;
export type PersonNote = z.infer<typeof personNote>;
export type SaveNoteInput = z.infer<typeof saveNoteInput>;

export type Me = z.infer<typeof me>;
export type WorkspaceSummary = z.infer<typeof workspaceSummary>;
export type Workspace = z.infer<typeof workspace>;
export type Member = z.infer<typeof member>;
export type Invitation = z.infer<typeof invitation>;
export type ReadRole = z.infer<typeof readRole>;
export type SaveReadRoleInput = z.infer<typeof saveReadRoleInput>;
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
  "role_exists",
  "role_held",
  "label_exists",
  "stage_exists",
  "stage_in_use",
  "field_exists",
  "choice_exists",
  "company_in_trash",
  "not_a_reader",
  "still_working",
  "already_running",
  "nothing_left",
  "not_finished",
  "request_open",
  "page_loop",
  "issue_loop",
  "customer_given",
  "two_customers",
  "deal_closed",
  "wrong_account",
  "mail_failed",
  "invite_only",
  "already_registered",
  "already_created",
  "already_known",
  "changed_elsewhere",
  "too_many_emails",
  "key_required",
  "connections_full",
  "models_full",
  "no_model",
  "model_removed",
  "device_in_shared",
  "budget_used_up",
  "weekly_budget_used_up",
  "server_unavailable",
  "sign_in_failed",
  "model_failed",
  "skill_exists",
  "skill_gone",
  "skill_pinned",
  "skill_refused",
  "file_too_large",
  "file_gone",
  "file_unreadable",
  "computer_unavailable",
  "already_recording",
  "recording_gone",
  "nothing_recorded",
  "wrong_code",
  "too_many_requests",
]);
export type ProblemCode = z.infer<typeof problemCode>;
const ofCustomer = z.object({ name: z.string(), customer: z.string() });
/**
 * `agents` comes with `role_held` and names the agents that have the role, and with `still_working`
 * those that work in the thread. `people` comes with `not_a_reader` and names
 * the teammates who cannot open the thread that a note or a place as its owner is for, and with
 * `weekly_budget_used_up` the one who has nothing left this week. `requests`
 * comes with `request_open` and has the titles of the cards that wait for a person. `detail` comes
 * with `skill_refused` and says what is wrong with the folder or its source, and with
 * `file_unreadable` for a file to import. `provider` comes with
 * `budget_used_up` and is the name of the one that has nothing left this month. `blocked` comes with a
 * refused `continueTask`: the paused thread that needs another model, and the name of its agent.
 * `triesLeft` comes with `wrong_code`. `known` comes with `already_known`: the company that has the
 * domain, or the contact that has the address. `clash` comes with `two_customers`: the project and
 * the deal that an issue cannot both have, each with its customer.
 */
export const problem = z.object({
  error: problemCode,
  agents: z.array(z.string()).optional(),
  people: z.array(z.string()).optional(),
  requests: z.array(z.string()).optional(),
  detail: z.string().optional(),
  provider: z.string().optional(),
  blocked: z.object({ conversationId: id, agent: z.string() }).optional(),
  triesLeft: z.int().optional(),
  known: customerRef.extend({ isTrashed: z.boolean() }).optional(),
  clash: z.object({ project: ofCustomer, deal: ofCustomer }).optional(),
});
export type Blocked = NonNullable<z.infer<typeof problem>["blocked"]>;
export type KnownCustomer = NonNullable<z.infer<typeof problem>["known"]>;
export type Clash = NonNullable<z.infer<typeof problem>["clash"]>;
