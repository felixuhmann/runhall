import type { ComputerProblem } from "@company/shared";
import { isNobody, isRefused, sendTo } from "./computer.client.ts";
import type { Place } from "./computers.repository.ts";
import type { Host } from "./host.service.ts";
import { findLast, wake } from "./wake.service.ts";
import type { Awake } from "./wake.service.ts";

const TRIES = 5;

interface Request {
  method: "GET" | "PUT" | "DELETE" | "POST";
  path: string;
  json?: unknown;
  bytes?: Uint8Array<ArrayBuffer>;
}

/** Where the computer was the last time, and then awake again each time nobody answered there. */
export async function* tries(host: Host, place: Place, signal: AbortSignal) {
  const last = await findLast(host, place);
  if (last) {
    yield last;
  }
  for (let attempt = last ? 1 : 0; attempt < TRIES; attempt += 1) {
    yield await wake(host, place, signal);
  }
}

/** One try. `unclear` says that it may have arrived although no answer came back. */
export async function tryAt(
  host: Host,
  computer: Awake,
  { method, path, ...body }: Request,
  signal: AbortSignal,
): Promise<Response | "nobody" | "unclear"> {
  try {
    const answer = await sendTo(host, computer, method, path, { ...body, signal });
    if (!isNobody(answer)) {
      return answer;
    }
    await answer.body?.cancel();
    return "nobody";
  } catch (error) {
    signal.throwIfAborted();
    return isRefused(error) ? "nobody" : "unclear";
  }
}

/**
 * Sends something that may be repeated, as the contract of the computer says for each request. An
 * action on a page or the screen never goes through here.
 */
export async function reach(
  host: Host,
  place: Place,
  request: Request,
  signal: AbortSignal,
): Promise<{ answer: Response; computer: Awake } | { off: ComputerProblem }> {
  for await (const computer of tries(host, place, signal)) {
    if ("problem" in computer) {
      return { off: computer.problem };
    }
    const answer = await tryAt(host, computer, request, signal);
    if (typeof answer !== "string") {
      return { answer, computer };
    }
  }
  return { off: "failed" };
}
