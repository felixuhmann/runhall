import { setTimeout as wait } from "node:timers/promises";
import type { IssueList, IssueSummary, ProblemCode, Workspace } from "@company/shared";
import { QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { useIssueEdits } from "./mutations.ts";
import { issuesQuery } from "./queries.ts";

const workspace: Workspace = {
  id: "0b8f7c1e-6d3f-4a55-9a53-0f6f3d1c2b4a",
  name: "Forma",
  issuePrefix: "FOR",
  timeZone: "Europe/Vienna",
  role: "admin",
  currency: "EUR",
  owner: { userId: "ana", name: "Ana" },
  lastEdit: null,
};
const issue = (number: number): IssueSummary => ({
  id: `id-${number}`,
  number,
  title: `Issue ${number}`,
  status: "todo",
  priority: "none",
  assignee: null,
  agentId: null,
  dueOn: null,
  parent: null,
  pointsTo: [],
  labelIds: [],
  assignment: null,
  dealId: null,
  companyId: null,
  position: null,
});
const none: IssueList = {
  cursor: "1",
  all: true,
  issuePrefix: "FOR",
  issues: [],
  gone: [],
  labels: [],
  agents: [],
  projects: [],
  deals: [],
  companies: [],
  views: [],
};
/** Moves these issues to Trash. */
const trash = (...numbers: Array<number>) =>
  numbers.map((number) => ({ issue: issue(number), input: "trash" as const }));

let client: QueryClient;
/** The number of every issue that was sent, in their order. */
let sent: Array<number>;
/** What the server says to those that wait for an answer. */
let waiting: Array<{ number: number; answer: (code?: ProblemCode) => void; fail: () => void }>;
let reloads: number;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  sent = [];
  waiting = [];
  reloads = 0;
  vi.stubGlobal("fetch", (url: string) => {
    const number = Number(url.split("/").at(-1));
    sent.push(number);
    return new Promise<Response>((resolve, reject) => {
      waiting.push({
        number,
        answer: (code) => {
          resolve(
            code
              ? Response.json({ error: code }, { status: 409 })
              : new Response(null, { status: 204 }),
          );
        },
        fail: () => {
          reject(new TypeError("Failed to fetch"));
        },
      });
    });
  });
  const list = {
    ...issuesQuery(workspace.id),
    queryFn: async () => {
      await wait(1);
      reloads += 1;
      return none;
    },
  };
  client.setQueryData(list.queryKey, none);
  new QueryObserver(client, { ...list, staleTime: Infinity }).subscribe(() => undefined);
});

afterEach(() => {
  client.clear();
  vi.unstubAllGlobals();
});

/** What the hook gives when it is drawn once. Its change works without a screen. */
function drawn() {
  const results: Array<ReturnType<typeof useIssueEdits>> = [];
  const Probe = () => {
    results.push(useIssueEdits(workspace));
    return null;
  };
  renderToString(createElement(QueryClientProvider, { client }, createElement(Probe)));
  const [result] = results;
  if (!result) {
    throw new Error("The hook was not drawn.");
  }
  return result;
}

/** Waits until this many were sent, and until no more follow. */
const settled = async (count: number) => {
  await vi.waitUntil(() => sent.length >= count);
  await wait(5);
  expect(sent).toHaveLength(count);
};

it("sends six at a time and loads the lists once, after the last", async () => {
  const saving = drawn().edits.mutateAsync(trash(1, 2, 3, 4, 5, 6, 7, 8));
  await settled(6);
  waiting.shift()?.answer();
  await settled(7);
  expect(reloads).toBe(0);
  for (const { answer } of waiting) {
    answer();
  }
  await settled(8);
  waiting.at(-1)?.answer();
  expect(await saving).toEqual([]);
  expect(sent).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(reloads).toBe(1);
});

it("sends one without an answer once more, and gives back what was refused", async () => {
  const saving = drawn().edits.mutateAsync(trash(1, 2, 3));
  await settled(3);
  waiting[0]?.fail();
  waiting[1]?.fail();
  waiting[2]?.answer("not_found");
  await settled(5);
  expect(sent).toEqual([1, 2, 3, 1, 2]);
  waiting[3]?.answer();
  waiting[4]?.fail();
  const refused = await saving;
  expect(refused.map(({ issue: { number }, reason }) => [number, reason])).toEqual([
    [3, "Someone moved this issue to Trash."],
    [2, "That did not work. Check your connection and try again."],
  ]);
  expect(sent).toHaveLength(5);
  expect(reloads).toBe(1);
});

it("lets the next edit wait for the one before, also from another place", async () => {
  const [first, second] = [drawn().edits, drawn().edits];
  const saving = Promise.all([first.mutateAsync(trash(1)), second.mutateAsync(trash(2))]);
  await settled(1);
  expect(drawn().running).toEqual(new Set(["id-1", "id-2"]));
  waiting[0]?.answer();
  await settled(2);
  expect(reloads).toBe(1);
  waiting[1]?.answer();
  await saving;
  expect(reloads).toBe(2);
  expect(drawn().running).toEqual(new Set());
});
