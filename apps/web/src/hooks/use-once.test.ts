import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { useOnce } from "./use-once.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function setUp() {
  let once: ReturnType<typeof useOnce> | undefined;
  const Probe = () => {
    once = useOnce();
    return null;
  };
  renderToString(createElement(Probe));
  if (!once) {
    throw new Error("Nothing was drawn");
  }
  return once;
}

it("runs again only after a change that began in it could say that it is on its way", () => {
  const once = setUp();
  const start = vi.fn();
  let isKnown = false;
  const begin = () => {
    start();
    setTimeout(() => {
      isKnown = true;
      // Whatever comes in this very moment is still too early.
      expect(once(start)).toBe(false);
    });
  };
  expect(once(begin)).toBe(true);
  expect(once(begin)).toBe(false);
  expect(start).toHaveBeenCalledOnce();
  vi.runAllTimers();
  expect(isKnown).toBe(true);
  expect(once(start)).toBe(true);
  expect(start).toHaveBeenCalledTimes(2);
});

it("runs again when nothing began, or when it failed", () => {
  const once = setUp();
  const refuse = vi.fn();
  expect(once(refuse)).toBe(true);
  vi.runAllTimers();
  expect(() =>
    once(() => {
      throw new Error("Broken");
    }),
  ).toThrow("Broken");
  vi.runAllTimers();
  expect(once(refuse)).toBe(true);
  expect(refuse).toHaveBeenCalledTimes(2);
});
