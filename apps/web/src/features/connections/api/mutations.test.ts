import { setTimeout as wait } from "node:timers/promises";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { useAddServer, useConnectAccount } from "./mutations.ts";

const workspaceId = "0b8f7c1e-6d3f-4a55-9a53-0f6f3d1c2b4a";
const serverId = "3f1c9a52-8d47-4e0b-9c36-5a2e7b8d1f04";
const SECRET = "a-secret-of-the-provider";

/** The changes as the screens get them, with the client that keeps them. */
function drawn() {
  const client = new QueryClient();
  const results: Array<{
    add: ReturnType<typeof useAddServer>;
    connect: ReturnType<typeof useConnectAccount>;
  }> = [];
  const Probe = () => {
    results.push({
      add: useAddServer(workspaceId, serverId),
      connect: useConnectAccount(workspaceId, serverId),
    });
    return null;
  };
  renderToString(createElement(QueryClientProvider, { client }, createElement(Probe)));
  const [result] = results;
  if (!result) {
    throw new Error("The hooks were not drawn.");
  }
  /** Lets go of the changes, as it happens when the form closes. */
  const close = () => {
    result.add.reset();
    result.connect.reset();
  };
  return { client, close, ...result };
}

const changes = [
  {
    what: "the headers of a server",
    answer: null,
    send: ({ add }: ReturnType<typeof drawn>) =>
      add.mutateAsync({
        name: "Mail",
        address: "https://mail.example/mcp",
        agentId: null,
        headers: { "x-api-key": SECRET },
      }),
  },
  {
    what: "the key of an account",
    answer: { kind: "connected" },
    send: ({ connect }: ReturnType<typeof drawn>) =>
      connect.mutateAsync({
        requestId: workspaceId,
        owner: { kind: "me" },
        returnTo: "/",
        revision: null,
        label: "Mail",
        method: { kind: "key", key: SECRET },
      }),
  },
];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe.each(changes)("$what", ({ answer, send }) => {
  it.each([
    { outcome: "success", response: () => Response.json(answer) },
    { outcome: "error", response: () => Response.json({ error: "forbidden" }, { status: 403 }) },
  ])(
    "is sent, and is forgotten after $outcome once the form is gone",
    async ({ outcome, response }) => {
      const sent: Array<unknown> = [];
      vi.stubGlobal("fetch", (_url: string, { body }: RequestInit) => {
        sent.push(body);
        return Promise.resolve(response());
      });
      const screen = drawn();
      await Promise.allSettled([send(screen)]);
      expect(sent).toEqual([expect.stringContaining(SECRET)]);
      const cache = screen.client.getMutationCache();
      expect(cache.getAll().map(({ state }) => state.status)).toEqual([outcome]);
      screen.close();
      await wait(20);
      expect(cache.getAll()).toEqual([]);
    },
  );
});
