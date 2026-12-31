// Which values each part of a path accepts, and what the server makes of them. A bad one answers "not
// found" before anything else looks at it. One schema stands for all parts of a kind, so a snapshot of the contract does not show it.
import { randomInt } from "node:crypto";
import { endpoints } from "@company/shared";
import type { Contract } from "@company/shared";
import { expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import type { logFailure } from "../src/platform/failure-log.ts";
import { bareApp, standIn } from "./bare-app.ts";
import { contracts } from "./contracts.ts";

vi.setConfig({ testTimeout: 120_000 });

// Everyone is signed in, and what comes after the path fails, because there is no database.
vi.mock(import("../src/modules/accounts/auth.service.ts"), async (original) => ({
  ...(await original()),
  createAuth: () =>
    standIn({
      api: {},
      getSession: () =>
        Promise.resolve({
          headers: new Headers(),
          response: { user: { id: "u1" }, session: { id: "s1" } },
        }),
    }),
}));
vi.mock(import("../src/platform/failure-log.ts"), async (original) => ({
  ...(await original()),
  logFailure: vi.fn<typeof logFailure>(),
}));

// A body would count before the path, so no endpoint wants one here. Routes keep the schemas that they
// find while they load, so this happens before.
const taken = vi.hoisted((): { params: object | null } => ({ params: null }));
vi.mock(import("@company/shared"), async (original) => {
  const shared = await original();
  const groups: Record<string, Record<string, Contract>> = shared.api;
  for (const contract of Object.values(groups).flatMap((group) => Object.values(group))) {
    const param = contract.param?.transform((params) => {
      taken.params = params;
      return params;
    });
    Object.assign(contract, { json: undefined, param });
  }
  return shared;
});

const ID = "0190a8f0-1234-7abc-8def-0123456789ab";
const GOOD_NUMBERS = new Set(["revision", "position", "number"]);
const VALUES = [
  ID,
  ID.toUpperCase(),
  "00000000-0000-0000-0000-000000000000",
  ID.replaceAll("-", ""),
  ID + " ",
  ID.slice(1),
  "1",
  "999999999",
  "1000000000",
  "0",
  "01",
  "-1",
  "1.5",
  "1e3",
  " 1",
  "create_issue",
  "Ünknown tool",
];

const anObject = z.record(z.string(), z.unknown());

test("what each part of a path accepts, and what comes out", async () => {
  const app = bareApp({ rateLimit: false });
  for (const endpoint of Object.values(endpoints)) {
    Object.assign(endpoint, { input: z.null() });
  }
  // What was read from a path goes only to the services, so this looks where it is put together. If that
  // is done in another way one day, nothing is found and the test fails.
  const putTogether = vi.spyOn(Object, "fromEntries");
  /** What becomes of one part. Null when the server does not know such an address. */
  const read = async (method: string, path: string, name: string) => {
    putTogether.mockClear();
    taken.params = null;
    const response = await app.request(
      "http://runhall.test" + path,
      { method, headers: { origin: "http://runhall.test" } },
      { incoming: { socket: { remoteAddress: "10.0.0." + randomInt(1, 255) } } },
    );
    const params =
      anObject.safeParse(taken.params).data ??
      putTogether.mock.results
        .map(({ value }) => anObject.safeParse(value).data)
        .find((its) => its && name in its);
    expect([method, path, params !== undefined]).toEqual([method, path, response.status !== 404]);
    return params ? String(params[name]) : null;
  };
  /** The parts of paths by what they accept. */
  const kinds = new Map<string, Map<string, number>>();
  for (const [, { method, path }] of contracts) {
    const names = [...path.matchAll(/:(\w+)/gu)].map(([, name = ""]) => name);
    // What fits every kind of part but the one that is looked at.
    const fitting = (name: string) => (GOOD_NUMBERS.has(name) ? "1" : ID);
    for (const name of names) {
      const accepted: Array<string> = [];
      for (const value of VALUES) {
        const address = path.replaceAll(/:(\w+)/gu, (_, its: string) =>
          encodeURIComponent(its === name ? value : fitting(its)),
        );
        // One after the other, because nothing says which request a result belongs to.
        const made = await read(method, address, name);
        if (made !== null) {
          const change = made === value ? "" : " becomes " + JSON.stringify(made);
          accepted.push(JSON.stringify(value) + change);
        }
      }
      const key = accepted.join("\n  ");
      const parts = kinds.get(key) ?? new Map<string, number>();
      parts.set(name, (parts.get(name) ?? 0) + 1);
      kinds.set(key, parts);
    }
  }
  const written = [...kinds].map(([accepted, parts]) => {
    const all = [...parts].toSorted(([one], [other]) => (one < other ? -1 : 1));
    return `${all.map(([name, count]) => `${name} in ${count}`).join(", ")}\n  ${accepted}`;
  });
  const tried = "tried\n  " + VALUES.map((value) => JSON.stringify(value)).join("\n  ");
  await expect([tried, ...written.toSorted(), ""].join("\n\n")).toMatchFileSnapshot(
    "pins/paths.txt",
  );
});
