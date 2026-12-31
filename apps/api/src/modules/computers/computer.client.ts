import { ANSWER_HEADER, COMMAND_MEMORY_MS, status } from "@company/computer";
import { computerKey } from "./receipts.text.ts";
import type { Ending } from "../../platform/queue.ts";
import type { Runtime } from "../../app/runtime.ts";

/** Where the control server of a computer listens while it is awake. */
export interface Address {
  id: string;
  port: number;
}

/** One attempt. Throws when no answer came back, and then it may still have arrived. */
export const sendTo = (
  { encryptionSecret }: Pick<Runtime, "encryptionSecret">,
  { id, port }: Address,
  method: string,
  path: string,
  {
    json,
    bytes,
    signal = null,
  }: { json?: unknown; bytes?: Uint8Array<ArrayBuffer>; signal?: AbortSignal | null } = {},
): Promise<Response> =>
  fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: { authorization: "Bearer " + computerKey(encryptionSecret, id) },
    body: bytes ?? (json === undefined ? null : JSON.stringify(json)),
    signal,
  });

/** Asleep, or another program has the port. Neither did anything. */
export const isNobody = ({ headers, status: code }: Response) =>
  !headers.has(ANSWER_HEADER) || code === 503;

const about = status.pick({ idleSeconds: true, homeBytes: true });

/** Null while it is not awake. This is no use of the computer, so it can still fall asleep. */
export async function statusOf(runtime: Pick<Runtime, "encryptionSecret">, address: Address) {
  try {
    const signal = AbortSignal.timeout(2000);
    const answer = await sendTo(runtime, address, "GET", "/status", { signal });
    return isNobody(answer) ? null : about.parse(await answer.json());
  } catch {
    return null;
  }
}

/** A refused connection never reached anyone. Every other failure may have come after the work. */
export const isRefused = (error: unknown) =>
  error instanceof Error &&
  typeof error.cause === "object" &&
  error.cause !== null &&
  "code" in error.cause &&
  error.cause.code === "ECONNREFUSED";

/** The run that started a command, and the name that the model knows it by. */
export interface CommandKey {
  runId: string;
  id: string;
}
export const pathOf = ({ runId, id }: CommandKey) => `/runs/${runId}/commands/${id}`;

/** A computer remembers no command that was sent before this, and ended it long ago. */
export const oldestCommand = () => new Date(Date.now() - COMMAND_MEMORY_MS);

/** Milliseconds for a computer to end the commands of a run. */
const STOP_MS = 10_000;

/**
 * Ends every command of these runs, for good: one that arrives later does not start. A computer that
 * fell asleep in the meantime runs nothing.
 */
export async function endCommands(
  runtime: Runtime,
  { computerId, port, runIds }: Ending,
  signal: AbortSignal,
): Promise<void> {
  for (const runId of runIds) {
    try {
      const answer = await sendTo(runtime, { id: computerId, port }, "DELETE", "/runs/" + runId, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(STOP_MS)]),
      });
      await answer.body?.cancel();
      if (!answer.ok && !isNobody(answer)) {
        throw new Error("A computer did not end its commands");
      }
    } catch (error) {
      if (!isRefused(error)) {
        throw error;
      }
    }
  }
}
