import { setTimeout as wait } from "node:timers/promises";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { expect, it } from "vite-plus/test";
import { useChange } from "@/lib/api/use-change";
import { useRemoveLink } from "./mutations.ts";

it("removes a link after the edits before of what has it", async () => {
  const client = new QueryClient();
  /** What a hook gives when it is drawn once. Its change works without a screen. */
  const drawn = <Result>(hook: () => Result): Result => {
    const results: Array<Result> = [];
    const Probe = () => {
      results.push(hook());
      return null;
    };
    renderToString(createElement(QueryClientProvider, { client }, createElement(Probe)));
    return results[0]!;
  };
  const done: Array<string> = [];
  const edit = drawn(() =>
    useChange(
      "forma",
      async () => {
        await wait(20);
        done.push("edit");
      },
      "edits of app",
    ),
  );
  const remove = drawn(() =>
    useRemoveLink("forma", "app", () => {
      done.push("link");
      return Promise.resolve({ id: "app" });
    }),
  );
  await Promise.all([edit.mutateAsync(), remove.mutateAsync()]);
  expect(done).toEqual(["edit", "link"]);
});
