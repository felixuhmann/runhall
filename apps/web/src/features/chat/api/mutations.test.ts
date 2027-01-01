import { api } from "@company/shared";
import { QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { modelChoicesQuery } from "@/features/models/api/queries";
import { fillPath } from "@/lib/api/call";
import { useAsk, useContinueOnCompany, useSay } from "./mutations.ts";

const workspaceId = "0b8f7c1e-6d3f-4a55-9a53-0f6f3d1c2b4a";
const conversationId = "7c0a4c0e-41a5-4b1e-8f0e-2f7a9f5f8d11";
const model = { connectionId: conversationId, model: "gone" };
const before = {
  endpoints: [{ id: conversationId, name: "Company", models: ["gone"] }],
  devices: [],
  isWaiting: false,
  default: null,
};
const now = { ...before, endpoints: [] };

let client: QueryClient;
/** Lets the list of models load again. */
let load: () => void;
let close: () => void;

beforeEach(async () => {
  const loads = [
    Promise.resolve(Response.json(before)),
    new Promise<Response>((resolve) => {
      load = () => {
        resolve(Response.json(now));
      };
    }),
  ];
  vi.stubGlobal("fetch", (url: string) =>
    url === fillPath(api.models.listChoices.path, { workspaceId })
      ? loads.shift()
      : Promise.resolve(Response.json({ error: "model_removed" }, { status: 409 })),
  );
  client = new QueryClient();
  const list = new QueryObserver(client, modelChoicesQuery(workspaceId));
  close = list.subscribe(() => undefined);
  await vi.waitUntil(() => list.getCurrentResult().data);
});

afterEach(() => {
  close();
  vi.unstubAllGlobals();
});

/** What a hook returns in a component. */
function inComponent<Value>(use: () => Value): Value {
  const values: Array<Value> = [];
  const Probe = () => {
    values.push(use());
    return null;
  };
  renderToString(createElement(QueryClientProvider, { client }, createElement(Probe)));
  const [value] = values;
  if (value === undefined) {
    throw new Error("It did not render");
  }
  return value;
}

const words = { files: [], skills: [] };

it.each([
  [
    "the first message",
    (onGone: () => void) => {
      const ask = inComponent(() =>
        useAsk(workspaceId, conversationId, { onAsked: vi.fn(), onModelRemoved: onGone }),
      );
      return ask.mutateAsync({
        ...words,
        agentId: conversationId,
        shared: false,
        question: "Is it there?",
        model,
      });
    },
  ],
  [
    "the next message",
    (onGone: () => void) => {
      const say = inComponent(() => useSay(workspaceId, conversationId, model, onGone));
      return say.mutateAsync({ ...words, text: "Is it there?" });
    },
  ],
  [
    "going on without a computer",
    (onGone: () => void) => {
      const go = inComponent(() =>
        useContinueOnCompany(workspaceId, conversationId, {
          onContinued: vi.fn(),
          onModelRemoved: onGone,
        }),
      );
      return go.mutateAsync({ runId: conversationId, claim: 1, model });
    },
  ],
])("says that the model is gone before the others have loaded: %s", async (_, send) => {
  const onGone = vi.fn();
  await expect(send(onGone)).rejects.toThrow();
  expect(onGone).toHaveBeenCalledOnce();
  expect(client.getQueryData(modelChoicesQuery(workspaceId).queryKey)).toEqual(before);
});

it("asks for the models again after a refusal, also when nobody looks at them any more", async () => {
  close();
  const go = inComponent(() =>
    useContinueOnCompany(workspaceId, conversationId, {
      onContinued: vi.fn(),
      onModelRemoved: vi.fn(),
    }),
  );
  load();
  await expect(go.mutateAsync({ runId: conversationId, claim: 1, model })).rejects.toThrow();
  await vi.waitFor(() => {
    expect(client.getQueryData(modelChoicesQuery(workspaceId).queryKey)).toEqual(now);
  });
});
