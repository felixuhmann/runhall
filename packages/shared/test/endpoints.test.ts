import { expect, test } from "vite-plus/test";
import { z } from "zod";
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

/** How a schema changes what it reads. */
const CHANGING = new Set(["transform", "pipe", "default", "prefault", "catch"]);

test("an answer reads the same again, because the API and the web app both read it", () => {
  const changes = new Set<string>();
  const again: Array<[unknown, unknown]> = [];
  for (const schema of all.flatMap(({ response, event }) => response ?? event ?? [])) {
    z.toJSONSchema(schema, {
      unrepresentable: "any",
      // It comes by every schema in this one.
      override: ({ zodSchema }) => {
        const { def } = zodSchema._zod;
        if (CHANGING.has(def.type) || ("coerce" in def && def.coerce)) {
          changes.add(def.type);
        }
        for (const check of def.checks ?? []) {
          const overwrite = z.instanceof(z.core.$ZodCheckOverwrite).safeParse(check).data;
          if (overwrite) {
            changes.add("format" in def ? `${def.type} ${String(def.format)}` : def.type);
            const { tx } = overwrite._zod.def;
            const once = tx(def.type === "array" ? ["b", "a", "b"] : " Two Words ");
            again.push([tx(once), once]);
          }
        }
      },
    });
  }
  // Zod itself takes the spaces around an address of a page away. Beyond that: an ID in small
  // letters, a name of a model without spaces around it, and IDs that stand there once.
  expect([...changes].toSorted()).toEqual(["array", "string", "string uuid"]);
  expect(again.map(([twice]) => twice)).toEqual(again.map(([, once]) => once));
});
