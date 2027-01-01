import { setTimeout as wait } from "node:timers/promises";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { useResetPassword, useSignIn, useSignUp, useSignUpInvited } from "./mutations.ts";

const password = "a-password-of-someone";
const email = "ana@forma.example";
const link = { workspaceId: "0b8f7c1e-6d3f-4a55-9a53-0f6f3d1c2b4a", token: "a-token" };

const useAll = () => ({
  signIn: useSignIn(),
  signUp: useSignUp("/"),
  reset: useResetPassword(() => undefined),
  join: useSignUpInvited(email, link),
});

/** The changes as the screens get them, with the client that keeps them. */
function drawn() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const results: Array<ReturnType<typeof useAll>> = [];
  const Probe = () => {
    results.push(useAll());
    return null;
  };
  renderToString(createElement(QueryClientProvider, { client }, createElement(Probe)));
  const [result] = results;
  if (!result) {
    throw new Error("The hooks were not drawn.");
  }
  return { client, ...result };
}
type Drawn = ReturnType<typeof useAll>;

const sent: Array<unknown> = [];
beforeEach(() => {
  sent.length = 0;
  vi.stubGlobal("window", { location: { origin: "https://runhall.example" } });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  { what: "signing in", send: ({ signIn }: Drawn) => signIn.mutate({ email, password }) },
  {
    what: "signing up",
    send: ({ signUp }: Drawn) => signUp.mutate({ name: "Ana", email, password }),
  },
  {
    what: "choosing a new password",
    send: ({ reset }: Drawn) => reset.mutate({ newPassword: password, token: "a-token" }),
  },
  { what: "joining", send: ({ join }: Drawn) => join.mutate({ name: "Ana", password }) },
])("forgets the password once the form for $what is gone", async ({ send }) => {
  vi.stubGlobal("fetch", (_url: unknown, init?: RequestInit) => {
    sent.push(init?.body);
    return Promise.resolve(Response.json({ error: "forbidden" }, { status: 403 }));
  });
  const { client, ...changes } = drawn();
  send(changes);
  const cache = client.getMutationCache();
  await vi.waitUntil(() => cache.getAll()[0]?.state.status === "error");
  expect(sent[0]).toContain(password);
  // As it happens when the form closes.
  for (const change of Object.values(changes)) {
    change.reset();
  }
  await wait(20);
  expect(cache.getAll()).toEqual([]);
});
