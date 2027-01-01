import type { ModelChoices } from "@company/shared";
import { environmentManager, QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { modelChoicesQuery } from "./queries.ts";

const workspaceId = "0b8f7c1e-6d3f-4a55-9a53-0f6f3d1c2b4a";
const nothing: ModelChoices = { endpoints: [], devices: [], isWaiting: false, default: null };

beforeEach(() => {
  // The client asks again at an interval only in a browser.
  environmentManager.setIsServer(() => false);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  environmentManager.setIsServer(() => true);
});

it("asks for the models again only until a computer that is online has said what it runs", async () => {
  let answer = { ...nothing, isWaiting: true };
  const fetch = vi.fn(() => Promise.resolve(Response.json(answer)));
  vi.stubGlobal("fetch", fetch);
  const stop = new QueryObserver(new QueryClient(), modelChoicesQuery(workspaceId)).subscribe(
    () => undefined,
  );
  await vi.advanceTimersByTimeAsync(5000);
  expect(fetch).toHaveBeenCalledTimes(3);
  answer = nothing;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetch).toHaveBeenCalledTimes(4);
  stop();
});

it("stops asking once an answer failed, until someone asks anew", async () => {
  const waiting = { ...nothing, isWaiting: true };
  const fetch = vi.fn(() => Promise.resolve(Response.json(waiting)));
  vi.stubGlobal("fetch", fetch);
  const observer = new QueryObserver(new QueryClient(), {
    ...modelChoicesQuery(workspaceId),
    retry: false,
  });
  const stop = observer.subscribe(() => undefined);
  await vi.advanceTimersByTimeAsync(1000);
  fetch.mockImplementation(() => Promise.resolve(new Response("", { status: 500 })));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetch).toHaveBeenCalledTimes(2);
  fetch.mockImplementation(() => Promise.resolve(Response.json(waiting)));
  await observer.refetch();
  await vi.advanceTimersByTimeAsync(5000);
  expect(fetch).toHaveBeenCalledTimes(5);
  stop();
});
