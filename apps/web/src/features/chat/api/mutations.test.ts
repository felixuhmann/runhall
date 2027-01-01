import { api } from "@company/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { modelChoicesQuery } from "@/features/models/api/queries";
import { fillPath } from "@/lib/api/call";
import { useContinueOnCompany } from "./mutations.ts";

const workspaceId = "0b8f7c1e-6d3f-4a55-9a53-0f6f3d1c2b4a";
const conversationId = "7c0a4c0e-41a5-4b1e-8f0e-2f7a9f5f8d11";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("asks for the models again after a refusal, also when nobody looks at them any more", async () => {
  const model = { connectionId: conversationId, model: "gone" };
  const before = {
    endpoints: [{ id: conversationId, name: "Company", models: ["gone"] }],
    devices: [],
    isWaiting: false,
    default: null,
  };
  const now = { ...before, endpoints: [] };
  let offered = before;
  vi.stubGlobal("fetch", (url: string) =>
    Promise.resolve(
      url === fillPath(api.models.listChoices.path, { workspaceId })
        ? Response.json(offered)
        : Response.json({ error: "model_removed" }, { status: 409 }),
    ),
  );
  const client = new QueryClient();
  await client.query(modelChoicesQuery(workspaceId));
  offered = now;
  const onModelRemoved = vi.fn();
  let go: ReturnType<typeof useContinueOnCompany> | undefined;
  const Probe = () => {
    go = useContinueOnCompany(workspaceId, conversationId, {
      onContinued: vi.fn(),
      onModelRemoved,
    });
    return null;
  };
  renderToString(createElement(QueryClientProvider, { client }, createElement(Probe)));
  await expect(go?.mutateAsync({ runId: conversationId, claim: 1, model })).rejects.toThrow();
  expect(onModelRemoved).toHaveBeenCalledOnce();
  expect(client.getQueryData(modelChoicesQuery(workspaceId).queryKey)).toEqual(now);
});
