import { failed, refused as refusedBy } from "../harness.ts";
import type { HarnessFailure } from "../harness.ts";
import type { EndedTurn } from "./events.ts";

export const refused = (reason: Parameters<typeof refusedBy>[1]) =>
  refusedBy("Codex", reason, null);

type Problem = NonNullable<EndedTurn["error"]>;

/** How Codex says that the connection broke. Any other words in their place are from OpenAI. */
const BROKEN =
  /^(?:stream disconnected before completion: )?(?:stream closed before response\.completed|idle timeout waiting for SSE|(?:transport|network) error|error sending request|error decoding response body)/iu;

/** Whether the next try can work. */
const isLost = (kind: string, status: number, message: string) =>
  status >= 500 ||
  ["serverOverloaded", "internalServerError"].includes(kind) ||
  kind.endsWith("ConnectionFailed") ||
  BROKEN.test(message) ||
  /provider auth command/iu.test(message);

/** Why Codex gave up. It says no more than the status of the answer that it got. */
export function failureOf({ message, codexErrorInfo: info }: Problem): HarnessFailure {
  const [kind = "", more] =
    typeof info === "string" ? [info] : (Object.entries(info ?? {})[0] ?? []);
  const status = more?.httpStatusCode ?? 0;
  if (kind === "contextWindowExceeded" || /context.length|context window/iu.test(message)) {
    return failed("too_long", "The thread is too long for Codex");
  }
  if (status === 429 || kind === "usageLimitExceeded" || kind === "rateLimitExceeded") {
    return refused("limit");
  }
  if (status === 401 || kind === "unauthorized") {
    return refused("signed_out");
  }
  if (status === 403) {
    return refused("third_party");
  }
  const reason = isLost(kind, status, message) ? "retry" : "failed";
  return failed(reason, "Codex gave up: " + (kind || "unknown"));
}
