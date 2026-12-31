import { expect, test } from "vite-plus/test";
import { api } from "../src/index.ts";
import type { Contract } from "../src/index.ts";

const groups: Record<string, Record<string, Contract>> = api;
const all = Object.values(groups).flatMap((group) => Object.values(group));

test("a contract has a schema for each name in its path and for no other", () => {
  const named = all.map(({ path, param }) => [path, Object.keys(param?.shape ?? {})]);
  const inPath = all.map(({ path }) => [path, path.match(/(?<=:)\w+/gu) ?? []]);
  expect(named).toEqual(inPath);
});

test("a body with nothing in it fits no contract", () => {
  // Hono reads a body that is no JSON as an empty object.
  expect(all.filter(({ json }) => json?.safeParse({}).success)).toEqual([]);
});
