import type { Conversation } from "@company/shared";
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { conversationQuery } from "./queries.ts";
import { addToThread } from "./show.ts";

const workspaceId = "0b8f7c1e-6d3f-4a55-9a53-0f6f3d1c2b4a";
const issue = { id: "7c0a4c0e-41a5-4b1e-8f0e-2f7a9f5f8d11" };

let client: QueryClient;
beforeEach(() => {
  client = new QueryClient();
});

describe("the answer to a change of a thread", () => {
  const update: Conversation = {
    id: issue.id,
    tasks: [],
    requests: [],
    agent: { id: workspaceId, name: "Office", face: "📎", kind: "private" },
    shared: false,
    names: {},
    model: null,
    device: null,
    events: [],
    earlier: [],
    run: {
      id: workspaceId,
      status: "complete",
      claim: 1,
      waitsForDevice: false,
      reason: null,
      draft: null,
      used: null,
    },
    isLookingBack: true,
  };
  const { queryKey } = conversationQuery(workspaceId, update.id);

  it("joins what is there", () => {
    client.setQueryData(queryKey, { ...update, isLookingBack: false });
    addToThread(client, workspaceId, update);
    expect(client.getQueryData(queryKey)?.isLookingBack).toBe(true);
  });

  it("brings back no thread that the app forgot", () => {
    addToThread(client, workspaceId, update);
    expect(client.getQueryData(queryKey)).toBeUndefined();
  });
});
