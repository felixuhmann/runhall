import { expect, test } from "vite-plus/test";
import { inWrongOrder, overlapping, registered } from "./bare-app.ts";
import { contracts } from "./contracts.ts";

/** What the server has without an entry in the contract, and why. */
const WITHOUT_CONTRACT = {
  "ALL /*": "Sets what every route needs and limits the size of a request.",
  "GET /api/auth/*": "Better Auth answers it.",
  "POST /api/auth/*": "Better Auth answers it.",
  "GET /api/tool-oauth/callback":
    "Another service sends people here after they signed in to a tool. It sends them on.",
  "ALL /api/device-requests": "Limits how often a computer can ask to be connected.",
  "GET /api/runner/:file": "A computer downloads its program here. It is no JSON.",
};
const withoutContract = Object.keys(WITHOUT_CONTRACT);

/** Open to someone who is not signed in. A computer shows its key instead. */
const WITHOUT_SESSION = [
  "GET /api/health",
  "GET /api/sign-ups",
  "POST /api/join/preview",
  "POST /api/join/sign-up",
  "POST /api/device-requests",
  "GET /api/device/state",
  "GET /api/device/connection",
];

/** Still made by `app/routes.ts`, from the old form of a contract. */
const OLD_FORM = new Set([
  "agentRoutines",
  "changeRoutine",
  "inbox",
  "readRoutineNews",
  "restoreRoutine",
  "routine",
  "routineHistory",
  "routines",
  "startRoutine",
  "trashRoutine",
  "trashedRoutines",
]);

const contract = contracts.map(([, { method, path }]) => method + " " + path);
const moved = contract.filter((_, index) => !OLD_FORM.has(contracts[index]?.[0] ?? ""));
const routes = registered();
const addresses = routes.map(({ address }) => address);

test("every endpoint of the contract is registered once", () => {
  const counts = contract.map((line) => [line, addresses.filter((it) => it === line).length]);
  expect(counts.filter(([, count]) => count !== 1)).toEqual([]);
  expect(new Set(contract).size).toBe(contract.length);
});

test("nothing is registered without a contract, except what is named here", () => {
  expect(addresses.filter((address) => !contract.includes(address)).toSorted()).toEqual(
    withoutContract.toSorted(),
  );
});

test("a route is made with the contract of its own address", () => {
  // Null for one that was made without `defineHandler`. Nothing checks its requests and answers.
  const madeWith = new Map(routes.map(({ address, contract }) => [address, contract]));
  expect(moved).toHaveLength(contract.length - OLD_FORM.size);
  expect(moved.map((address) => [address, madeWith.get(address)])).toEqual(
    moved.map((address) => [address, address]),
  );
});

test("every endpoint asks for a session once and before anything else, except what is named here", () => {
  const others = routes.filter(
    ({ layers }) => layers[0] !== "session" || layers.lastIndexOf("session") > 0,
  );
  expect(others.map(({ address }) => address).toSorted()).toEqual(
    [...withoutContract, ...WITHOUT_SESSION].toSorted(),
  );
  // One that is registered twice in a row would only have more layers.
  expect(others.filter(({ layers }) => layers.length !== 1)).toEqual([]);
});

test("of two routes that fit one address, the more exact one comes first", () => {
  expect(inWrongOrder(addresses)).toEqual([]);
  // Any pair that is turned around is found.
  const pairs = overlapping(addresses);
  expect(pairs.length).toBeGreaterThan(0);
  for (const [first, later] of pairs) {
    const turned = addresses.map((it) => (it === first ? later : it === later ? first : it));
    expect(inWrongOrder(turned)).toContainEqual([later, first]);
  }
  // Nor can two pass where neither is the more exact one.
  expect(inWrongOrder(["GET /a/:x/c", "GET /a/b/:y"])).toHaveLength(1);
});
