import type { Skill } from "@company/shared";
import { QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { useCheckSkill, useSaveSkill } from "./mutations.ts";
import { skillCheckQuery, skillQuery } from "./queries.ts";

const workspaceId = "0b8f7c1e-6d3f-4a55-9a53-0f6f3d1c2b4a";
const id = "3f1c9a52-8d47-4e0b-9c36-5a2e7b8d1f04";
const at = "2027-01-01T10:00:00.000Z";
const version = { number: 1, name: "Invoices", reason: "", commit: null, by: "Mira", at };
const skillWith = (latest: string | null): Skill => ({
  requires: [],
  id,
  name: "Invoices",
  description: "Writes invoices",
  isMine: false,
  plugin: null,
  owner: null,
  canEdit: true,
  maker: null,
  isArchived: false,
  forAll: false,
  source: {
    kind: "github",
    owner: "forma",
    repo: "skills",
    ref: "main",
    path: "invoices",
    commit: "a".repeat(40),
    latest,
  },
  version: 1,
  by: "Mira",
  at,
  agents: [],
  newest: { ...version, description: "Writes invoices", body: "", details: [], files: [] },
});
const old = skillWith(null);
const LATEST = "b".repeat(40);
const found = skillWith(LATEST);

let client: QueryClient;
/** Answers the requests for the skill, in their order. */
let reads: Array<(skill: Skill) => void>;
/** What the server says to anything that is not a read. */
let answer: () => Response;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  reads = [];
  vi.stubGlobal("fetch", (_: string, { method, signal }: RequestInit) =>
    method === "GET"
      ? new Promise<Response>((resolve, reject) => {
          reads.push((skill) => {
            resolve(Response.json(skill));
          });
          signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        })
      : Promise.resolve(answer()),
  );
});
afterEach(() => {
  client.clear();
  vi.unstubAllGlobals();
});

/** Shows the skill, which has loaded once. */
async function show() {
  const query = skillQuery(workspaceId, id);
  new QueryObserver(client, query).subscribe(() => undefined);
  await vi.waitUntil(() => reads.length === 1);
  reads[0]?.(old);
  await vi.waitUntil(() => client.getQueryData(query.queryKey));
  return query;
}

/** The commit of the update that the screen offers. */
function latest() {
  const source = client.getQueryData(skillQuery(workspaceId, id).queryKey)?.source;
  return source?.kind === "github" ? source.latest : undefined;
}

function drawn<Result>(hook: () => Result): Result {
  const results: Array<Result> = [];
  const Probe = () => {
    results.push(hook());
    return null;
  };
  renderToString(createElement(QueryClientProvider, { client }, createElement(Probe)));
  return results[0]!;
}

it.each([
  {
    who: "someone",
    check: () => drawn(() => useCheckSkill(workspaceId, id, () => undefined)).mutateAsync(),
  },
  { who: "the screen", check: () => client.query(skillCheckQuery(workspaceId, id)) },
])("keeps the update that $who found when an older answer comes later", async ({ check }) => {
  const query = await show();
  answer = () => Response.json(found);
  void client.invalidateQueries(query);
  await vi.waitUntil(() => reads.length === 2);
  const checking = check();
  await vi.waitUntil(() => reads.length === 3 || latest() === LATEST);
  // The one from before the look arrives now, and the one after it, if there is any.
  reads[1]?.(old);
  await vi.waitUntil(() => reads.length === 3, { timeout: 50 }).catch(() => undefined);
  reads[2]?.(found);
  await checking;
  await vi.waitUntil(() => client.isFetching() === 0);
  expect(latest()).toBe(LATEST);
});

it("loads a skill once when somebody else saved it before", async () => {
  await show();
  answer = () => Response.json({ error: "changed_elsewhere" }, { status: 409 });
  const save = drawn(() => useSaveSkill(workspaceId, id, () => undefined));
  const input = { name: "Invoices", description: "", body: "", base: 1, reason: "", files: [] };
  const saving = save.mutateAsync(input).catch(() => "refused");
  await vi.waitUntil(() => reads.length === 2);
  reads[1]?.(found);
  await vi.waitUntil(() => reads.length === 3, { timeout: 50 }).catch(() => undefined);
  const count = reads.length;
  reads[2]?.(found);
  expect(await saving).toBe("refused");
  expect(count).toBe(2);
  expect(latest()).toBe(LATEST);
});
