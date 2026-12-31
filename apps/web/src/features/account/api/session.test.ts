import type { Me } from "@company/shared";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { mentionsQuery } from "@/features/chat/api/queries";
import { meQuery } from "./queries.ts";
import { dropWorkspaces, followOtherWindows, signedOutHere } from "./session.ts";

const ana: Me = {
  user: { id: "7c0a4c0e-41a5-4b1e-8f0e-2f7a9f5f8d11", name: "Ana", email: "ana@forma.example" },
  workspaces: [],
  installation: null,
};
let client: QueryClient;
/** Another window of this browser. */
let other: BroadcastChannel;
let heard: Array<unknown>;

beforeEach(() => {
  client = new QueryClient();
  client.setQueryData(meQuery.queryKey, ana);
  client.setQueryData(["w", "one", "pages"], ["Plan"]);
  client.setQueryData(["w", "two", "pages"], ["Notes"]);
  client.setQueryData(["sign-ups"], "open");
  heard = [];
  other = new BroadcastChannel("runhall-session");
  other.addEventListener("message", ({ data }) => heard.push(data));
});

afterEach(() => {
  other.close();
  client.clear();
});

const kept = () =>
  client
    .getQueryCache()
    .getAll()
    .map(({ queryKey }) => queryKey.join(" "));

describe("forgetting workspaces", () => {
  it("keeps the one that is open and what belongs to none", () => {
    dropWorkspaces(client, "two");
    expect(kept()).toEqual(["me", "w two pages", "sign-ups"]);
  });

  it("forgets every one of them without one that is open", () => {
    dropWorkspaces(client);
    expect(kept()).toEqual(["me", "sign-ups"]);
  });

  it("forgets whom the last account could mention", () => {
    const { queryKey } = mentionsQuery("one", "june", true);
    client.setQueryData(queryKey, [
      { kind: "person", id: "sam", name: "Sam", email: "sam@forma.example" },
    ]);
    dropWorkspaces(client);
    expect(client.getQueryData(queryKey)).toBeUndefined();
  });
});

it("forgets the account, stops what still loads, and tells the other windows", async () => {
  const stopped = vi.fn<() => void>();
  const loading = client.query({
    queryKey: ["w", "one", "issues"],
    queryFn: ({ signal }) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () => {
          stopped();
          reject(new Error("Stopped"));
        });
      }),
    retry: false,
  });
  const saving = client.getMutationCache().build(client, { mutationFn: () => Promise.resolve() });
  await Promise.all([signedOutHere(client), loading.catch(() => undefined)]);
  expect(stopped).toHaveBeenCalledOnce();
  expect(client.getQueryData(meQuery.queryKey)).toBeNull();
  expect(kept()).toEqual(["me", "sign-ups"]);
  expect(client.getMutationCache().getAll()).not.toContain(saving);
  await vi.waitUntil(() => heard.length > 0);
  expect(heard).toEqual([null]);
});

describe("following the other windows", () => {
  let leave: () => void;
  beforeEach(() => {
    leave = followOtherWindows(client);
    return () => {
      leave();
    };
  });

  it("signs out with them", async () => {
    other.postMessage(null);
    await vi.waitUntil(() => client.getQueryData(meQuery.queryKey) === null);
    expect(kept()).toEqual(["me", "sign-ups"]);
  });

  it("asks who is here when another account signed in", async () => {
    other.postMessage("0b8f7c1e-6d3f-4a55-9a53-0f6f3d1c2b4a");
    await vi.waitUntil(() => client.getQueryData(meQuery.queryKey) === undefined);
    expect(kept()).toEqual(["me", "sign-ups"]);
  });

  it("stays as it is when the same account signed in", async () => {
    other.postMessage(ana.user.id);
    // A second message arrives after the first.
    other.postMessage(null);
    const seen: Array<unknown> = [];
    client.getQueryCache().subscribe(({ type, query }) => {
      if (type === "updated") {
        seen.push(query.state.data);
      }
    });
    await vi.waitUntil(() => client.getQueryData(meQuery.queryKey) === null);
    expect(seen).toEqual([null]);
  });
});
