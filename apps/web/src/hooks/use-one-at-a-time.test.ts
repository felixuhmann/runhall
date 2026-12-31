import type { UseMutationOptions } from "@tanstack/react-query";
import { QueryClient, QueryClientProvider, useMutation } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vite-plus/test";
import { useOneAtATime } from "./use-one-at-a-time.ts";

type Options = Partial<UseMutationOptions<string, Error, string>>;

/** The change as one component has it. Each call is a component that comes new to the screen. */
function draw(mutationFn: (input: string) => Promise<string>, options: Options = {}) {
  let mutate: ((input: string) => void) | undefined;
  const Probe = () => {
    ({ mutate } = useOneAtATime(useMutation({ ...options, mutationFn })));
    return null;
  };
  const client = new QueryClient();
  renderToString(createElement(QueryClientProvider, { client }, createElement(Probe)));
  if (!mutate) {
    throw new Error("Nothing was drawn");
  }
  return mutate;
}

/** Lets everything run that waits for no timer and no network. */
const settle = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve);
  });

it.each<[string, Options]>([
  ["alone", {}],
  ["in a queue", { scope: { id: "queue" } }],
  ["that prepares something first", { onMutate: () => settle() }],
  ["that reloads something afterwards", { onSettled: () => settle() }],
])("sends a change %s once until its answer is here", async (_kind, options) => {
  const answers: Array<(output: string) => void> = [];
  const send = vi.fn(
    () =>
      new Promise<string>((resolve) => {
        answers.push(resolve);
      }),
  );
  const mutate = draw(send, options);
  mutate("first");
  mutate("second");
  await settle();
  await settle();
  mutate("third");
  expect(send).toHaveBeenCalledOnce();
  answers[0]?.("Done");
  await vi.waitFor(() => {
    mutate("fourth");
    expect(send).toHaveBeenCalledTimes(2);
  });
});

it.each<[string, () => Promise<string>]>([
  ["was refused", () => Promise.reject(new Error("Refused"))],
  ["was aborted", () => Promise.reject(new DOMException("Closed", "AbortError"))],
  [
    "broke at once",
    () => {
      throw new Error("Broken");
    },
  ],
])("sends again at once after a change that %s", async (_kind, fail) => {
  const send = vi.fn(fail);
  const mutate = draw(send);
  mutate("first");
  await settle();
  mutate("second");
  await settle();
  expect(send).toHaveBeenCalledTimes(2);
});

it("does not hold up a component that comes new to the screen", async () => {
  const send = vi.fn(() => new Promise<string>(() => {}));
  draw(send)("first");
  draw(send)("second");
  await settle();
  expect(send).toHaveBeenCalledTimes(2);
});
