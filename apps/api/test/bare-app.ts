import { endpoints } from "@company/shared";
import { z } from "zod";
import { createApp } from "../src/app/http.ts";
import type { AppOptions } from "../src/app/http.ts";

/** Passes for whatever a test needs. Give it all that the code under test reads. */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- whoever calls it says what this passes for
export const standIn = <T>(value: unknown) => z.custom<T>().parse(value);

/** The app without a database behind it, for tests that only look at what is registered. */
export function bareApp(overrides: Partial<AppOptions> = {}) {
  const { app } = createApp({
    ...standIn<AppOptions>({
      baseUrl: "http://runhall.test",
      authSecret: "x".repeat(48),
      encryptionSecret: "x".repeat(48),
      databaseUrl: "postgresql://nobody@127.0.0.1:1/none",
      privateModelOrigins: [],
      testToolOrigins: [],
      harnesses: ["claude", "codex"],
      computers: null,
      mailer: { send: async () => undefined },
      rateLimit: true,
      runner: { version: "0.0.0", program: "", package: "" },
    }),
    ...overrides,
  });
  return app;
}

/**
 * Every address as "METHOD path" with what a request goes through there, in order. "session" is the
 * check that someone is signed in. It is one function for the whole app, and `me` begins with it.
 * Neighbours with the same address are one entry, so one that is registered twice has more layers.
 */
export function registered() {
  const { routes } = bareApp();
  const session = routes.find(({ path }) => path === endpoints.me.path)?.handler;
  const all: Array<{ address: string; layers: Array<"session" | "layer"> }> = [];
  for (const { method, path, handler } of routes) {
    const address = method + " " + path;
    const layer = handler === session ? "session" : "layer";
    const last = all.at(-1);
    if (last?.address === address) {
      last.layers.push(layer);
    } else {
      all.push({ address, layers: [layer] });
    }
  }
  return all;
}
