import { setTimeout as wait } from "node:timers/promises";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { useAllowDevice } from "./mutations.ts";

const workspaceId = "0b8f7c1e-6d3f-4a55-9a53-0f6f3d1c2b4a";
const requestId = "3f1c9a52-8d47-4e0b-9c36-5a2e7b8d1f04";
const CODE = "ABCD-EFGH";

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  { outcome: "success", response: () => Response.json(null) },
  {
    outcome: "error",
    response: () => Response.json({ error: "wrong_code", triesLeft: 4 }, { status: 409 }),
  },
])(
  "sends the code of a computer and forgets it after $outcome once the form is gone",
  async ({ outcome, response }) => {
    const sent: Array<unknown> = [];
    vi.stubGlobal("fetch", (_url: string, { body }: RequestInit) => {
      sent.push(body);
      return Promise.resolve(response());
    });
    const client = new QueryClient();
    const drawn: Array<ReturnType<typeof useAllowDevice>> = [];
    const Probe = () => {
      drawn.push(
        useAllowDevice(requestId, "mira", { onAllowed: vi.fn(), onOtherAccount: vi.fn() }),
      );
      return null;
    };
    renderToString(createElement(QueryClientProvider, { client }, createElement(Probe)));
    await Promise.allSettled([drawn[0]?.mutateAsync({ workspaceId, code: CODE })]);
    expect(sent).toEqual([expect.stringContaining(CODE)]);
    const cache = client.getMutationCache();
    expect(cache.getAll().map(({ state }) => state.status)).toEqual([outcome]);
    // As it happens when the form closes.
    drawn[0]?.reset();
    await wait(20);
    expect(cache.getAll()).toEqual([]);
  },
);
