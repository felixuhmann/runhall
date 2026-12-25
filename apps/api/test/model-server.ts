import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { json } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";

export const MODEL_KEY = "sk-scripted-0123456789abcdef";

const models = [
  { id: "works", context_length: 32_000 },
  { id: "needs-key", max_model_len: 16_000 },
  { id: "ignores-tools" },
  { id: "forgets-result" },
  { id: "fails" },
  { id: "breaks-off" },
  { id: "hangs-up" },
  { id: "researcher" },
  { id: "slow-researcher" },
  { id: "silent" },
  { id: "stalls" },
  { id: "quotes-and-fails" },
  { id: "ends-with-length" },
  { id: "ends-with-error" },
  { id: "never-ends" },
  { id: "says-nothing" },
  { id: "sends-nul" },
];

const chatRequest = z.object({
  model: z.string(),
  messages: z.array(z.object({ role: z.string(), content: z.unknown() })),
  tools: z.array(z.object({ function: z.object({ name: z.string() }) })).default([]),
});
type ChatRequest = z.output<typeof chatRequest>;

type Reply =
  | { kind: "json"; status: number; body: unknown }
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
const usage = {
  ...chunk({}),
  choices: [],
  usage: { prompt_tokens: 20, completion_tokens: 5, total_tokens: 25, cost: 0.000125 },
};

const say = (...texts: Array<string>) => ({
  kind: "stream" as const,
  chunks: [
    ...texts.map((text) => chunk({ role: "assistant", content: text })),
    chunk({}, "stop"),
    usage,
  ],
});

let calls = 0;
const callTool = (name: string, input: object = {}) => {
  calls += 1;
  const call = { name, arguments: JSON.stringify(input) };
  return {
    kind: "stream" as const,
    chunks: [
      chunk({
        role: "assistant",
        tool_calls: [{ index: 0, id: "call_" + calls, type: "function", function: call }],
      }),
      chunk({}, "tool_calls"),
      usage,
    ],
  };
};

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
  wait: { next: 200 },
});

function work({ model, messages }: ChatRequest, authorization: string): Reply | null {
  const [, steps, wait = "0"] = /^steps-(\d+)(?:-every-(\d+))?$/u.exec(model) ?? [];
  if (steps) {
    const done = messages.filter(({ role }) => role === "assistant").length;
    return {
      ...(done < Number(steps)
        ? callTool("search_pages", { query: `step ${done + 1}` })
        : say(`Done after ${steps} steps.`)),
      wait: { first: Number(wait) },
    };
  }
  switch (model) {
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
  const [tool] = tools;
  const withTool = (reply: (result: string) => string) =>
    last?.role === "tool" || !tool
      ? say(reply(String(last?.content)))
      : callTool(tool.function.name);
  const worked = work(request, authorization);
  if (worked) {
    // Every one of them passes the test that comes before a connection is saved.
    return tool?.function.name === "code_word"
      ? withTool((result) => "The answer is " + result)
      : worked;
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

async function send(reply: Reply, response: ServerResponse) {
  if (reply.kind === "json") {
    response.writeHead(reply.status, { "content-type": "application/json" });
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
    response.write("data: " + JSON.stringify(event) + "\n\n");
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

interface ReceivedRequest {
  path: string;
  authorization: string | undefined;
  body: unknown;
  isCancelled: boolean;
}

export async function startModelServer(port = 0) {
  const requests: Array<ReceivedRequest> = [];

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const { method, url: path = "" } = request;
    const { authorization } = request.headers;
    const body = method === "POST" ? await json(request) : null;
    const received = { path, authorization, body, isCancelled: false };
    requests.push(received);
    response.once("close", () => {
      received.isCancelled = !response.writableEnded;
    });
    if (path.endsWith("/chat/completions")) {
      await send(answer(body, authorization), response);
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
    address: origin + "/v1",
    unlisted: origin + "/unlisted",
    requests,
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
