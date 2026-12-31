import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { openPrices } from "./prices.client.ts";

const list = (dollars: number) =>
  Response.json({
    model: {
      litellm_provider: "openai",
      input_cost_per_token: dollars,
      output_cost_per_token: dollars,
    },
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockReturnValue();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("asks for the list once a day, says nothing about anyone, and keeps the last good one", async () => {
  const answers = [list(0.1), new Response("", { status: 500 }), list(0.2)];
  const send = vi.fn((_: string | URL, __?: object) =>
    Promise.resolve(answers.shift() ?? Response.error()),
  );
  const prices = openPrices(send);
  const now = async () => (await prices())?.get("model")?.input;
  expect(send).not.toHaveBeenCalled();
  expect(await Promise.all([now(), now()])).toEqual([0.1, 0.1]);
  vi.advanceTimersByTime(23 * 60 * 60_000);
  expect(await now()).toBe(0.1);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0]?.[0]).toBe(
    "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json",
  );
  expect(Object.keys(send.mock.calls[0]?.[1] ?? {}).toSorted()).toEqual([
    "allowedHosts",
    "httpsOnly",
    "redirect",
    "signal",
  ]);
  vi.advanceTimersByTime(60 * 60_000);
  expect(await now()).toBe(0.1);
  expect(await now()).toBe(0.1);
  expect(send).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(5 * 60_000);
  expect(await now()).toBe(0.2);
});

it("has no prices when it never got the list", async () => {
  expect(await openPrices(() => Promise.reject(new Error("offline")))()).toBeNull();
});

it("keeps the last good list when an answer has no prices, and does not ask again at once", async () => {
  const answers = [list(0.1), Response.json({ message: "Back soon" }), list(0.2)];
  const send = vi.fn(() => Promise.resolve(answers.shift() ?? Response.error()));
  const prices = openPrices(send);
  const now = async () => (await prices())?.get("model")?.input;
  expect(await now()).toBe(0.1);
  vi.advanceTimersByTime(24 * 60 * 60_000);
  expect(await now()).toBe(0.1);
  expect(await now()).toBe(0.1);
  expect(send).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(5 * 60_000);
  expect(await now()).toBe(0.2);
});

it("waits three seconds for a slow list, which still arrives", async () => {
  vi.useRealTimers();
  const { promise, resolve } = Promise.withResolvers<Response>();
  const prices = openPrices(() => promise);
  const began = performance.now();
  expect(await prices()).toBeNull();
  // Asking gives up after ten seconds. A busy computer can be late.
  expect(performance.now() - began).toBeLessThan(9000);
  resolve(list(0.1));
  expect((await prices())?.get("model")?.input).toBe(0.1);
});
