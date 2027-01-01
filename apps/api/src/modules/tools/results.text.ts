import { change, connectedChange, MAC, routineRef } from "@company/shared";
import type { Change, Lookup } from "@company/shared";
import { z } from "zod";
import { partOf } from "../../platform/text-part.ts";
import { changeIn, receiptIn } from "../computers/receipts.text.ts";
import { isConnected } from "../connections/connected-tools.rules.ts";
import { connectedResult } from "../connections/connected-tools.text.ts";
import { customerChange, customerLookup, customersInWords } from "../customers/customers.text.ts";
import { dealLookup, dealsInWords } from "../deals/deals.text.ts";
import { reportInWords, reportLookup } from "../deals/report.text.ts";
import { macResult } from "../devices/calls.schemas.ts";
import { changedIssue, findIssuesTool, readIssueTool } from "../issues/issues.schemas.ts";
import { didToIssue, issueLookup, labelChange } from "../issues/issues.text.ts";
import { searchPagesTool, pageName, written } from "../pages/pages.schemas.ts";
import { projectChange, projectLookup, projectsInWords } from "../projects/projects.text.ts";
import { changedRoutine, foundRoutines, suggested } from "../routines/routines.schemas.ts";
import { DIFFERS, UNKNOWN } from "../runs/requests.text.ts";
import { settingsChange } from "../sales-fields/sales-fields.text.ts";
import { importChange } from "../sales-import/sales-import.text.ts";
import { foundSkills, skillLookup } from "../skills/skills.text.ts";
import {
  findThreadsTool,
  readThreadTool,
  readStepTool,
  changedThread,
  organized,
} from "../threads/threads.schemas.ts";
import { trashChange } from "../workspaces/trash.text.ts";

export { partOf };
export { PART_LENGTH } from "../../platform/text-part.ts";

const escaped = (text: string) => text.replaceAll(/[\\[\]]/gu, String.raw`\$&`);

const oneLine = (text: string) => text.replaceAll(/\s+/gu, " ").trim();

function connectedInWords(output: unknown): string {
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

function foundInWords(output: unknown): string | null {
  const { data: found } = searchPagesTool.output.safeParse(output);
  if (!found) {
    return null;
  }
  return (
    [
      ...found.pages.map(({ id, title, snippet }) => ({ to: `page:${id}`, title, snippet })),
      ...found.sales.map(({ kind, id, name, company, snippet }) => ({
        to: `${kind}:${id}`,
        title: [name, ...(company === null ? [] : [company])].join(" · "),
        snippet,
      })),
      ...found.routines.map(({ id, name, agent, snippet }) => ({
        to: `routine:${id}`,
        title: `${name} · ${agent}`,
        snippet,
      })),
    ]
      .map(({ to, title, snippet }) => `- [${escaped(title)}](${to}) ${oneLine(snippet)}`)
      .join("\n") || "It found nothing."
  );
}

function issuesInWords(output: unknown): string | null {
  const { data: issues } = findIssuesTool.output.safeParse(output);
  if (!issues) {
    return null;
  }
  const { issues: shown, total } = issues;
  const lines = shown.map(
    ({ key, number, title, found: hit = "" }) =>
      `- [${escaped(`${key} ${title}`)}](issue:${number}) ${oneLine(hit)}`,
  );
  const more = total > shown.length ? `\n\nThe first ${shown.length} of ${total} issues.` : "";
  return lines.join("\n") + more || "It found no issues.";
}

function issueInWords(output: unknown): string | null {
  const { data: issue } = readIssueTool.output.safeParse(output);
  if (!issue) {
    return null;
  }
  const comments = issue.comments.map(({ by, text }) => `**${escaped(by)}**\n\n${text}`);
  return [issue.text, ...comments].join("\n\n");
}

function threadsInWords(output: unknown): string | null {
  const { data: list } = findThreadsTool.output.safeParse(output);
  if (!list) {
    return null;
  }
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

function threadInWords(output: unknown): string | null {
  const { data: opened } = readThreadTool.output.safeParse(output);
  if (!opened) {
    return null;
  }
  return opened.messages
    .map(({ by, text, history: mark }) =>
      [`**${escaped(by)}**`, ...(mark ? [`_${mark}_`] : []), text].join("\n\n"),
    )
    .join("\n\n");
}

function receiptInWords(output: unknown): string | null {
  const receipt = receiptIn(output);
  if (!receipt) {
    return null;
  }
  const { output: printed, said, shown } = receipt;
  // What the model is told about a command that goes on is no word for people.
  return printed || (shown.kind === "command" && shown.outcome.kind === "running" ? "" : said);
}

/** A tool result as Markdown for the person who asked. */
export function resultOf(output: unknown, tool?: string): string {
  if (tool && isConnected(tool)) {
    return connectedInWords(output);
  }
  const words =
    foundInWords(output) ??
    issuesInWords(output) ??
    issueInWords(output) ??
    projectsInWords(output, { escaped, oneLine }) ??
    customersInWords(output, { escaped, oneLine }) ??
    dealsInWords(output, { escaped, oneLine }) ??
    reportInWords(output) ??
    threadsInWords(output) ??
    threadInWords(output) ??
    foundSkills(output) ??
    receiptInWords(output);
  if (words !== null) {
    return words;
  }
  const { data: part } = z.object({ text: z.string() }).safeParse(output);
  return part?.text ?? (typeof output === "string" ? output : "");
}

function searchLookup(input: unknown, output: unknown): Lookup | null {
  const { data: call } = searchPagesTool.input.safeParse(input);
  const { data: result } = searchPagesTool.output.safeParse(output);
  return call
    ? {
        kind: "search",
        query: call.query,
        found: output === undefined ? null : (result?.pages.length ?? 0),
        inSales: result?.sales.length ?? 0,
        inRoutines: result?.routines.length ?? 0,
      }
    : null;
}

function threadsLookup(input: unknown, output: unknown): Lookup | null {
  const { data: call } = findThreadsTool.input.safeParse(input);
  const { data: result } = findThreadsTool.output.safeParse(output);
  return call
    ? {
        kind: "threads",
        query: call.words ?? null,
        found: output === undefined ? null : (result?.threads.length ?? 0),
        hasMore: result?.next !== undefined,
      }
    : null;
}

export function lookupOf(
  { toolName, input }: { toolName: string; input: unknown },
  output?: unknown,
): Lookup | null {
  const isDone = output !== undefined;
  switch (toolName) {
    case "search_pages":
      return searchLookup(input, output);
    case "find_threads":
      return threadsLookup(input, output);
    case "read_step": {
      const { data: call } = readStepTool.input.safeParse(input);
      return call ? { kind: "step", position: call.step } : null;
    }
    case "read_thread": {
      const { data: opened } = readThreadTool.output.safeParse(output);
      return { kind: "thread", thread: opened?.thread ?? null, isDone };
    }
    case "find_routines": {
      const { data: result } = foundRoutines.safeParse(output);
      return { kind: "routines", found: isDone ? (result?.routines.length ?? 0) : null };
    }
    case "read_routine":
      return { kind: "routine", routine: routineRef.safeParse(output).data ?? null, isDone };
    case "read_page": {
      const { data: page } = pageName.safeParse(output);
      return { kind: "read", page: page ? { id: page.id, title: page.title } : null, isDone };
    }
    default:
      return (
        issueLookup(toolName, input, output) ??
        projectLookup(toolName, input, output) ??
        customerLookup(toolName, input, output) ??
        dealLookup(toolName, input, output) ??
        reportLookup(toolName, input, output) ??
        skillLookup(toolName, input, output)
      );
  }
}

/** What a computer shows after a call in its browser or on its screen. */
function pictureBy(output: unknown): Change | null {
  const shown = z.object({ shown: change }).safeParse(output).data?.shown;
  return shown?.kind === "browser" || shown?.kind === "picture" ? shown : null;
}

const connectedBy = (output: unknown): Change =>
  connectedChange.safeParse(output).data ?? {
    kind: "connected",
    title: "Connected tool",
    status: output === UNKNOWN ? "unknown" : "blocked",
  };

function pageBy(tool: string, output: unknown): Change {
  const page = written.safeParse(output).data?.page;
  return {
    kind: "page",
    isNew: tool === "write_page",
    page: page ? { id: page.id, title: page.title, readers: page.readers } : null,
  };
}

/** What a call did that a thread shows. Null for calls that do something else. */
export function changeBy({ tool, output }: { tool: string; output: unknown }): Change | null {
  switch (tool) {
    case "message_thread":
    case "start_thread": {
      const thread = changedThread.safeParse(output).data?.thread ?? null;
      return { kind: "thread", isNew: tool === "start_thread", thread };
    }
    case "create_issue":
    case "change_issue":
    case "comment_on_issue": {
      const saved = changedIssue.safeParse(output).data;
      const did = didToIssue[tool];
      return { kind: "issue", did, ...(saved ?? { text: String(output), issue: null }) };
    }
    case "save_routine":
    case "control_routine": {
      const saved = changedRoutine.safeParse(output).data;
      return {
        kind: "routine",
        ...(saved ?? { did: "changed", text: String(output), routine: null }),
      };
    }
    case "suggest_routine":
      return {
        kind: "suggestion",
        ...(suggested.safeParse(output).data ?? { text: String(output), suggestion: null }),
      };
    case "organize_thread":
      // Words alone say why it never ran.
      return typeof output === "string"
        ? { kind: "organized", text: output, isDone: false }
        : { kind: "organized", ...organized.parse(output) };
    case MAC: {
      const { data } = macResult.safeParse(output);
      return data
        ? { kind: "mac", title: data.title, platform: data.platform, status: data.status }
        : null;
    }
    case "write_page":
    case "edit_page":
      return pageBy(tool, output);
  }
  if (tool.startsWith("browser_") || tool.startsWith("screen_")) {
    return pictureBy(output);
  }
  if (isConnected(tool)) {
    return connectedBy(output);
  }
  return (
    projectChange(tool, output) ??
    customerChange(tool, output) ??
    settingsChange(tool, output) ??
    importChange(tool, output) ??
    labelChange(tool, output) ??
    trashChange(tool, output) ??
    changeIn(output)
  );
}
