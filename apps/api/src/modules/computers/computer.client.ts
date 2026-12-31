import {
  ANSWER_HEADER,
  COMMAND_MEMORY_MS,
  page,
  status,
  problem as refusal,
} from "@company/computer";
import type { Address } from "./computers.schemas.ts";
import { computerKey } from "./docker.rules.ts";

/** Every computer has a key of its own, made from this. */
interface Secret {
  encryptionSecret: string;
}

/** One attempt. Throws when no answer came back, and then it may still have arrived. */
export const sendTo = (
  { encryptionSecret }: Secret,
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
export async function statusOf(secret: Secret, address: Address) {
  try {
    const signal = AbortSignal.timeout(2000);
    const answer = await sendTo(secret, address, "GET", "/status", { signal });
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

/** The words of a computer that refused something. */
export async function refusalIn(answer: Response): Promise<string> {
  const { data } = refusal.safeParse(await answer.json().catch(() => null));
  return data?.message ?? `The computer failed with error ${answer.status}.`;
}

/** The page that a computer shows now. Throws when the answer is none. */
export const pageIn = async (answer: Response) => page.parse(await answer.json());
