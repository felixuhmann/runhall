import {
  change,
  connectedChange,
  customerName,
  projectRef,
  lastSeen,
  MAC,
  PAGE_BODY_LENGTH,
  readerNames,
  routineRef,
  salesRef,
  searchInput,
  threadPlace,
} from "@company/shared";
import type { Change, Lookup } from "@company/shared";
import { z } from "zod";
import { foundSkills, skillLookup } from "../skills/loaded-skill.text.ts";
import {
  changedIssue,
  findIssuesTool,
  issueLookup,
  readIssueTool,
} from "../issues/issues.schemas.ts";
import { customerChange, customerLookup, customersInWords } from "../customers/customers.text.ts";
import { dealLookup, dealsInWords } from "../deals/deals.text.ts";
import { projectChange, projectLookup, projectsInWords } from "../projects/projects.text.ts";
import { reportInWords, reportLookup } from "../deals/report.text.ts";
import { changeIn, handedOver, receiptIn } from "../computers/receipts.text.ts";
import { isConnected } from "../connections/connected-tools.rules.ts";
import { macResult } from "../devices/call-card.rules.ts";
import { DIFFERS, UNKNOWN } from "../runs/requests.text.ts";

import { partOf } from "../../platform/text-part.ts";
export { partOf };
export { PART_LENGTH } from "../../platform/text-part.ts";

export const searchPagesTool = {
  input: z.object({ query: z.string() }),
  output: z.object({
    pages: z.array(z.object({ id: z.string(), title: z.string(), snippet: z.string() })),
    sales: z.array(salesRef.extend({ company: z.string().nullable(), snippet: z.string() })),
  }),
};
const pageName = z.object({ id: z.string(), title: z.string() });
export const readPageTool = {
  input: z.object({ pageId: z.string(), from: z.int().min(0).max(PAGE_BODY_LENGTH).optional() }),
  output: z.object({
    id: z.string(),
    title: z.string(),
    lastEdit: z.object({ by: z.string(), at: z.string() }),
    parent: pageName.optional(),
    related: z.array(pageName),
    projects: z.array(projectRef),
    companies: z.array(customerName),
    deals: z.array(customerName),
    readers: readerNames,
    text: z.string(),
    more: z.string().optional(),
  }),
};
/** The largest INTEGER in PostgreSQL. Looking up a larger position fails instead of finding nothing. */
const MAX_POSITION = 2_147_483_647;
export const readStepTool = {
  input: z.object({
    step: z.int().positive().max(MAX_POSITION),
    toolCallId: z.string().optional(),
    from: z.int().min(0).optional(),
  }),
};

const threadStatus = z.enum(["working", "waiting", "idle"]);
export type ThreadStatus = z.infer<typeof threadStatus>;
/** Lower case, because threads are locked in the order of their IDs. */
const threadId = z.uuid().toLowerCase();
/** Only what was copied from a private thread has it, and says so. */
const history = z.string().optional();
const threadName = z.object({ id: z.string(), title: z.string(), agentId: z.string() });
/**
 * Where a page of found threads ended. With words it is how many came before, because how well each
 * fits changes a little with everything that people write.
 */
const shownBefore = z.object({ skip: z.int().positive() });
export type ThreadCursor = z.infer<typeof shownBefore> | z.infer<typeof lastSeen>;
export const findThreadsTool = {
  input: z.object({
    words: searchInput.shape.query.optional(),
    agentId: z.uuid().optional(),
    status: threadStatus.optional(),
    place: threadPlace.optional(),
    before: z.union([shownBefore, lastSeen]).optional(),
  }),
  output: z.object({
    threads: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        agent: z.object({ id: z.string(), name: z.string() }),
        status: threadStatus,
        place: threadPlace,
        lastActivity: z.string(),
        /** The agent whose task it is. */
        handedOverBy: z.string().optional(),
        /** Says who wrote it when it was copied. */
        found: z
          .object({ position: z.int(), text: z.string(), by: z.string().optional(), history })
          .optional(),
      }),
    ),
    next: z.union([shownBefore, lastSeen]).optional(),
  }),
};
export const readThreadTool = {
  input: z.object({
    threadId,
    before: z.int().positive().max(MAX_POSITION).optional(),
    from: z
      .int()
      .min(0)
      .max(MAX_POSITION - 1)
      .optional(),
  }),
  output: z.object({
    thread: threadName,
    status: threadStatus,
    place: threadPlace,
    messages: z.array(
      z.object({ position: z.int(), by: z.string(), at: z.string(), text: z.string(), history }),
    ),
    more: z.string().optional(),
  }),
};
const message = z.string().trim().min(1);
export const messageThreadTool = {
  input: z.object({
    threadId,
    text: message,
    wake: z.boolean(),
    files: handedOver,
  }),
};
export const startThreadTool = {
  input: z.object({ agentId: z.uuid().optional(), text: message }),
};
/** What both of them answer when they did something. Otherwise it is a sentence. */
const changedThread = z.object({ thread: threadName, text: z.string() });
export type ChangedThread = z.infer<typeof changedThread>;

export const NO_THREAD = "There is no thread with this ID.";
/** What `write_page` and `edit_page` give back. The page is null when nothing was saved. */
export const written = z.object({
  text: z.string(),
  page: pageName.extend({ revision: z.int(), readers: readerNames }).nullable(),
});
export type Written = z.infer<typeof written>;

/** What `organize_thread` gives back, and whether that changed the thread. */
const organized = z.object({ text: z.string(), isDone: z.boolean() });
export type Organized = z.infer<typeof organized>;

export const NOT_FOUND = "There is no page with this ID.";

export const connectedResult = connectedChange.extend({ text: z.string() });

/** Store the complete receipt once. The model pages through it without making the call again. */
export function forModel({
  output,
  step,
  toolCallId,
}: {
  output: z.core.util.JSONType;
  step: number;
  toolCallId: string;
}) {
  const receipt = connectedResult.safeParse(output).data;
  if (!receipt) {
    return output;
  }
  const { text, more } = partOf(receipt.text);
  if (!more) {
    return output;
  }
  return {
    ...receipt,
    text,
    more:
      more +
      " Use read_step with step " +
      step +
      " and toolCallId " +
      toolCallId +
      ". Do not make the call again.",
  };
}

const escaped = (text: string) => text.replaceAll(/[\\[\]]/gu, String.raw`\$&`);

const oneLine = (text: string) => text.replaceAll(/\s+/gu, " ").trim();

/** A tool result as Markdown for the person who asked. */
export function resultOf(output: unknown, tool?: string): string {
  if (tool && isConnected(tool)) {
    const reply = connectedResult.safeParse(output).data;
    if (reply?.status === "unknown" || output === UNKNOWN) {
      return "Sent. No answer came back, so it may have worked.";
    }
    if (!reply) {
      if (output === DIFFERS) {
        return "Not sent. The account or tool changed.";
      }
      return typeof output === "string" && output.startsWith("Not sent.")
        ? output
        : "Not sent. " + String(output);
    }
    const { text, more } = partOf(reply.text);
    return more
      ? text +
          "\nReply cut short after " +
          text.length.toLocaleString("en") +
          " of " +
          reply.text.length.toLocaleString("en") +
          " characters."
      : text;
  }
  const { data: found } = searchPagesTool.output.safeParse(output);
  if (found) {
    return (
      [
        ...found.pages.map(({ id, title, snippet }) => ({ to: `page:${id}`, title, snippet })),
        ...found.sales.map(({ kind, id, name, company, snippet }) => ({
          to: `${kind}:${id}`,
          title: [name, ...(company === null ? [] : [company])].join(" · "),
          snippet,
        })),
      ]
        .map(({ to, title, snippet }) => `- [${escaped(title)}](${to}) ${oneLine(snippet)}`)
        .join("\n") || "It found nothing."
    );
  }
  const { data: issues } = findIssuesTool.output.safeParse(output);
  if (issues) {
    const { issues: shown, total } = issues;
    const lines = shown.map(
      ({ key, number, title, found: hit = "" }) =>
        `- [${escaped(`${key} ${title}`)}](issue:${number}) ${oneLine(hit)}`,
    );
    const more = total > shown.length ? `\n\nThe first ${shown.length} of ${total} issues.` : "";
    return lines.join("\n") + more || "It found no issues.";
  }
  const { data: issue } = readIssueTool.output.safeParse(output);
  if (issue) {
    const comments = issue.comments.map(({ by, text }) => `**${escaped(by)}**\n\n${text}`);
    return [issue.text, ...comments].join("\n\n");
  }
  const work =
    projectsInWords(output, { escaped, oneLine }) ??
    customersInWords(output, { escaped, oneLine }) ??
    dealsInWords(output, { escaped, oneLine }) ??
    reportInWords(output);
  if (work !== null) {
    return work;
  }
  const { data: list } = findThreadsTool.output.safeParse(output);
  if (list) {
    return (
      list.threads
        .map(({ title, agent, found: hit }) => {
          const writer = hit?.history ? `${escaped(hit.by ?? "")}, copied: ` : "";
          const words = hit ? `: ${writer}${oneLine(hit.text)}` : "";
          return `- **${escaped(oneLine(title))}** · ${escaped(agent.name)}${words}`;
        })
        .join("\n") || "It found no threads."
    );
  }
  const { data: opened } = readThreadTool.output.safeParse(output);
  if (opened) {
    return opened.messages
      .map(({ by, text, history: mark }) =>
        [`**${escaped(by)}**`, ...(mark ? [`_${mark}_`] : []), text].join("\n\n"),
      )
      .join("\n\n");
  }
  const skills = foundSkills(output);
  if (skills !== null) {
    return skills;
  }
  const receipt = receiptIn(output);
  if (receipt) {
    const { output, said, shown } = receipt;
    // What the model is told about a command that goes on is no word for people.
    return output || (shown.kind === "command" && shown.outcome.kind === "running" ? "" : said);
  }
  const { data: part } = z.object({ text: z.string() }).safeParse(output);
  return part?.text ?? (typeof output === "string" ? output : "");
}

const foundRoutines = z.object({ routines: z.array(z.unknown()) });

export function lookupOf(
  { toolName, input }: { toolName: string; input: unknown },
  output?: unknown,
): Lookup | null {
  const isDone = output !== undefined;
  if (toolName === "search_pages") {
    const { data: call } = searchPagesTool.input.safeParse(input);
    const { data: result } = searchPagesTool.output.safeParse(output);
    return (
      (call && {
        kind: "search",
        query: call.query,
        found: isDone ? (result?.pages.length ?? 0) : null,
        inSales: result?.sales.length ?? 0,
      }) ??
      null
    );
  }
  if (toolName === "read_step") {
    const { data: call } = readStepTool.input.safeParse(input);
    return call ? { kind: "step", position: call.step } : null;
  }
  if (toolName === "find_threads") {
    const { data: call } = findThreadsTool.input.safeParse(input);
    const { data: result } = findThreadsTool.output.safeParse(output);
    return (
      (call && {
        kind: "threads",
        query: call.words ?? null,
        found: isDone ? (result?.threads.length ?? 0) : null,
        hasMore: result?.next !== undefined,
      }) ??
      null
    );
  }
  if (toolName === "read_thread") {
    const { data: opened } = readThreadTool.output.safeParse(output);
    return { kind: "thread", thread: opened?.thread ?? null, isDone };
  }
  if (toolName === "find_routines") {
    const { data: result } = foundRoutines.safeParse(output);
    return { kind: "routines", found: isDone ? (result?.routines.length ?? 0) : null };
  }
  if (toolName === "read_routine") {
    return { kind: "routine", routine: routineRef.safeParse(output).data ?? null, isDone };
  }
  const { data: page } = pageName.safeParse(output);
  return toolName === "read_page"
    ? { kind: "read", page: page ? { id: page.id, title: page.title } : null, isDone }
    : (issueLookup(toolName, input, output) ??
        projectLookup(toolName, input, output) ??
        customerLookup(toolName, input, output) ??
        dealLookup(toolName, input, output) ??
        reportLookup(toolName, input, output) ??
        skillLookup(toolName, input, output));
}

const didToIssue = {
  create_issue: "created",
  change_issue: "changed",
  comment_on_issue: "commented",
} as const;

/** What `save_routine` and `control_routine` give back when they did something. Otherwise a sentence. */
const changedRoutine = z.object({
  routine: routineRef,
  did: z.enum(["created", "changed", "paused", "resumed", "started", "ended", "deleted"]),
  text: z.string(),
});
export type ChangedRoutine = z.infer<typeof changedRoutine>;

/** What a call did that a thread shows. Null for calls that do something else. */
export function changeBy({ tool, output }: { tool: string; output: unknown }): Change | null {
  if (tool === "message_thread" || tool === "start_thread") {
    const thread = changedThread.safeParse(output).data?.thread ?? null;
    return { kind: "thread", isNew: tool === "start_thread", thread };
  }
  if (tool === "create_issue" || tool === "change_issue" || tool === "comment_on_issue") {
    const saved = changedIssue.safeParse(output).data;
    const did = didToIssue[tool];
    return { kind: "issue", did, ...(saved ?? { text: String(output), issue: null }) };
  }
  if (tool === "save_routine" || tool === "control_routine") {
    const saved = changedRoutine.safeParse(output).data;
    return {
      kind: "routine",
      ...(saved ?? { did: "changed", text: String(output), routine: null }),
    };
  }
  if (tool === "organize_thread") {
    // Words alone say why it never ran.
    return typeof output === "string"
      ? { kind: "organized", text: output, isDone: false }
      : { kind: "organized", ...organized.parse(output) };
  }
  if (tool.startsWith("browser_") || tool.startsWith("screen_")) {
    const shown = z.object({ shown: change }).safeParse(output).data?.shown;
    return shown?.kind === "browser" || shown?.kind === "picture" ? shown : null;
  }
  if (isConnected(tool)) {
    return (
      connectedChange.safeParse(output).data ?? {
        kind: "connected",
        title: "Connected tool",
        status: output === UNKNOWN ? "unknown" : "blocked",
      }
    );
  }
  if (tool === MAC) {
    const { data } = macResult.safeParse(output);
    return data
      ? { kind: "mac", title: data.title, platform: data.platform, status: data.status }
      : null;
  }
  if (tool !== "write_page" && tool !== "edit_page") {
    return projectChange(tool, output) ?? customerChange(tool, output) ?? changeIn(output);
  }
  const page = written.safeParse(output).data?.page;
  return {
    kind: "page",
    isNew: tool === "write_page",
    page: page ? { id: page.id, title: page.title, readers: page.readers } : null,
  };
}
