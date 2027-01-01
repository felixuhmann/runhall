import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { useSaveConnection } from "./mutations.ts";

const workspaceId = "0b8f7c1e-6d3f-4a55-9a53-0f6f3d1c2b4a";
const connectionId = "3f1c9a52-8d47-4e0b-9c36-5a2e7b8d1f04";
const KEY = "a-secret-of-the-provider";

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  {
    outcome: "success",
    response: () => Response.json({ saved: false, failure: { reason: "key_refused" } }),
  },
  { outcome: "error", response: () => Response.json({ error: "forbidden" }, { status: 403 }) },
])("sends the key and keeps it out of the cache after $outcome", async ({ outcome, response }) => {
  const sent: Array<unknown> = [];
  vi.stubGlobal("fetch", (_url: string, { body }: RequestInit) => {
    sent.push(body);
    return Promise.resolve(response());
  });
  const client = new QueryClient();
  const drawn: Array<ReturnType<typeof useSaveConnection>> = [];
  const Probe = () => {
    drawn.push(useSaveConnection(workspaceId, connectionId));
    return null;
  };
  renderToString(createElement(QueryClientProvider, { client }, createElement(Probe)));
  const input = { name: "Models", address: "https://models.example/v1", key: KEY };
  await Promise.allSettled([drawn[0]?.mutateAsync(() => input)]);
  expect(sent).toEqual([expect.stringContaining(KEY)]);
  const kept = client.getMutationCache().getAll();
  expect(kept.map(({ state }) => state.status)).toEqual([outcome]);
  expect(JSON.stringify(kept.map(({ state }) => state))).not.toContain(KEY);
});
