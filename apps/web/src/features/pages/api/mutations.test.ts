import type { Page } from "@company/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { useCreatePage } from "./mutations.ts";
import { pagesQuery } from "./queries.ts";

const workspaceId = "0b8f7c1e-6d3f-4a55-9a53-0f6f3d1c2b4a";
const made: Page = {
  id: "3f1c9a52-8d47-4e0b-9c36-5a2e7b8d1f04",
  parentId: null,
  title: "Untitled",
  body: "",
  revision: 1,
  lastEdit: {
    by: { name: "Mira Klein", face: null },
    at: "2027-01-01T09:00:00.000Z",
    thread: null,
  },
  access: { kind: "everyone" },
  canManageAccess: true,
  projects: [],
  companies: [],
  deals: [],
};
const listed = { id: made.id, parentId: null, title: made.title, restricted: false };

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Makes a page. `duringIt` happens once the server has it and before the answer is here. */
async function makePage(duringIt: (client: QueryClient) => void) {
  const client = new QueryClient();
  client.setQueryData(pagesQuery(workspaceId).queryKey, []);
  vi.stubGlobal("fetch", () => {
    duringIt(client);
    return Promise.resolve(Response.json(made));
  });
  const results: Array<ReturnType<typeof useCreatePage>> = [];
  const Probe = () => {
    results.push(useCreatePage(workspaceId));
    return null;
  };
  renderToString(createElement(QueryClientProvider, { client }, createElement(Probe)));
  results[0]?.mutate(null);
  await vi.waitUntil(() => client.isMutating() === 0);
  const pages = client.getQueryData(pagesQuery(workspaceId).queryKey);
  client.clear();
  return pages;
}

it("lists a new page at once", async () => {
  expect(await makePage(() => undefined)).toEqual([listed]);
});

it("lists a new page once, also when the list loaded again before the answer came", async () => {
  const pages = await makePage((client) => {
    client.setQueryData(pagesQuery(workspaceId).queryKey, [listed]);
  });
  expect(pages).toEqual([listed]);
});
