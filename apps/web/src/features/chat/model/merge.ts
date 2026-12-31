import { isUnderWay } from "@company/shared";
import type { Conversation, Run } from "@company/shared";
import { mergeRequests } from "@/features/requests/model/requests";

const hasEnded = ({ status }: Run) => status === "complete" || status === "stopped";

/** Events never change, so it does not matter which are older. `isKept` decides that for a run. */
function merge(
  saved: Conversation | undefined,
  update: Conversation,
  isKept: (known: Run, news: Run) => boolean,
): Conversation {
  const events = new Map(
    [...(saved?.events ?? []), ...update.events].map((event) => [event.position, event]),
  );
  const runs = new Map(
    (saved ? [...saved.earlier, saved.run] : []).map((known) => [known.id, known]),
  );
  for (const news of [...update.earlier, update.run]) {
    const known = runs.get(news.id);
    runs.set(news.id, known && isKept(known, news) ? known : news);
  }
  const earlier = [...runs.values()];
  const run = earlier.pop() ?? update.run;
  return {
    id: update.id,
    tasks: update.tasks,
    requests: mergeRequests(saved?.requests ?? [], update.requests),
    agent: update.agent,
    shared: update.shared,
    // An update names only who wrote what it brings.
    names: { ...saved?.names, ...update.names },
    model: update.model,
    device: update.device,
    events: [...events.values()].toSorted((a, b) => a.position - b.position),
    earlier,
    run,
    isLookingBack: update.isLookingBack,
  };
}

/** Adds what the stream says is new. A run that has ended stays as it is. */
export const mergeConversation = (saved: Conversation | undefined, update: Conversation) =>
  merge(saved, update, (known, news) => hasEnded(known) && news.status !== "stopped");

/** Adds a response, which can be late. While a run is under way, its stream knows better. */
export const mergeResponse = (saved: Conversation | undefined, response: Conversation) =>
  merge(
    saved,
    response,
    (known, news) =>
      (hasEnded(known) && news.status !== "stopped") ||
      (isUnderWay(known.status) && !hasEnded(news)),
  );
