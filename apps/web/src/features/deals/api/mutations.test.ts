import { setTimeout as wait } from "node:timers/promises";
import type { CloseDealInput } from "@company/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { countSentBesideAnEdit } from "@/lib/api/edits.fixtures";
import { editsOf, useChange } from "@/lib/api/use-change";
import {
  changeDeal,
  useChangeDeal,
  useCloseDeal,
  useReopenDeal,
  useStartRenewal,
  useTrashDeal,
} from "./mutations.ts";

const workspaceId = "forma";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("sends the changes of a deal one after another, from the list and from the deal", async () => {
  const sent: Array<string> = [];
  const answers: Array<() => void> = [];
  vi.stubGlobal("fetch", (path: string, { body }: { body: string }) => {
    sent.push(`${path.split("/").at(-1)} ${JSON.parse(body).property}`);
    return new Promise<Response>((resolve) => {
      answers.push(() => {
        resolve(Response.json({ error: "forbidden" }, { status: 403 }));
      });
    });
  });
  const client = new QueryClient();
  const drawn: Array<{
    list: ReturnType<typeof useChangeDeal>;
    unlink: () => ReturnType<typeof changeDeal>;
  }> = [];
  const Probe = () => {
    drawn.push({
      list: useChangeDeal(workspaceId),
      // As `useEdit` does for the deal on the screen.
      unlink: useChange(
        workspaceId,
        () => changeDeal(workspaceId, "lumo", { property: "unlink", id: "link" }),
        editsOf("lumo"),
      ).mutateAsync,
    });
    return null;
  };
  renderToString(createElement(QueryClientProvider, { client }, createElement(Probe)));
  const { list, unlink } = drawn[0]!;
  const input = { property: "name", from: "Old", to: "New" } as const;
  const all = Promise.allSettled([
    list.mutateAsync({ deal: { id: "lumo" }, input }),
    unlink(),
    list.mutateAsync({ deal: { id: "vela" }, input }),
  ]);
  await wait(5);
  expect(sent).toEqual(["lumo name", "vela name"]);
  answers[0]?.();
  await vi.waitUntil(() => sent.length === 3);
  expect(sent[2]).toBe("lumo unlink");
  answers[1]?.();
  answers[2]?.();
  await all;
});

const lumo = { id: "lumo" };
const lost: CloseDealInput = {
  to: "lost",
  id: "request",
  on: "2027-01-01",
  reason: "price",
  note: null,
  followUps: [],
};
it.each([
  {
    what: "closes a deal",
    useChangeOfIt: () => {
      const { mutateAsync } = useCloseDeal(workspaceId, "lumo");
      return () => mutateAsync(lost);
    },
  },
  {
    what: "reopens a deal",
    useChangeOfIt: () => {
      const { mutateAsync } = useReopenDeal(workspaceId);
      return () => mutateAsync(lumo);
    },
  },
  {
    what: "renews a deal",
    useChangeOfIt: () => {
      const { mutateAsync } = useStartRenewal(workspaceId);
      return () => mutateAsync(lumo);
    },
  },
  {
    what: "moves a deal to Trash",
    useChangeOfIt: () => useTrashDeal(workspaceId, "lumo").mutateAsync,
  },
])("$what after the changes before", async ({ useChangeOfIt }) => {
  await expect(countSentBesideAnEdit("lumo", useChangeOfIt)).resolves.toEqual({
    early: 0,
    late: 1,
  });
});
