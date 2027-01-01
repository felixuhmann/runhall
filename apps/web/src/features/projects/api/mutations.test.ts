import { setTimeout as wait } from "node:timers/promises";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { useChange } from "@/lib/api/use-change";
import { useDeleteMilestone, useRemoveFromObjective } from "./mutations.ts";

const workspaceId = "forma";
let client: QueryClient;
/** What was sent, in its order. */
let sent: Array<string>;
let answers: Array<() => void>;

beforeEach(() => {
  client = new QueryClient();
  sent = [];
  answers = [];
  vi.stubGlobal("fetch", (_: string, { body }: { body: string }) => {
    sent.push(body);
    return new Promise<Response>((resolve) => {
      answers.push(() => {
        resolve(new Response(null, { status: 204 }));
      });
    });
  });
});

afterEach(() => {
  client.clear();
});

/** What a hook gives when it is drawn once. Its change works without a screen. */
function drawn<Result>(hook: () => Result): Result {
  const results: Array<Result> = [];
  const Probe = () => {
    results.push(hook());
    return null;
  };
  renderToString(createElement(QueryClientProvider, { client }, createElement(Probe)));
  return results[0]!;
}

const nothing = () => undefined;

/** Draws a hook on a screen, again with each call. The screen has only what React asks of one. */
function screenFor<Result>() {
  vi.stubGlobal("window", { HTMLIFrameElement: EventTarget });
  const ownerDocument = { nodeType: 9, addEventListener: nothing };
  const place = { nodeType: 1, nodeName: "DIV", tagName: "DIV", addEventListener: nothing };
  const root = createRoot(Object.assign(Object.create(null), place, { ownerDocument }));
  const Probe = ({ use, tell }: { use: () => Result; tell: (result: Result) => void }) => {
    tell(use());
    return null;
  };
  return (use: () => Result) => {
    const results: Array<Result> = [];
    const probe = createElement(Probe, { use, tell: (result) => results.push(result) });
    flushSync(() => {
      root.render(createElement(QueryClientProvider, { client }, probe));
    });
    return results[0]!;
  };
}

/** Starts an edit of this project or objective, as its properties do, and then the change. */
async function countSentDuringAnEdit<Output>(
  id: string,
  change: () => { mutateAsync: () => Promise<Output> },
) {
  let isDone = false;
  const edit = drawn(() =>
    useChange(workspaceId, () => vi.waitUntil(() => isDone), `edits of ${id}`),
  );
  const editing = edit.mutateAsync();
  // The answer here is empty, so the change itself ends with an error.
  const changing = drawn(change)
    .mutateAsync()
    .catch(() => null);
  await wait(5);
  const early = sent.length;
  isDone = true;
  await editing;
  await vi.waitUntil(() => sent.length === 1);
  answers[0]?.();
  await changing;
  return early;
}

it("deletes a milestone after the edits of its project before", async () => {
  const seen = { name: "Beta", dueOn: "2027-02-01" };
  const early = await countSentDuringAnEdit("app", () =>
    useDeleteMilestone(workspaceId, "app", "beta", seen, nothing),
  );
  expect(early).toBe(0);
});

it("removes a project after the edits of its objective before", async () => {
  const early = await countSentDuringAnEdit("grow", () =>
    useRemoveFromObjective(workspaceId, "grow", "app"),
  );
  expect(early).toBe(0);
});

it("deletes the milestone as it was at the press, also when it changes while the deletion waits", async () => {
  const seen = { name: "Beta", dueOn: "2027-02-01" };
  let isDone = false;
  const edit = drawn(() =>
    useChange(workspaceId, () => vi.waitUntil(() => isDone), "edits of app"),
  );
  const draw = screenFor<ReturnType<typeof useDeleteMilestone>>();
  const deletionOf = (name: string) => () =>
    useDeleteMilestone(workspaceId, "app", "beta", { ...seen, name }, nothing);
  const editing = edit.mutateAsync();
  const deleting = draw(deletionOf("Beta"))
    .mutateAsync()
    .catch(() => null);
  draw(deletionOf("Launch"));
  isDone = true;
  await editing;
  await vi.waitUntil(() => sent.length === 1);
  answers[0]?.();
  await deleting;
  expect(JSON.parse(sent[0]!)).toMatchObject({ id: "beta", from: seen, to: null });
});
