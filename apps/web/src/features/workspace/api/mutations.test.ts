import type { Workspace } from "@company/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { useEditWorkspace } from "./mutations.ts";
import { workspaceQuery } from "./queries.ts";

const workspace: Workspace = {
  id: "0b8f7c1e-6d3f-4a55-9a53-0f6f3d1c2b4a",
  name: "Forma",
  issuePrefix: "FOR",
  timeZone: "Europe/Vienna",
  role: "admin",
  currency: "EUR",
  owner: { userId: "3f1c9a52-8d47-4e0b-9c36-5a2e7b8d1f04", name: "Ana" },
  lastEdit: null,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

it("says of each change what was sent with it, also when another follows before its answer", async () => {
  const answers: Array<(response: Response) => void> = [];
  vi.stubGlobal(
    "fetch",
    () =>
      new Promise<Response>((resolve) => {
        answers.push(resolve);
      }),
  );
  const client = new QueryClient();
  client.setQueryData(workspaceQuery(workspace.id).queryKey, workspace);
  const onSaved = vi.fn();
  let edit: ReturnType<typeof useEditWorkspace> | undefined;
  const Probe = () => {
    edit = useEditWorkspace(workspace.id, onSaved);
    return null;
  };
  renderToString(createElement(QueryClientProvider, { client }, createElement(Probe)));
  const send = (typed: string) => {
    const sent = { name: typed, issuePrefix: "FOR", timeZone: "Europe/Vienna" };
    return edit?.mutateAsync({ input: { ...sent, name: typed.trim() }, sent });
  };
  const first = send("Forma One ");
  const second = send("Forma Two");
  await vi.waitUntil(() => answers.length === 2);
  answers[0]?.(Response.json({ ...workspace, name: "Forma One" }));
  await first;
  answers[1]?.(Response.json({ error: "forbidden" }, { status: 403 }));
  await expect(second).rejects.toThrow();
  expect(onSaved.mock.calls).toEqual([
    [
      { ...workspace, name: "Forma One" },
      { name: "Forma One ", issuePrefix: "FOR", timeZone: "Europe/Vienna" },
    ],
  ]);
});
