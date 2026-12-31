import { api } from "@company/shared";
import type { Contract } from "@company/shared";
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

/** Hono leaves what a handler is made with on the handler. */
const madeWith = z.custom<{ validations: Contract }>(
  (handler) => typeof handler === "function" && "validations" in handler,
);

/**
 * Every address as "METHOD path" with what a request goes through there, in order. "session" is the
 * check that someone is signed in. It is one function for the whole app, and `me` begins with it.
 * Neighbours with the same address are one entry, so one that is registered twice has more layers.
 */
export function registered() {
  const { routes } = bareApp();
  const session = routes.find(({ path }) => path === api.accounts.me.path)?.handler;
  const all: Array<{
    address: string;
    layers: Array<"session" | "layer">;
    /** The address in the contract that it is made with. */
    contract: string | null;
  }> = [];
  for (const { method, path, handler } of routes) {
    const address = method + " " + path;
    const layer = handler === session ? "session" : "layer";
    const made = madeWith.safeParse(handler).data?.validations;
    const contract = made ? made.method + " " + made.path : null;
    const last = all.at(-1);
    if (last?.address === address) {
      last.layers.push(layer);
      last.contract ??= contract;
    } else {
      all.push({ address, layers: [layer], contract });
    }
  }
  return all;
}

const partsOf = (address: string) => address.slice(address.indexOf(" ") + 1).split("/");
/** Whether one request can fit both. */
function overlap(one: string, other: string) {
  const [first, second] = [partsOf(one), partsOf(other)];
  return (
    one.split(" ", 1)[0] === other.split(" ", 1)[0] &&
    first.length === second.length &&
    first.every((part, index) => {
      const its = second[index] ?? "";
      return part === its || part.startsWith(":") || its.startsWith(":");
    })
  );
}

/** Each pair that one request can fit, in the order of the routes. The first one answers. */
export const overlapping = (addresses: Array<string>) =>
  addresses.flatMap((first, index) =>
    addresses
      .slice(index + 1)
      .flatMap((later): Array<[string, string]> => (overlap(first, later) ? [[first, later]] : [])),
  );

/** Whether `one` has a word at each place where `other` has one, and is not the same. */
const isMoreExact = (one: string, other: string) =>
  one !== other &&
  partsOf(other).every((part, index) => part.startsWith(":") || partsOf(one)[index] === part);

/** Each pair where the first one takes requests that are meant for the second one. */
export const inWrongOrder = (addresses: Array<string>) =>
  overlapping(addresses).filter(([first, later]) => !isMoreExact(first, later));
