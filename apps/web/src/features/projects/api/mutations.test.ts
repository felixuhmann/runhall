import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { countSentBesideAnEdit, drawn } from "@/lib/api/edits.fixtures";
import { useChange } from "@/lib/api/use-change";
import { useDeleteMilestone, useRemoveFromObjective, useTrashProject } from "./mutations.ts";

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

it.each([
  {
    what: "deletes a milestone",
    useChangeOfIt: () =>
      useDeleteMilestone(workspaceId, "app", "beta", { name: "Beta", dueOn: "2027-02-01" }, nothing)
        .mutateAsync,
  },
  {
    what: "removes a project from an objective",
    useChangeOfIt: () => useRemoveFromObjective(workspaceId, "app", "site").mutateAsync,
  },
  {
    what: "moves a project to Trash",
    useChangeOfIt: () => useTrashProject(workspaceId, "project", "app").mutateAsync,
  },
  {
    what: "moves an objective to Trash",
    useChangeOfIt: () => useTrashProject(workspaceId, "objective", "app").mutateAsync,
  },
])("$what after the edits before", async ({ useChangeOfIt }) => {
  await expect(countSentBesideAnEdit("app", useChangeOfIt)).resolves.toEqual({ early: 0, late: 1 });
});

it("deletes the milestone as it was at the press, also when it changes while the deletion waits", async () => {
  const seen = { name: "Beta", dueOn: "2027-02-01" };
  let isDone = false;
  const edit = drawn(client, () =>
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
