import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { z } from "zod";

const request = z.object({
  model: z.string(),
  system: z.json(),
  messages: z.array(z.object({ role: z.string(), content: z.json() })),
  tools: z.array(z.object({ name: z.string() }).loose()).default([]),
});
export type Asked = z.infer<typeof request>;

type Call = [tool: string, input: object];
/** What an answer uses. No field holds what is in another one. */
export interface Tokens {
  input: number;
  cacheRead?: number;
  cacheWrite?: number;
  cacheWriteHour?: number;
  output: number;
}
export interface Answer {
  /** In pieces, as the model writes it. */
  text?: string | Array<string>;
  calls?: Array<Call>;
  tokens?: Tokens;
  /** Its connection breaks after its text and calls. */
  isLost?: boolean;
  /** The answer reached the limit of its length. */
  isCut?: boolean;
  /** Fails instead, or says something about the plan. */
  status?: number;
  error?: { type: string; message: string };
  headers?: Record<string, string>;
  /** Waits for this before it ends. */
  until?: Promise<unknown>;
}

/**
 * Stands in for Anthropic's API, so that tests can run the real Claude Code. `next` gives the answer
 * to each request of the model.
 */
export async function startAnthropic(next: (asked: Asked) => Answer | Promise<Answer>) {
  const asked: Array<Asked> = [];
  let calls = 0;
  const server = createServer((req, res) => {
    void (async () => {
      const body = await text(req);
      if (req.method !== "POST" || !/^\/v1\/messages(?:\?|$)/u.test(req.url ?? "")) {
        res.writeHead(404).end();
        return;
      }
      const question = request.parse(JSON.parse(body));
      asked.push(question);
      const {
        text: words = [],
        calls: wanted = [],
        tokens = { input: 10, output: 5 },
        isCut = false,
        status = 200,
        error,
        headers = {},
        until,
        isLost = false,
      } = await next(question);
      if (error) {
        await until;
        res.writeHead(status, { "content-type": "application/json", ...headers });
        res.end(JSON.stringify({ type: "error", error }));
        return;
      }
      res.writeHead(200, { "content-type": "text/event-stream", ...headers });
      const send = (type: string, rest: object = {}) =>
        res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...rest })}\n\n`);
      send("message_start", {
        message: {
          id: "msg_" + String(asked.length),
          type: "message",
          role: "assistant",
          model: question.model,
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: {
            input_tokens: tokens.input,
            cache_read_input_tokens: tokens.cacheRead ?? 0,
            cache_creation_input_tokens: (tokens.cacheWrite ?? 0) + (tokens.cacheWriteHour ?? 0),
            cache_creation: {
              ephemeral_5m_input_tokens: tokens.cacheWrite ?? 0,
              ephemeral_1h_input_tokens: tokens.cacheWriteHour ?? 0,
            },
            output_tokens: 1,
          },
        },
      });
      const pieces = [words].flat();
      let index = 0;
      const block = (content: object, deltas: Array<object>) => {
        send("content_block_start", { index, content_block: content });
        for (const delta of deltas) {
          send("content_block_delta", { index, delta });
        }
        send("content_block_stop", { index });
        index += 1;
      };
      if (pieces.length > 0) {
        block(
          { type: "text", text: "" },
          pieces.map((piece) => ({ type: "text_delta", text: piece })),
        );
      }
      for (const [name, input] of wanted) {
        calls += 1;
        block({ type: "tool_use", id: "toolu_" + String(calls), name, input: {} }, [
          { type: "input_json_delta", partial_json: JSON.stringify(input) },
        ]);
      }
      await until;
      if (isLost) {
        res.destroy();
        return;
      }
      const reason = wanted.length > 0 ? "tool_use" : "end_turn";
      send("message_delta", {
        delta: { stop_reason: isCut ? "max_tokens" : reason, stop_sequence: null },
        usage: { output_tokens: tokens.output },
      });
      send("message_stop");
      res.end();
    })().catch(() => {
      res.destroy();
    });
  });
  await new Promise<void>((done) => {
    server.listen(0, "127.0.0.1", done);
  });
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- It listens on a port.
  const { port } = server.address() as AddressInfo;
  return {
    url: "http://127.0.0.1:" + String(port),
    asked,
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
