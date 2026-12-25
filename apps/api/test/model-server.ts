// A model endpoint in the OpenAI chat format with fixed replies, so that tests cost nothing and need
// no provider. Tests start it in their own process. `node apps/api/test/model-server.ts <port>` runs
// it for a browser.
import { createServer } from "node:http";
import type { IncomingMessage } from "node:http";
import { json } from "node:stream/consumers";
import { z } from "zod";

/** The only key that `needs-key` accepts. */
export const MODEL_KEY = "sk-scripted-0123456789abcdef";

/**
 * - `works` calls the first tool it is offered and answers with what the tool returned.
 * - `needs-key` does the same, and only for someone with the key.
 * - `ignores-tools` answers at once.
 * - `forgets-result` calls a tool and leaves its result out of the answer.
 * - `fails` answers with an error that repeats the key it was sent.
 * - `breaks-off` does so in the middle of an answer.
 */
const models = [
  { id: "works", context_length: 32_000 },
  { id: "needs-key", max_model_len: 16_000 },
  { id: "ignores-tools" },
  { id: "forgets-result" },
  { id: "fails" },
  { id: "breaks-off" },
];

const chatRequest = z.object({
  model: z.string(),
  messages: z.array(z.object({ role: z.string(), content: z.unknown() })),
  tools: z.array(z.object({ function: z.object({ name: z.string() }) })).default([]),
});

interface Reply {
  status?: number;
  /** Sent as JSON, or as a stream of events when it is a list. */
  body: unknown;
}

const failure = (status: number, message: string): Reply => ({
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
  usage: { prompt_tokens: 20, completion_tokens: 5, total_tokens: 25 },
};

const say = (text: string): Reply => ({
  body: [chunk({ role: "assistant", content: text }), chunk({}, "stop"), usage],
});
const callTool = (name: string): Reply => ({
  body: [
    chunk({
      role: "assistant",
      tool_calls: [
        { index: 0, id: "call_scripted", type: "function", function: { name, arguments: "{}" } },
      ],
    }),
    chunk({}, "tool_calls"),
    usage,
  ],
});

function answer(input: unknown, authorization = ""): Reply {
  const { model, messages, tools } = chatRequest.parse(input);
  const last = messages.at(-1);
  const [tool] = tools;
  const withTool = (reply: (result: string) => string) =>
    last?.role === "tool" || !tool
      ? say(reply(String(last?.content)))
      : callTool(tool.function.name);
  switch (model) {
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
        body: [chunk({ content: "The" }), failure(500, "Failed for " + authorization).body],
      };
    default:
      return failure(404, "The model does not exist");
  }
}

/** Starts the endpoint on this machine. Without a port it takes a free one. */
export async function startModelServer(port = 0) {
  const requests: Array<{ path: string; authorization: string | undefined; body: unknown }> = [];

  async function reply(request: IncomingMessage): Promise<Reply> {
    const { method, url: path = "" } = request;
    const { authorization } = request.headers;
    const body = method === "POST" ? await json(request) : null;
    requests.push({ path, authorization, body });
    if (path.endsWith("/chat/completions")) {
      return answer(body, authorization);
    }
    return path === "/v1/models"
      ? { body: { object: "list", data: models } }
      : failure(404, "Not found");
  }

  const server = createServer((request, response) => {
    void reply(request).then(({ status = 200, body }) => {
      if (Array.isArray(body)) {
        response.writeHead(status, { "content-type": "text/event-stream" });
        const events = [...body.map((event) => JSON.stringify(event)), "[DONE]"];
        response.end(events.map((event) => "data: " + event + "\n\n").join(""));
      } else {
        response.writeHead(status, { "content-type": "application/json" });
        response.end(JSON.stringify(body));
      }
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(port, "127.0.0.1", resolve);
  });
  const { port: taken } = z.object({ port: z.int() }).parse(server.address());
  const origin = "http://127.0.0.1:" + taken;
  return {
    origin,
    address: origin + "/v1",
    /** The same models, without the list that names them. */
    unlisted: origin + "/unlisted",
    /** Everything it was asked, oldest first. */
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
