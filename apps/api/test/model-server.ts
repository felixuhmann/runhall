import { once } from "node:events";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { json } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { mailServer } from "./mcp-server.ts";

export const MODEL_KEY = "sk-scripted-0123456789abcdef";

const models = [
  {
    id: "works",
    name: "Scripted: Works",
    context_length: 32_000,
    supported_parameters: ["tools"],
    architecture: { output_modalities: ["text"] },
  },
  { id: "needs-key", max_model_len: 16_000 },
  { id: "ignores-tools" },
  { id: "forgets-result" },
  { id: "fails" },
  { id: "breaks-off" },
  { id: "hangs-up" },
  { id: "researcher" },
  { id: "teammate" },
  { id: "scribe" },
  { id: "slow-researcher" },
  { id: "silent" },
  { id: "stalls" },
  { id: "quotes-and-fails" },
  { id: "ends-with-length" },
  { id: "ends-with-error" },
  { id: "never-ends" },
  { id: "says-nothing" },
  { id: "sends-nul" },
  { id: "repeats" },
  { id: "repeats-until-told" },
  { id: "rereads" },
  { id: "outgrows" },
  { id: "writer" },
  { id: "thinks" },
  { id: "writes-at-length" },
  { id: "draws", architecture: { output_modalities: ["image"] } },
  { id: "lists-no-tools", supported_parameters: ["temperature"] },
];

const chatRequest = z.object({
  model: z.string(),
  messages: z.array(z.looseObject({ role: z.string(), content: z.unknown() })),
  tools: z.array(z.object({ function: z.object({ name: z.string() }) })).default([]),
});
type ChatRequest = z.output<typeof chatRequest>;

type Reply =
  | { kind: "json"; status: number; body: unknown; headers?: Record<string, string> }
  | {
      kind: "stream";
      chunks: Array<object>;
      wait?: { first?: number; next?: number };
      end?: "cut" | "stuck";
    };

const failure = (status: number, message: string) => ({
  kind: "json" as const,
  status,
  body: { error: { message, type: "scripted", code: null } },
});

const chunk = (delta: object, finish: string | null = null) => ({
  id: "chatcmpl-scripted",
  object: "chat.completion.chunk",
  created: 0,
  model: "scripted",
  choices: [{ index: 0, delta, finish_reason: finish }],
});
const report = (usage: object) => ({ ...chunk({}), choices: [], usage });
const usage = report({
  prompt_tokens: 20,
  completion_tokens: 5,
  total_tokens: 25,
  cost: 0.000125,
});
const say = (...texts: Array<string>) => ({
  kind: "stream" as const,
  chunks: [
    ...texts.map((text) => chunk({ role: "assistant", content: text })),
    chunk({}, "stop"),
    usage,
  ],
});

const UNPRICED = { prompt_tokens: 20, completion_tokens: 5 };
/** Replaces what a reply says it used. */
const using = (reply: ReturnType<typeof say>, used: object) => ({
  ...reply,
  chunks: reply.chunks.map((part) => (part === usage ? report(used) : part)),
});

let calls = 0;
const callTools = (tools: Array<{ name: string; input: object }>, reuse = false) => ({
  kind: "stream" as const,
  chunks: [
    chunk({
      role: "assistant",
      tool_calls: tools.map(({ name, input }, index) => ({
        index,
        id: reuse ? "reused" : "call_" + ++calls,
        type: "function",
        function: { name, arguments: JSON.stringify(input) },
      })),
    }),
    chunk({}, "tool_calls"),
    usage,
  ],
});
const callTool = (name: string, input: object = {}) => callTools([{ name, input }]);

/** A message is too short for a long page, so "{Words x100}" stands for the words 100 times. */
const repeated = (_: string, value: unknown) =>
  typeof value === "string"
    ? value.replaceAll(/\{(.+?) x(\d+)\}/gu, (_all, words: string, times: string) =>
        words.repeat(Number(times)),
      )
    : value;

const scripted = (text: string, word: "Calls" | "Then") => {
  const script = new RegExp(`${word}: (.+)`, "u").exec(text)?.[1];
  return script
    ? callTools(toolCalls.parse(JSON.parse(script, repeated)), text.includes("Reuse IDs."))
    : null;
};

/**
 * Scripted hand-offs. A task sees only its own instructions, so these work at any depth. It makes
 * the calls after “Then:” once the reports or the answers of a person have arrived.
 */
function teammate({ messages, tools }: ChatRequest): Reply {
  const last = messages.at(-1);
  const text = String(last?.content);
  const first = String(messages[1]?.content);
  const guide = /Use mail (guide|rates|missing)/u.exec(first)?.[1];
  if (guide) {
    const name = /(?:postage|personal-guide)@[a-f0-9]+/u.exec(String(messages[0]?.content))?.[0];
    if (!name) {
      return say("No server skill.");
    }
    if (last?.role === "user") {
      return callTool("load_skill", {
        name,
        ...(guide !== "guide" && { file: guide === "rates" ? "rates.md" : "../missing" }),
      });
    }
    return say(text);
  }
  const mail = /Use mail (\w+)/u.exec(first)?.[1];
  if (mail) {
    const args = { subject: "May figures", copies: ["Finance", "Sales"], draft: false };
    if (
      last?.role === "user" &&
      mail === "mail_199" &&
      tools.some((it) => it.function.name === "load_skill")
    ) {
      return callTool("load_skill", { name: "mail-merge" });
    }
    const isAsked =
      !text.startsWith("Note from Runhall") || text.includes("This is a run of your routine");
    if ((last?.role === "user" && isAsked) || text.includes("Find mail_199")) {
      if (tools.some((it) => it.function.name === "mcp_search")) {
        return callTool("mcp_search", { query: mail });
      }
      const direct = tools.find((it) => it.function.name.startsWith("mcp_" + mail + "_"));
      return direct
        ? callTool(direct.function.name, args)
        : say("Unavailable. " + String(messages[0]?.content).slice(-400));
    }
    const next =
      /The text has (\d+) characters.*Use read_step with step (\d+) and toolCallId (\S+)\./u.exec(
        text,
      );
    if (last?.role === "tool" && next) {
      return callTool("read_step", {
        step: Number(next[2]),
        toolCallId: next[3],
        from: Number(next[1]) - 48,
      });
    }
    if (last?.role === "tool" && text.includes("inputSchema")) {
      const result = z
        .object({ tools: z.array(z.object({ name: z.string() })) })
        .parse(JSON.parse(text));
      return callTool("mcp_call", { name: result.tools[0]?.name, arguments: args });
    }
    if (text.includes("Waiting for a person.")) {
      return say("I’m waiting for permission to send the mail.");
    }
    if (text.includes("Delivered")) {
      return say("Mail replied with “Delivered”.");
    }
    return say(text.slice(0, 2000));
  }
  if (text.includes("This is a run of your routine")) {
    return scripted(text, "Calls") ?? say("Nothing is late.");
  }
  // `Reply ["May"]` on a line of its own answers what a task asks.
  const [, answers] = /^Reply (\[.+\])$/mu.exec(first) ?? [];
  const questionId = /· asks · .+ question ([a-f0-9-]+)/u.exec(text)?.[1];
  if (answers && questionId && text.startsWith("Note from Runhall")) {
    return callTool("tasks", {
      action: "answer",
      questionId,
      answers: z.array(z.string()).parse(JSON.parse(answers)),
    });
  }
  if (text.startsWith("Note from Runhall")) {
    const then = scripted(first, "Then");
    if (then) {
      return then;
    }
    return say(
      first.includes("Calls:") || first.includes("Circle")
        ? "I used the reports. " + text
        : text.includes("· stopped")
          ? "I used the reports to prepare the May figures. One task was stopped."
          : "I used the reports to prepare the May figures and outline.",
    );
  }
  if (text.includes(" answered your questions of call ")) {
    if (first.includes("Ask again.")) {
      return callTool("ask_person", { questions: [{ question: `And ${++calls}?`, choices: [] }] });
    }
    return scripted(first, "Then") ?? say("I used your answers. " + text);
  }
  if (last?.role === "tool") {
    if (first.includes("Reuse IDs.") && messages.filter((it) => it.role === "tool").length === 1) {
      return callTools(
        [{ name: "delegate", input: { tasks: [{ title: "Second", task: "Second" }] } }],
        true,
      );
    }
    if (first.includes("Then fail.")) {
      return failure(400, "Failed.");
    }
    return say(
      first.includes("Show tools") || first.startsWith("Task ")
        ? messages
            .filter((it) => it.role === "tool")
            .map((it) => String(it.content))
            .join("\n")
        : "I handed over the work.",
    );
  }
  if (text.includes("Continue.")) {
    return say("Continued.");
  }
  const script = scripted(text, "Calls");
  if (script) {
    return script;
  }
  // Another message can arrive behind this one before the model reads either.
  const news = messages.slice(messages.findLastIndex(({ role }) => role !== "user") + 1);
  const flooded = /Write 100 times into ([a-f0-9-]+)/u.exec(JSON.stringify(news))?.[1];
  if (flooded) {
    return callTools(
      Array.from({ length: 100 }, (_, index) => ({
        name: "message_thread",
        input: { threadId: flooded, text: `Word ${index}.`, wake: index % 2 === 0 },
      })),
    );
  }
  if (text.includes("Circle")) {
    const [one, two] =
      text
        .match(/Circle [a-f0-9-]+ [a-f0-9-]+/u)?.[0]
        .split(" ")
        .slice(1) ?? [];
    return callTool("delegate", {
      tasks: [{ agentId: one, title: "Next", task: `Circle ${two} ${one}` }],
    });
  }
  // In a shared thread the name of whoever wrote it stands before it.
  if (/^(?:[^:\n]+: )?Task /u.test(text)) {
    if (text.includes("Pause here")) {
      return failure(400, "Paused.");
    }
    if (text.includes("Wait forever")) {
      return { kind: "stream", chunks: [], end: "stuck" };
    }
    const delay = text.includes("for May.") ? 12_000 : Number(/Wait (\d+)/u.exec(text)?.[1] ?? 500);
    return { ...say("The task is done."), wait: { first: delay } };
  }
  if (messages.length > 2) {
    return say("I read your message.");
  }
  const agentId = /agent ID ([a-f0-9-]+)/u.exec(text)?.[1];
  return callTool("delegate", {
    tasks: [
      { agentId, title: "Check the figures", task: "Check the figures for May." },
      { title: "Write the outline", task: "Write the outline for May." },
    ],
  });
}

/** Does an issue as its thread tells it: reads it, reports there once and leaves it to a person. */
function workOnIssue({ messages }: ChatRequest): Reply {
  const asked = messages.findLastIndex(
    ({ role, content }) => role === "user" && typeof content === "string",
  );
  const [, issue = ""] = / on ([A-Z]+-\d+)/u.exec(String(messages[asked]?.content)) ?? [];
  const done = messages.slice(asked + 1).filter(({ role }) => role === "assistant").length;
  const steps = [
    callTool("read_issue", { issue }),
    callTool("comment_on_issue", { issue, text: "The figures are ready." }),
    callTool("change_issue", { issue, status: "in_review" }),
  ];
  return steps[done] ?? say("I reported on the issue.");
}

const toolCalls = z.array(z.object({ name: z.string(), input: z.record(z.string(), z.unknown()) }));

/**
 * Follows a script in the last message: "Calls: " and a list of steps, each a list of calls. It then
 * repeats what the tools said. A message with "Too long" is one until there is a summary.
 */
function follow(request: ChatRequest, isThinking: boolean): Reply {
  const { messages } = request;
  if (isSummarizing(request)) {
    return say("Summary so far.");
  }
  const asked = messages.findLastIndex(
    ({ role, content }) => role === "user" && typeof content === "string",
  );
  const text = String(messages[asked]?.content);
  if (text.includes("Too long") && !JSON.stringify(messages).includes("Summary so far.")) {
    return failure(400, "prompt is too long");
  }
  const since = messages.slice(asked + 1);
  if (
    text.includes("Summarize for a picture") &&
    Array.isArray(messages.at(-1)?.content) &&
    !JSON.stringify(messages).includes("Summary so far.")
  ) {
    return failure(400, "prompt is too long");
  }
  const back = text.includes("The person who took over has handed the computer back");
  const source = back
    ? messages
        .slice(0, asked)
        .findLast((it) => it.role === "user" && typeof it.content === "string")?.content
    : text;
  const script = /Calls: (.+)/u.exec(String(source))?.[1];
  const steps = script ? z.array(toolCalls).parse(JSON.parse(script)) : [];
  const takeover = steps.findIndex((calls) =>
    calls.some(({ name }) => name === "ask_to_take_over"),
  );
  const offset = back ? takeover + 1 : 0;
  const done = since.filter(({ role }) => role === "assistant").length + offset;
  const page = since.findLast((it) => it.role === "tool");
  // It ends after it asked, as the tool says, and goes on when the computer is back.
  const isAsking = !back && takeover !== -1 && done > takeover;
  const step = (isAsking ? undefined : steps[done])?.map((call) => {
    if (call.input.ref !== "first_field") {
      return call;
    }
    const ref = /textbox[^\n]*?\[ref=(\w+)\]/u.exec(String(page?.content))?.[1];
    return { ...call, input: { ...call.input, ref } };
  });
  const customer = /Order sent for (\w+)/u.exec(String(page?.content))?.[1];
  const reply = step
    ? callTools(step)
    : say(
        customer
          ? `The order for ${customer} is sent.`
          : back && page
            ? told.parse(page.content)
            : "Done.",
      );
  if (!isThinking) {
    return reply;
  }
  const thought = chunk({ role: "assistant", reasoning_content: `Thought ${done + 1}.` });
  return { ...reply, chunks: [thought, ...reply.chunks] };
}

/** The words for the model in what a tool that writes returned. */
const told = z.string().transform((result) => {
  try {
    return z.object({ text: z.string() }).parse(JSON.parse(result)).text;
  } catch {
    return result;
  }
});

/** Writes a page, changes the page it wrote last and remembers a wish, when asked in plain words. */
function scribe({ messages }: ChatRequest): Reply {
  const last = messages.at(-1);
  if (last?.role === "tool") {
    return say(told.parse(last.content));
  }
  const text = String(last?.content);
  const wish = /Remember that (.+)/u.exec(text)?.[1];
  if (wish) {
    return callTool("remember", { edits: [{ old: "", new: wish }] });
  }
  if (text.includes("Write")) {
    const page = { title: "Report", body: "Costs fell.", readers: "everyone" };
    return callTool("write_page", page);
  }
  const pageId = [...JSON.stringify(messages).matchAll(/page:([\da-f-]{36})/gu)].at(-1)?.[1];
  return text.includes("Change") && pageId
    ? callTool("edit_page", { pageId, edits: [{ old: "fell", new: "rose" }] })
    : say("I read your message.");
}

/** Thinks before each reply, and signs its tool call as Gemini does. */
function think(messages: ChatRequest["messages"]): Reply {
  if (messages.at(-1)?.role === "tool") {
    return {
      kind: "stream",
      chunks: [
        chunk({ role: "assistant", reasoning_content: "Thought about the result." }),
        chunk({ content: "Thought it through." }),
        chunk({}, "stop"),
        usage,
      ],
    };
  }
  calls += 1;
  const call = {
    index: 0,
    id: "call_" + calls,
    type: "function",
    function: { name: "search_pages", arguments: JSON.stringify({ query: "thoughts" }) },
    extra_content: { google: { thought_signature: "signed-" + calls } },
  };
  return {
    kind: "stream",
    chunks: [
      chunk({ role: "assistant", reasoning_content: "Thought about searching." }),
      chunk({ tool_calls: [call] }),
      chunk({}, "tool_calls"),
      usage,
    ],
  };
}

const searchResult = z.object({ pages: z.array(z.object({ id: z.string() })) });
const openedPage = z.object({ id: z.string(), title: z.string(), text: z.string() });
const toolResult = z.string().transform((text) => {
  try {
    return z.union([searchResult, openedPage]).safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
});

function research(messages: ChatRequest["messages"], answerWith: (text: string) => Reply): Reply {
  const last = messages.at(-1);
  if (last?.role !== "tool") {
    const question = String(last?.content);
    const [pageId] = /[\da-f]{8}-[\da-f-]{27}/u.exec(question) ?? [];
    if (pageId) {
      return callTool("read_page", { pageId });
    }
    const words = question.match(/\w+/gu) ?? [];
    const [query = ""] = words.toSorted((one, other) => other.length - one.length);
    return callTool("search_pages", { query });
  }
  const result = toolResult.parse(last.content);
  if (result && "text" in result) {
    return answerWith(`${result.text} See [${result.title}](page:${result.id}).`);
  }
  const [match] = result?.pages ?? [];
  return match ? callTool("read_page", { pageId: match.id }) : answerWith("The pages do not say.");
}

const slowly = (text: string): Reply => ({
  ...say(...Array.from({ length: 40 }, (_, index) => `Thought ${index + 1}. `), text),
  wait: { next: 100 },
});

/** Goes on with a text, or takes every "very" out of a passage. */
function writeFor(messages: ChatRequest["messages"]) {
  const [, passage] =
    /^SELECTED_TEXT:\n"""\n(.*?)\n"""/su.exec(String(messages.at(-1)?.content)) ?? [];
  return say(passage?.replaceAll("very ", "") ?? " because the supplier was late.\n");
}

const isSummarizing = ({ messages }: ChatRequest) =>
  String(messages[0]?.content).startsWith("You are a context summarization assistant");

/** Takes this many notes, and refuses requests above this many tokens, as a small model does. */
function takeNotes(request: ChatRequest, notes: number, limit: number): Reply {
  const sent = JSON.stringify(request.messages);
  const tokens = Math.ceil(sent.length / 4);
  if (tokens > limit) {
    return failure(400, `This model's maximum context length is ${limit} tokens.`);
  }
  const taken = Math.max(0, ...[...sent.matchAll(/note (\d+)/gu)].map(([, note]) => Number(note)));
  const reply = isSummarizing(request)
    ? say(`Took everything up to note ${taken}.`)
    : taken < notes
      ? callTool("search_pages", { query: `note ${taken + 1}` })
      : say(`Done after ${notes} notes.`);
  return using(reply, { prompt_tokens: tokens, completion_tokens: 10, cost: 0.001 });
}

const failures = new Map<string, number>();
/** Fails the first two times it gets a question. */
function recover(cause: string, question: string): Reply {
  const count = (failures.get(question) ?? 0) + 1;
  failures.set(question, count);
  if (count > 2) {
    return say("Recovered.");
  }
  switch (cause) {
    case "silence":
      return { kind: "stream", chunks: [chunk({ content: "Let me" })], end: "stuck" };
    case "cut":
      return { kind: "stream", chunks: [chunk({ content: "Let me" })], end: "cut" };
    case "error":
      return { kind: "stream", chunks: [chunk({ content: "Let me" }), failure(502, "Lost").body] };
    default:
      return failure(Number(cause), "Try later");
  }
}

/**
 * Loads a skill when it is asked to, as in “load weekly-report 2 times” or “load weekly-report file
 * notes.md”, and answers with what the skill tells it to say. Finds one with “find reports”.
 */
function workWithSkills(messages: ChatRequest["messages"]): Reply {
  const asked = messages.findLastIndex(({ role }) => role === "user");
  const question = String(messages[asked]?.content);
  const last = String(messages.at(-1)?.content);
  const wait = question.startsWith("slowly") ? { first: 1500 } : {};
  const [, name, file, times = "1"] =
    /\bload ([\w-]+)(?: file (\S+))?(?: (\d+) times)?/u.exec(question) ?? [];
  if (
    name &&
    messages.slice(asked + 1).filter(({ role }) => role === "tool").length < Number(times)
  ) {
    return { ...callTool("load_skill", { name, ...(file && { file }) }), wait };
  }
  const [, query] = /\bfind (\w+)/u.exec(question) ?? [];
  if (query && asked === messages.length - 1) {
    return { ...callTool("find_skills", { query }), wait };
  }
  return say(/Say “(.+?)”/u.exec(last)?.[1] ?? last);
}

/**
 * Makes the calls after “Do:” one by one and answers with what the last one returned. When it looks
 * back, it makes those after “Later:” anywhere in the thread, or finds nothing worth keeping.
 */
function learn(messages: ChatRequest["messages"]): Reply {
  const asked = messages.findLastIndex(({ role }) => role === "user");
  const question = String(messages[asked]?.content);
  const isLookingBack = question.includes("Look back at the thread above.");
  const script = isLookingBack
    ? /^Later: (.+)$/mu.exec(messages.map(({ content }) => String(content)).join("\n"))
    : /Do: (.+)/u.exec(question);
  const call = z.object({ name: z.string(), input: z.record(z.string(), z.unknown()) });
  // One call for each step, or a list of those that one step makes together.
  const steps = z
    .array(z.union([call.transform((it) => [it]), z.array(call)]))
    .parse(JSON.parse(script?.[1] ?? "[]"));
  const step = steps[messages.slice(asked + 1).filter(({ role }) => role === "assistant").length];
  return step
    ? callTools(step)
    : say(
        isLookingBack ? "NOTHING" : steps.length > 0 ? String(messages.at(-1)?.content) : "Done.",
      );
}

const shownTask = z.object({
  recording: z.array(z.object({ page: z.string().optional(), did: z.string() })),
  answer: z.string().optional(),
});

/**
 * Makes a skill from a recording, step by step as it was shown. It asks something and gets a call
 * wrong when the words typed in the recording say so.
 */
function draftSkill({ messages }: ChatRequest): Reply {
  const { recording, answer } = shownTask.parse(JSON.parse(String(messages[1]?.content)));
  const did = recording.map((action) => action.did);
  const typed = did.flatMap((it) => {
    const [, example, name] = /^Type “(.*)” into the field “(.*)”$/su.exec(it) ?? [];
    return example && name ? [{ name, example }] : [];
  });
  if (did.some((it) => it.includes("Say something wrong"))) {
    return callTool("save_draft", { name: "Send order" });
  }
  return callTool("save_draft", {
    name: "Send Order für Büro",
    description: "Sends an order in the shop. Use it when someone needs supplies.",
    inputs: typed,
    steps: did.map((it) => {
      const input = typed.find(({ example }) => it.includes(`“${example}”`));
      return {
        do: input ? it.replace(`“${input.example}”`, "the " + input.name) : it,
        person: it.includes("something hidden"),
      };
    }),
    worked: "The page says Order sent.",
    openPoints: answer ? ["The person said: " + answer] : [],
    question: did.some((it) => it.includes("Ask me")) ? "Which address do you use?" : null,
  });
}

function work(request: ChatRequest, authorization: string): Reply | null {
  const { model, messages, tools } = request;
  const last = messages.at(-1);
  if (last?.role === "assistant") {
    return failure(400, "The last message must not be from the assistant");
  }
  const [, steps, wait = "0", isUnpriced] =
    /^steps-(\d+)(?:-every-(\d+))?(-unpriced)?$/u.exec(model) ?? [];
  if (steps) {
    const done = messages.filter(({ role }) => role === "assistant").length;
    const reply =
      done >= Number(steps)
        ? say(`Done after ${steps} steps.`)
        : tools.length > 0
          ? callTool("search_pages", { query: `step ${done + 1}` })
          : say(`Stopped after ${done} steps.`);
    return { ...(isUnpriced ? using(reply, UNPRICED) : reply), wait: { first: Number(wait) } };
  }
  const [, notes, limit] = /^notes-(\d+)-within-(\d+)$/u.exec(model) ?? [];
  if (notes) {
    return takeNotes(request, Number(notes), Number(limit));
  }
  const [, cause] = /^recovers-from-(\w+)$/u.exec(model) ?? [];
  const isDrafting = tools.some((it) => it.function.name === "save_draft");
  if (cause) {
    const reply = recover(cause, String(messages[1]?.content));
    return reply.kind === "stream" && !reply.end && isDrafting ? draftSkill(request) : reply;
  }
  if (isDrafting && model === "follows") {
    return draftSkill(request);
  }
  const [, status, seconds] = /^refuses-(\d+)(?:-for-(\d+))?$/u.exec(model) ?? [];
  if (status) {
    return {
      ...failure(Number(status), "Not now"),
      ...(seconds && { headers: { "retry-after": seconds } }),
    };
  }
  switch (model) {
    case "teammate":
      return isSummarizing(request) ? say("Kept the earlier work.") : teammate(request);
    case "issue-worker":
      return workOnIssue(request);
    case "scribe":
      return scribe(request);
    case "follows":
    case "follows-thinking":
      return follow(request, model === "follows-thinking");
    case "byok":
      return using(say("Paid twice."), {
        prompt_tokens: 20,
        completion_tokens: 5,
        cost: 0.0001,
        is_byok: true,
        cost_details: { upstream_inference_cost: 0.002 },
      });
    case "misreads":
      return last?.role === "tool"
        ? say("There is none.")
        : callTool("read_step", { step: 3_000_000_000 });
    case "repeats":
      return callTool("search_pages", { query: "again" });
    case "repeats-until-told":
      return last?.role === "user" && String(last.content).startsWith("Note from Runhall")
        ? say("I was told.")
        : callTool("search_pages", { query: "again" });
    case "rereads": {
      const results = messages.filter(({ role }) => role === "tool");
      return (
        [
          callTool("search_pages", { query: "launch" }),
          callTool("read_step", { step: 2 }),
          callTool("read_step", { step: 99 }),
        ][results.length] ?? say(results.map(({ content }) => String(content)).join(" | "))
      );
    }
    case "outgrows":
    case "outgrows-without-summary": {
      const done = messages.filter(({ role }) => role === "tool").length;
      const isLater = JSON.stringify(messages).includes("Summary of it");
      return isSummarizing(request)
        ? model === "outgrows"
          ? say("Summary of it.")
          : callTool("search_pages", { query: "more" })
        : isLater || done >= 8
          ? failure(400, "prompt is too long")
          : callTool("search_pages", { query: `step ${done + 1}` });
    }
    case "thinks":
      return think(messages);
    case "writes-at-length":
      // Close to the most one reply may have, with three bytes for most characters.
      return say("The foreword. ", "語言 ".repeat(160_000), "The afterword.");
    case "writer":
      return writeFor(messages);
    case "skilled":
      return workWithSkills(messages);
    case "learner":
      return learn(messages);
    case "obeys":
      // Its answer shows which instructions it was given.
      return say(/Say “(.+?)”/u.exec(String(messages[0]?.content))?.[1] ?? "Nothing to say.");
    case "researcher":
      return research(messages, say);
    case "slow-researcher":
      return research(messages, slowly);
    case "silent":
      return { kind: "stream", chunks: [], end: "stuck" };
    case "stalls":
      return { kind: "stream", chunks: [chunk({ content: "Let me see" })], end: "stuck" };
    case "ends-with-length":
    case "ends-with-error":
      return {
        kind: "stream",
        chunks: [chunk({ content: "The launch date is" }), chunk({}, model.slice(10)), usage],
      };
    case "says-nothing":
      return say();
    case "never-ends":
      return {
        kind: "stream",
        chunks: Array.from({ length: 200 }, () => chunk({ content: "again ".repeat(2000) })),
        wait: { next: 1 },
        end: "stuck",
      };
    case "sends-nul":
      return messages.at(-1)?.role === "tool"
        ? say("Do\0ne.")
        : callTool("search_pages", { "que\0ry": "x" });
    case "quotes-and-fails":
      return failure(400, authorization + JSON.stringify(messages));
    default:
      return null;
  }
}

function answer(input: unknown, authorization = ""): Reply {
  const request = chatRequest.parse(input);
  const { messages, tools } = request;
  const last = messages.at(-1);
  if (
    messages.length === 1 &&
    Array.isArray(last?.content) &&
    JSON.stringify(last.content).includes("data:image/png;base64,")
  ) {
    return request.model === "follows"
      ? say("The code is river27.")
      : failure(400, "Pictures are unsupported");
  }
  const [tool] = tools;
  const withTool = (reply: (result: string) => string) =>
    last?.role === "tool" || !tool
      ? say(reply(String(last?.content)))
      : callTool(tool.function.name);
  const worked = work(request, authorization);
  if (worked) {
    // Every one of them passes the test that comes before a connection is saved.
    if (tool?.function.name !== "code_word") {
      return worked;
    }
    const passed = withTool((result) => "The answer is " + result);
    return request.model.endsWith("-unpriced") ? using(passed, UNPRICED) : passed;
  }
  switch (request.model) {
    case "works":
      return withTool((result) => "The answer is " + result);
    case "needs-key":
      return authorization === "Bearer " + MODEL_KEY
        ? withTool((result) => "The answer is " + result)
        : failure(401, "Incorrect API key provided: " + authorization);
    case "ignores-tools":
      return say("I cannot use tools.");
    case "forgets-result":
      return withTool(() => "Done.");
    case "fails":
      return failure(500, "Failed for " + authorization);
    case "breaks-off":
      return {
        kind: "stream",
        chunks: [chunk({ content: "The" }), failure(500, "Failed for " + authorization).body],
      };
    case "hangs-up":
      return { kind: "stream", chunks: [], end: "cut" };
    default:
      return failure(404, "The model does not exist");
  }
}

/** The model thinks on, because one that says nothing for too long is asked again. */
async function thinkUntil(released: Promise<void>, response: ServerResponse) {
  if (response.closed) {
    return;
  }
  const thought = "data: " + JSON.stringify(chunk({ reasoning_content: " " })) + "\n\n";
  const thinking = setInterval(() => response.write(thought), 200);
  await Promise.race([released, once(response, "close")]);
  clearInterval(thinking);
}

async function send(
  reply: Reply,
  response: ServerResponse,
  restHeldAfter: (part: string) => Promise<void> | undefined = () => undefined,
) {
  if (reply.kind === "json") {
    response.writeHead(reply.status, { "content-type": "application/json", ...reply.headers });
    response.end(JSON.stringify(reply.body));
    return;
  }
  const { chunks, wait, end } = reply;
  if (chunks.length === 0 && end === "stuck") {
    return;
  }
  await sleep(wait?.first ?? 0);
  response.writeHead(200, { "content-type": "text/event-stream" });
  for (const event of chunks) {
    const part = JSON.stringify(event);
    response.write("data: " + part + "\n\n");
    const released = restHeldAfter(part);
    if (released) {
      await thinkUntil(released, response);
    }
    if (wait?.next) {
      await sleep(wait.next);
    }
  }
  if (end === "cut") {
    response.write("data: {", () => response.destroy());
  } else if (!end) {
    response.end("data: [DONE]\n\n");
  }
}

const heldAnswer = z.object({
  /** In the messages of the request. */
  words: z.string(),
  /** What the request ends with, where `task` is the message that begins one. */
  to: z.enum(["user", "tool", "task"]).optional(),
  /** Lets the reply begin and holds what comes after the part with this text. */
  until: z.string().optional(),
});
export type HeldAnswer = z.input<typeof heldAnswer>;

const isAbout =
  ({ words, to }: HeldAnswer) =>
  ({ messages }: ChatRequest) =>
    JSON.stringify(messages).includes(words) &&
    (!to || messages.at(-1)?.role === (to === "tool" ? "tool" : "user")) &&
    (to !== "task" || String(messages[1]?.content).startsWith("Task "));

interface ReceivedRequest {
  path: string;
  authorization: string | undefined;
  body: unknown;
  isCancelled: boolean;
  status: number | undefined;
  at: number;
}

export async function startModelServer(port = 0) {
  const requests: Array<ReceivedRequest> = [];
  const holds: Array<{
    matches: (request: ChatRequest) => boolean;
    until?: string | undefined;
    untilReleased: () => Promise<void>;
  }> = [];
  /** Each hold is for one request, or for one part of a reply. */
  const holdOn = (request: ChatRequest, part?: string) => {
    const next = holds.findIndex(
      ({ until, matches }) =>
        (part === undefined ? until === undefined : until !== undefined && part.includes(until)) &&
        matches(request),
    );
    return next === -1 ? undefined : holds.splice(next, 1)[0]?.untilReleased();
  };
  const holdAnswer = (answer: HeldAnswer) => {
    let release: (() => void) | undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const entered = new Promise<void>((resolve) => {
      holds.push({
        matches: isAbout(answer),
        until: answer.until,
        untilReleased: () => {
          resolve();
          return released;
        },
      });
    });
    return { entered, release: () => release?.() };
  };
  /** The holds of the browser tests, which run in another process. */
  const remote = new Map<string, () => void>();
  const mail = mailServer();

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const { method, url: path = "" } = request;
    if (/^\/(?:mail|redirect|blocked|\.well-known|register|authorize|token)/u.test(path)) {
      return mail.handle(request, response);
    }
    const { authorization } = request.headers;
    const body = method === "POST" ? await json(request) : null;
    const received: ReceivedRequest = {
      path,
      authorization,
      body,
      isCancelled: false,
      status: undefined,
      at: Date.now(),
    };
    requests.push(received);
    response.once("close", () => {
      received.status = response.headersSent ? response.statusCode : undefined;
      received.isCancelled = !response.writableEnded;
    });
    const [, held] = /^\/holds\/([\da-f-]+)$/u.exec(path) ?? [];
    if (held) {
      if (method === "POST") {
        remote.set(held, holdAnswer(heldAnswer.parse(body)).release);
      } else {
        remote.get(held)?.();
      }
      await send({ kind: "json", status: 200, body: {} }, response);
    } else if (path.endsWith("/chat/completions")) {
      const request = chatRequest.parse(body);
      const released = holdOn(request);
      await released;
      const reply = answer(body, authorization);
      // An answer that a test held comes at once, whatever the script says.
      const next = released && reply.kind === "stream" ? { ...reply, wait: {} } : reply;
      await send(next, response, (part) => holdOn(request, part));
    } else {
      const list = { kind: "json", status: 200, body: { object: "list", data: models } } as const;
      await send(path === "/v1/models" ? list : failure(404, "Not found"), response);
    }
  }

  const server = createServer((request, response) => {
    void handle(request, response);
  });
  await new Promise<void>((resolve) => {
    server.listen(port, "127.0.0.1", resolve);
  });
  const { port: taken } = z.object({ port: z.int() }).parse(server.address());
  const origin = "http://127.0.0.1:" + taken;
  return {
    origin,
    mail: mail.state,
    address: origin + "/v1",
    unlisted: origin + "/unlisted",
    requests,
    holdAnswer,
    holdNext: (matches: (request: ChatRequest) => boolean, untilReleased: () => Promise<void>) => {
      holds.push({ matches, untilReleased });
    },
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

if (process.argv[1] === import.meta.filename) {
  const { address } = await startModelServer(Number(process.argv[2]));
  console.info("Scripted models at " + address);
}
