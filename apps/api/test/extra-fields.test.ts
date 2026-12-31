import { expect, test } from "vite-plus/test";
import { z } from "zod";
import { contractOf, expectNoExtraFields, extraFields } from "./extra-fields.ts";

const response = z.object({
  id: z.string(),
  people: z.array(z.object({ name: z.string() })),
  counts: z.record(z.string(), z.number()),
});
const endpoint = { method: "GET", path: "/api/things", response } as const;
const good = { id: "1", people: [{ name: "Mira" }], counts: { any: 1 } };

test("finds a field that the contract does not name, wherever it is", () => {
  const raw = { ...good, secret: "x", people: [{ name: "Mira" }, { name: "Ana", email: "a" }] };
  expect(extraFields(raw, response.parse(raw))).toEqual([
    ".people[].email: string",
    ".secret: string",
  ]);
});

test("fails for such an answer and lets every other one pass", async () => {
  await expect(
    expectNoExtraFields(endpoint, Response.json({ ...good, secret: "x" })),
  ).rejects.toThrow("GET /api/things .secret: string");
  await expect(
    expectNoExtraFields(endpoint, Response.json({ ...good, secret: "x" }, { status: 201 })),
  ).rejects.toThrow(".secret");
  await expect(expectNoExtraFields(endpoint, Response.json({ id: 1 }))).rejects.toThrow();
  await expect(expectNoExtraFields(endpoint, Response.json(good))).resolves.toBeUndefined();
  await expect(
    expectNoExtraFields(endpoint, Response.json({ error: "forbidden" }, { status: 403 })),
  ).resolves.toBeUndefined();
});

const pathOf = (method: string, address: string) => contractOf(method, address)?.path;

test("finds the contract of an address", () => {
  expect(pathOf("GET", "/api/workspaces/w/issues/7?from=1")).toBe(
    "/api/workspaces/:workspaceId/issues/:number",
  );
  expect(pathOf("GET", "/api/workspaces/w/issues/trash")).toBe(
    "/api/workspaces/:workspaceId/issues/trash",
  );
  expect(pathOf("POST", "/api/auth/sign-in/email")).toBeUndefined();
});
