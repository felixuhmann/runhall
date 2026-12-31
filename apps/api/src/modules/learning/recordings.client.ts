import { recording } from "@company/computer";
import type { Recording } from "@company/computer";
import { Problem } from "../../platform/problem.ts";
import { isNobody, sendTo } from "../computers/computer.client.ts";
import type { Address } from "../computers/computers.schemas.ts";

type Secret = Parameters<typeof sendTo>[0];

/** What a person does in one thread. The computer gives it to nobody else. */
interface Taking {
  recordingId: string;
  personId: string;
  conversationId: string;
}

const pathOf = ({ recordingId, personId, conversationId }: Taking, step = "") =>
  `/recordings/${recordingId}${step}?${new URLSearchParams({ person: personId, thread: conversationId }).toString()}`;

/** Null when the computer did not answer. */
const send = (secret: Secret, screen: Address, method: string, path: string) =>
  sendTo(secret, screen, method, path, { signal: AbortSignal.timeout(12_000) }).then(
    (answer) => (isNobody(answer) ? null : answer),
    () => null,
  );

export async function startTaking(secret: Secret, screen: Address, taking: Taking): Promise<void> {
  const answer = await send(secret, screen, "PUT", pathOf(taking));
  await answer?.body?.cancel();
  if (!answer?.ok) {
    throw new Problem(answer?.status === 409 ? "already_recording" : "computer_unavailable");
  }
}

/** Ends it and gives what was recorded. The computer keeps that until it is told to forget it. */
export async function stopTaking(
  secret: Secret,
  screen: Address,
  taking: Taking,
): Promise<Recording> {
  const answer = await send(secret, screen, "POST", pathOf(taking, "/stop"));
  if (!answer?.ok) {
    await answer?.body?.cancel();
    throw new Problem(answer?.status === 404 ? "recording_gone" : "computer_unavailable");
  }
  return recording.parse(await answer.json());
}

/** Asks once. A computer that does not answer forgets it by itself after a few minutes. */
export async function forgetTaking(secret: Secret, screen: Address, taking: Taking): Promise<void> {
  const answer = await send(secret, screen, "DELETE", pathOf(taking));
  await answer?.body?.cancel();
}
