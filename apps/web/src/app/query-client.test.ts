import type { Me, ProblemCode } from "@company/shared";
import type { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { meQuery } from "@/features/account/api/queries";
import { Refusal } from "@/lib/api/refusal";
import { createClient } from "./query-client.ts";

const ana: Me = {
  user: { id: "7c0a4c0e-41a5-4b1e-8f0e-2f7a9f5f8d11", name: "Ana", email: "ana@forma.example" },
  workspaces: [],
  installation: null,
};
const thread = (id: string, agentId: string) => ({ id, agent: { id: agentId } });
const refuse = (code: ProblemCode) => (): Promise<never> => Promise.reject(new Refusal(code));

let client: QueryClient;

beforeEach(() => {
  client = createClient();
  client.setQueryData(meQuery.queryKey, ana);
  for (const what of ["workspace", "agents", "pages"]) {
    client.setQueryData(["w", "one", what], what);
    client.setQueryData(["w", "two", what], what);
  }
  client.setQueryData(["w", "one", "conversation", "t1"], thread("t1", "june"));
  client.setQueryData(["w", "one", "conversation", "t2"], thread("t2", "june"));
  client.setQueryData(["w", "one", "conversation", "t3"], thread("t3", "atlas"));
});

afterEach(() => {
  client.clear();
});

const ask = (code: ProblemCode, ...queryKey: Array<string>) =>
  client.query<undefined>({ queryKey, queryFn: refuse(code) }).catch(() => undefined);
/** What was loaded before and has to load again. */
const old = () =>
  client
    .getQueryCache()
    .getAll()
    .filter(({ state }) => state.isInvalidated && state.data !== undefined)
    .map(({ queryKey }) => queryKey.join(" "));
/** The threads that are still in memory. */
const threads = () =>
  client
    .getQueriesData({ queryKey: ["w", "one", "conversation"] })
    .flatMap(([queryKey, data]) => (data ? [queryKey.at(-1)] : []));

it.each<[string, () => Promise<void>]>([
  ["a question", () => ask("unauthenticated", "w", "one", "issues")],
  [
    "a change",
    () =>
      client
        .getMutationCache()
        .build(client, { mutationFn: refuse("unauthenticated") })
        .execute(undefined)
        .catch(() => undefined),
  ],
])("forgets the account when %s finds that nobody is signed in", async (_, act) => {
  await act();
  await vi.waitUntil(() => client.getQueryData(meQuery.queryKey) === null);
  expect(client.getQueriesData({ queryKey: ["w"] })).toEqual([]);
});

it("looks whether the workspace is still there when something in it is gone", async () => {
  await ask("not_found", "w", "one", "page", "p1");
  expect(old()).toEqual(["me", "w one workspace"]);
  expect(threads()).toEqual(["t1", "t2", "t3"]);
});

it("asks only for the account when the workspace itself is gone", async () => {
  await ask("not_found", "w", "one", "workspace");
  // It stays marked itself, because its last answer was a refusal.
  expect(old()).toEqual(["me", "w one workspace"]);
  expect(threads()).toEqual(["t1", "t2", "t3"]);
});

it("loads the agents again and drops the threads of one that is gone", async () => {
  await ask("not_found", "w", "one", "agent", "june");
  expect(old()).toEqual(["me", "w one workspace", "w one agents"]);
  expect(threads()).toEqual(["t3"]);
});

it("drops one thread when it is gone from its list", async () => {
  await ask("not_found", "w", "one", "threads", "one", "t1");
  expect(old()).toEqual(["me", "w one workspace"]);
  expect(threads()).toEqual(["t2", "t3"]);
});

it("does nothing for an address outside a workspace", async () => {
  await ask("not_found", "device-request", "r1");
  expect(old()).toEqual([]);
});

it("asks twice more without an answer, and not after a refusal", async () => {
  const { retry } = client.getDefaultOptions().queries ?? {};
  if (typeof retry !== "function") {
    throw new Error("It has no rule.");
  }
  expect([0, 1, 2].map((count) => retry(count, new Error("Failed to fetch")))).toEqual([
    true,
    true,
    false,
  ]);
  expect(retry(0, new Refusal("forbidden"))).toBe(false);
});
