import { z } from "zod";
import { devicePlatform } from "../devices/pairing.ts";
import { threadFile } from "../files/file.ts";
import {
  salesRef,
  projectRef,
  issueName,
  projectKind,
  projectName,
  salesKind,
  customerName,
} from "../names.ts";
import { readerNames } from "../pages/page.ts";
import { id, versionNumber } from "../primitives.ts";
import { routineRef } from "../routines/ref.ts";
import { commandOutcome } from "./command.ts";

const threadName = z.object({ id, title: z.string(), agentId: id });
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
/** A skill, in the version that a run works with. */
export const runSkill = z.object({ id, name: z.string(), version: versionNumber });
/** What a step looked at. `found` is null until it is known. A page or thread is null until it opens. */
export const lookup = z.discriminatedUnion("kind", [
  /** `found` counts pages, `inSales` companies, contacts and deals, and `inRoutines` routines. */
  z.object({
    kind: z.literal("search"),
    query: z.string(),
    found: z.int().nullable(),
    inSales: z.int(),
    inRoutines: z.int(),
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
export const connectedChange = z.object({
  kind: z.literal("connected"),
  title: z.string(),
  status: z.enum(["success", "failed", "blocked", "unknown"]),
});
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
    did: z.enum([
      "created",
      "changed",
      "paused",
      "resumed",
      "started",
      "ended",
      "trashed",
      "restored",
    ]),
    text: z.string(),
    routine: routineRef.nullable(),
  }),
  /** Null when it did not suggest one, and `text` says why. Its card stands in the thread. */
  z.object({ kind: z.literal("suggestion"), text: z.string(), suggestion: routineRef.nullable() }),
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

/** What each lookup of one step gave the model, or one change, as Markdown, in the order of the lookups. */
export const stepResults = z.object({ results: z.array(z.string()) });

export type Lookup = z.infer<typeof lookup>;
export type Change = z.infer<typeof change>;
export type StepResults = z.infer<typeof stepResults>;
