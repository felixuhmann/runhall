import { endpoints } from "@company/shared";
import type { Conversation, Inbox } from "@company/shared";
import { QueryClient, QueryObserver, queryOptions } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { fillPath } from "@/lib/api/call";
import {
  addToThread,
  conversationQuery,
  inboxQuery,
  markNewsSeen,
  sendAndShow,
} from "./queries.ts";

const workspaceId = "0b8f7c1e-6d3f-4a55-9a53-0f6f3d1c2b4a";
const issue = { id: "7c0a4c0e-41a5-4b1e-8f0e-2f7a9f5f8d11", number: 1, title: "Invoice" };

const at = "2026-12-27T09:00:00.000Z";
const item = (position: number) => ({
  kind: "assigned" as const,
  by: { name: "Ana", face: null },
  at,
  position,
});

/** Up to where the server knows that it was seen. */
let known: number;
/** One for each position that was sent and has no answer yet. */
let answers: Map<number, (works: boolean) => void>;
/** Every position that was sent. */
let sent: Array<number>;
let client: QueryClient;
let close: () => void;

const listed = (): Inbox => {
  const items = [2, 1].flatMap((position) => (position > known ? item(position) : []));
  return {
    waiting: [],
    news: [],
    routines: [],
    issues: items.length > 0 ? [{ issue, items }] : [],
    sales: [],
  };
};

beforeEach(async () => {
  known = 0;
  answers = new Map();
  sent = [];
  client = new QueryClient();
  vi.stubGlobal("fetch", (url: string, { body }: RequestInit) => {
    if (url.endsWith(fillPath(endpoints.inbox.path, { workspaceId }))) {
      return Promise.resolve(Response.json(listed()));
    }
    const { through } = endpoints.readIssueNews.input.parse(JSON.parse(String(body)));
    sent.push(through);
    return new Promise<Response>((resolve, reject) => {
      answers.set(through, (works) => {
        if (works) {
          known = Math.max(known, through);
          resolve(new Response(null, { status: 204 }));
        } else {
          reject(new TypeError("Failed to fetch"));
        }
      });
    });
  });
  close = new QueryObserver(client, inboxQuery(workspaceId)).subscribe(() => undefined);
  await vi.waitUntil(shown);
});

afterEach(() => {
  close();
  vi.unstubAllGlobals();
});

const see = (through: number) =>
  markNewsSeen(client, workspaceId, { kind: "issue", ...issue }, through);
const shown = () =>
  client
    .getQueryData(inboxQuery(workspaceId).queryKey)
    ?.issues.flatMap(({ items }) => items.map(({ position }) => position));

describe("seeing the news of an issue", () => {
  it("takes them out at once, and brings them back with the error", async () => {
    const seeing = see(1);
    expect(shown()).toEqual([2]);
    answers.get(1)?.(false);
    await expect(seeing).rejects.toThrow("Failed to fetch");
    expect(shown()).toEqual([2, 1]);
  });

  it("goes on when only an older request fails", async () => {
    const [older, newer] = [see(1), see(2)];
    answers.get(1)?.(false);
    await expect(older).rejects.toThrow();
    await client.refetchQueries(inboxQuery(workspaceId));
    expect(shown()).toEqual([]);
    answers.get(2)?.(true);
    await newer;
    expect(shown()).toEqual([]);
  });

  it("sends a position once, and again only after it failed", async () => {
    const first = see(2);
    await Promise.all([see(2), see(1)]);
    expect(sent).toEqual([2]);
    answers.get(2)?.(false);
    await expect(first).rejects.toThrow();
    const second = see(2);
    expect(sent).toEqual([2, 2]);
    answers.get(2)?.(true);
    await second;
    await see(2);
    expect(sent).toEqual([2, 2]);
    expect(shown()).toEqual([]);
  });

  it.each([
    ["the older", [1, 2]],
    ["the newer", [2, 1]],
  ])("brings back all of it when every request fails, %s first", async (_, order) => {
    const seeing = Promise.allSettled([see(1), see(2)]);
    for (const position of order) {
      answers.get(position)?.(false);
    }
    await seeing;
    expect(shown()).toEqual([2, 1]);
  });

  it("brings back only what came after the last that arrived", async () => {
    const older = see(1);
    answers.get(1)?.(true);
    await older;
    const newer = see(2);
    answers.get(2)?.(false);
    await expect(newer).rejects.toThrow();
    expect(shown()).toEqual([2]);
  });
});

describe("the answer to a change", () => {
  const { queryKey } = queryOptions({
    queryKey: ["text"],
    queryFn: () => Promise.resolve("Loaded"),
  });
  const text = () => client.getQueryData(queryKey);

  it("shows when nothing else arrived", async () => {
    client.setQueryData(queryKey, "Before");
    await sendAndShow(client, { queryKey }, () => Promise.resolve("Saved"));
    expect(text()).toBe("Saved");
  });

  it("replaces nothing that arrived after the app forgot what was there", async () => {
    client.setQueryData(queryKey, "Before");
    await sendAndShow(client, { queryKey }, () => {
      client.removeQueries({ queryKey });
      // As often as before, because the count starts again.
      client.setQueryData(queryKey, "Newer");
      return Promise.resolve("Saved");
    });
    expect(text()).toBe("Newer");
  });

  it("does not come back after the app forgot what was there", async () => {
    client.setQueryData(queryKey, "Before");
    await sendAndShow(client, { queryKey }, () => {
      client.removeQueries({ queryKey });
      return Promise.resolve("Saved");
    });
    expect(text()).toBeUndefined();
  });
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
