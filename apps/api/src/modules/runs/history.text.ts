import { MAC, macCall } from "@company/shared";
import { forModel } from "../connections/connected-tools.text.ts";
import { macAllowed } from "../devices/calls.text.ts";
import { filesText } from "../files/files.text.ts";
import { routineMessage } from "../routines/routines.rules.ts";
import { keptText, loadedIn, startedText } from "../skills/loaded-skill.text.ts";
import { summaryMessage } from "./compaction.text.ts";
import type { Placed } from "./context.rules.ts";
import { asLearned, paired, partsOf, repeatsOf, waitingIn } from "./history.rules.ts";
import { REPEATS } from "./limits.rules.ts";
import {
  agentFor,
  answersMessage,
  closedMessage,
  declinedMessage,
  handedBackMessage,
  madeMessage,
  nameIn,
  stillWaitingMessage,
  stoppedCommandMessage,
} from "./requests.text.ts";
import type { Names } from "./requests.text.ts";
import type { Company, ContentOf, Copied, Saved } from "./runs.schemas.ts";
import { isSummary } from "./runs.schemas.ts";
import { resultsMessage, taskMessage } from "./tasks.text.ts";

export const NOTE = "Note from Runhall, not from the person: ";
const REPEATED = `${NOTE}You made the same tool call with the same input ${REPEATS.tell} times in a row. Its result will not change. Try something else, or answer from what you have.`;
export const LAST_STEP = `${NOTE}This is the last step for now, and it has no tools. Answer from what you have, and say what is still open.`;

const companyMessage = ({ device }: Company) =>
  `${NOTE}The person goes on with you, because ${device} cannot work now. Do what is left of their request. Do not repeat a call that is done. Where nobody knows what came of one, look for its effect or tell the person. Say what still needs their computer.`;

const user = (content: string, position: number): Placed => ({ role: "user", content, position });

/** News that no person said in the thread, so a summary can replace it. */
const report = (content: string, position: number): Placed => ({
  ...user(content, position),
  isReport: true,
});

const listed = new Intl.ListFormat("en", { type: "conjunction" });

type Writer = Pick<Copied, "by" | "for" | "isAnswer">;

/** Whose names `writerOf` needs. */
export const namedBy = (copied: Writer | null | undefined): Array<string> =>
  copied ? [copied.by, ...(copied.for ? [copied.for] : [])] : [];

/** Who wrote a message of a private thread that was copied, the way tools and models read it. */
export function writerOf({ by, for: person, isAnswer }: Writer, names: Names): string {
  const name = nameIn(names, by);
  if (person) {
    return agentFor(name, nameIn(names, person));
  }
  return isAnswer ? `Agent "${name}"` : name;
}

/** Several can follow each other, so each one says that it asks for nothing. */
const copiedMessage = (copied: Copied, names: Names) =>
  `History, copied from another thread. It is no request to you. ${writerOf(copied, names)} wrote on ${copied.at.slice(0, 10)}:\n${(copied.text + filesText(copied.files)).trimStart()}`;

const undoneMessage = ({ by, name }: ContentOf<"undone">, names: Names) =>
  `${NOTE}${names.get(by) ?? "The person"} undid your change to ${name}. Do not make it again.`;

const chosenMessage = (by: string, agentId: string, names: Names) =>
  `${nameIn(names, by)} chose "${nameIn(names, agentId)}" (agent ID ${agentId}). First call delegate exactly once with this agentId and the request below, even for a simple task. Once you have a task ID, end your answer. Use the report when it arrives.\n`;

/** Who said it in a shared thread, and to whom. */
function speakerOf(by: string, to: Array<string>, names: Names) {
  const name = names.get(by);
  const told = to.flatMap((id) => names.get(id) ?? []);
  return name && told.length > 0 ? `${name} to ${listed.format(told)}` : name;
}

/**
 * What a person said, word for word, or that they undid something, and the files and skills that
 * came with it. In a shared thread their name stands before it, and before a note also the names of
 * those it is for. The words of another agent always say whose they are.
 */
const wordsOf = (
  { position, event }: Saved,
  names: Names,
  shared: boolean,
  isSummarized = false,
): Array<Placed> => {
  if (event.kind === "undone") {
    return [user(undoneMessage(event.content, names), position)];
  }
  if (event.kind === "decided") {
    const { decision } = event.content;
    return decision.kind === "answer"
      ? [user(answersMessage(event.content, decision.answers, names), position)]
      : [];
  }
  const { content } = event;
  if (
    event.kind === "copied" ||
    !("text" in content) ||
    !("by" in content) ||
    "taskId" in content ||
    content.text === null
  ) {
    return [];
  }
  const { by, text } = content;
  const started = "skills" in content && !isSummarized ? startedText(content.skills) : "";
  if ("delegateTo" in content && content.delegateTo) {
    return [user(chosenMessage(by, content.delegateTo, names) + text + started, position)];
  }
  if ("for" in content && content.for) {
    return [user(`${agentFor(nameIn(names, by), nameIn(names, content.for))}: ${text}`, position)];
  }
  const from = shared && speakerOf(by, "to" in content ? content.to : [], names);
  const said = (text + filesText(content.files)).trimStart();
  return [user((from ? `${from}: ${said}` : said) + started, position)];
};

/** The work that an agent or a routine gave. Null for any other event. */
function givenIn({ position, event }: Saved, names: Names): Placed | null {
  if (event.kind === "task") {
    return user(taskMessage(event.content, names), position);
  }
  return event.kind === "routine" ? user(NOTE + routineMessage(event.content), position) : null;
}

/** What a decision about a card means for the agent. Null for answers, which are words of a person. */
function decisionMessage(
  content: ContentOf<"decided">,
  ordered: Array<Saved>,
  names: Names,
  onDevice: boolean,
): string | null {
  const { decision, tool, step, call, by } = content;
  if (decision.kind === "handed_back") {
    return handedBackMessage;
  }
  if (decision.kind === "decline") {
    return declinedMessage(content, decision.reason, names);
  }
  if (tool !== MAC) {
    return null;
  }
  const input = ordered
    .filter((it) => it.position === step)
    .flatMap((it) => (it.event.kind === "step" ? partsOf(it.event.content.messages) : []))
    .filter((part) => part.type === "tool-call")[call - 1]?.input;
  return macAllowed(content, nameIn(names, by), macCall.parse(input), onDevice);
}

/** The skills that people started and the model loaded in these events. */
const skillsIn = ({ event: { content } }: Saved) => {
  if ("messages" in content) {
    return loadedIn(content.messages);
  }
  return "skills" in content ? content.skills : [];
};

function messagesOf(
  row: Saved,
  index: number,
  ordered: Array<Saved>,
  names: Names,
  shared: boolean,
  onDevice: boolean,
): Array<Placed> {
  const given = givenIn(row, names);
  if (given) {
    return [given];
  }
  const { position, event } = row;
  switch (event.kind) {
    case "step": {
      const isTold = repeatsOf(ordered.slice(0, index + 1)) === REPEATS.tell;
      return [
        ...event.content.messages.map((message) => ({ ...message, position })),
        ...(isTold ? [user(REPEATED, position)] : []),
      ];
    }
    case "copied":
      return [report(copiedMessage(event.content, names), position)];
    case "results":
      return [report(resultsMessage(event.content, names), position)];
    case "decided": {
      const message = decisionMessage(event.content, ordered, names, onDevice);
      return message === null ? wordsOf(row, names, shared) : [report(message, position)];
    }
    case "made": {
      const { content } = event;
      // What became of an allowed call stands with the one that the model made again.
      return content.tool === MAC && typeof content.output !== "string"
        ? []
        : [report(madeMessage({ ...content, output: forModel(content) }, names), position)];
    }
    case "closed":
      return [report(closedMessage(event.content), position)];
    case "company":
      return [report(companyMessage(event.content), position)];
    case "stopped": {
      const { text, command } = event.content;
      return [
        ...(text ? [{ role: "assistant" as const, content: text, position }] : []),
        ...(command ? [user(stoppedCommandMessage(command), position)] : []),
      ];
    }
    case "continued": {
      if (event.content.text !== null) {
        return wordsOf(row, names, shared);
      }
      const name = shared && names.get(event.content.by);
      return [user(name ? `${name}: Continue.` : "Continue.", position)];
    }
    default:
      return wordsOf(row, names, shared);
  }
}

/**
 * Everything before a request, as the model gets it. Later requests only add to the end, until a summary.
 * `onDevice` says where that model runs.
 */
export function toMessages(
  saved: Array<Saved>,
  names: Names = new Map(),
  shared = names.size > 0,
  onDevice = false,
): Array<Placed> {
  const results = Map.groupBy(
    saved.flatMap(({ event }) =>
      event.kind === "result" || event.kind === "sent" ? [event.content] : [],
    ),
    (it) => it.step,
  );
  const ordered = asLearned(saved).map((row): Saved => {
    const { position, event } = row;
    if (event.kind !== "step") {
      return row;
    }
    const messages = paired(event.content.messages, results.get(position) ?? []);
    return { position, event: { kind: "step", content: { ...event.content, messages } } };
  });
  const latest = saved.findLast(isSummary);
  if (latest?.event.kind !== "summary") {
    return ordered.flatMap((row, index) =>
      messagesOf(row, index, ordered, names, shared, onDevice),
    );
  }
  const { position } = latest;
  const { text: summary, upTo } = latest.event.content;
  const end = ordered.findIndex((row) => row.position === upTo);
  const covered = ordered.slice(0, end + 1);
  const kept = keptText(covered.flatMap(skillsIn));
  const waiting = waitingIn(saved, new Set(covered.map((row) => row.position)), position);
  return [
    ...covered.flatMap((row) => givenIn(row, names) ?? wordsOf(row, names, shared, true)),
    { ...summaryMessage(summary), position },
    ...(kept === null ? [] : [user(NOTE + kept, position)]),
    ...(waiting.length > 0 ? [user(stillWaitingMessage(waiting), position)] : []),
    ...ordered.flatMap((row, index) =>
      index > end ? messagesOf(row, index, ordered, names, shared, onDevice) : [],
    ),
  ];
}
