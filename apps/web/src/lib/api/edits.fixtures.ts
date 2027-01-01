import { setTimeout as wait } from "node:timers/promises";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { vi } from "vite-plus/test";
import { editsOf, useChange } from "./use-change.ts";

/** What a hook gives when it is drawn once. Its change works without a screen. */
export function drawn<Result>(client: QueryClient, hook: () => Result): Result {
  const results: Array<Result> = [];
  const Probe = () => {
    results.push(hook());
    return null;
  };
  renderToString(createElement(QueryClientProvider, { client }, createElement(Probe)));
  const [result] = results;
  if (result === undefined) {
    throw new Error("The hook was not drawn.");
  }
  return result;
}

/**
 * Starts an edit of the thing with this ID, as its properties do, and then the change of this hook.
 * Gives how many requests went out before the edit was over, and how many in the end.
 */
export async function countSentBesideAnEdit(
  id: string,
  useChangeOfIt: () => () => Promise<object | null>,
) {
  let sent = 0;
  vi.stubGlobal("fetch", () => {
    sent += 1;
    return Promise.resolve(Response.json({ error: "forbidden" }, { status: 403 }));
  });
  const client = new QueryClient();
  let isDone = false;
  const edit = drawn(client, () =>
    useChange("forma", () => vi.waitUntil(() => isDone), editsOf(id)),
  );
  const editing = edit.mutateAsync();
  const changing = drawn(client, useChangeOfIt)().catch(() => null);
  await wait(5);
  const early = sent;
  isDone = true;
  await editing;
  await changing;
  client.clear();
  vi.unstubAllGlobals();
  return { early, late: sent };
}
