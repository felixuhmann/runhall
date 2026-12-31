import { api, countingNumber, uuid } from "@company/shared";
import type { Contract } from "@company/shared";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import { defineHandler, defineOpenHandler } from "../src/app/handler.ts";
import type { AppEnv } from "../src/app/handler.ts";
import { logFailure } from "../src/platform/failure-log.ts";
import { checkAnswer, isWrongAnswer } from "../src/platform/http/answer.ts";
import { onError } from "../src/platform/http/errors.ts";
import { standIn } from "./bare-app.ts";

vi.mock(import("../src/platform/failure-log.ts"), { spy: true });

const contract = {
  method: "POST",
  path: "/api/things/:thingId/parts/:number",
  param: z.object({ thingId: uuid, number: countingNumber }),
  json: z.object({ name: z.string() }),
  response: z.object({ name: z.string(), number: z.number() }),
} as const satisfies Contract;

const app = new Hono<AppEnv>();
app.onError(onError);
app.post(
  contract.path,
  defineOpenHandler(contract)((_, { param, json }) => {
    const answer = { name: json.name, number: param.number, secret: "x" };
    // What a query can bring in spite of its type.
    return json.name === "broken" ? { ...answer, number: Number.NaN } : answer;
  }),
);

const ID = "0190a8f0-1234-7abc-8def-0123456789ab";
async function send(path: string, body: string, type = "application/json") {
  const headers = { "content-type": type };
  const response = await app.request("/api/things/" + path, { method: "POST", headers, body });
  return [response.status, await response.text()];
}
const good = JSON.stringify({ name: "Wheel" });
const refused = (status: number, error: string) => [status, JSON.stringify({ error })];

const takesText = (text: string) => (text ? null : null);

describe("a handler", () => {
  it("gets what the contract makes of a request and answers with nothing beyond it", async () => {
    await expect(send(`${ID}/parts/7`, good)).resolves.toEqual([
      200,
      JSON.stringify({ name: "Wheel", number: 7 }),
    ]);
  });

  it("does not run for an address or a body that does not fit", async () => {
    await expect(send(`${ID}/parts/0`, good)).resolves.toEqual(refused(404, "not_found"));
    await expect(send(`${ID}/parts/7`, "{}")).resolves.toEqual(refused(400, "invalid"));
    await expect(send(`${ID}/parts/7`, "{")).resolves.toEqual(refused(400, "invalid"));
    await expect(send(`${ID}/parts/7`, good, "text/plain")).resolves.toEqual(
      refused(400, "invalid"),
    );
    // The body counts before the address.
    await expect(send(`${ID}/parts/0`, "{}")).resolves.toEqual(refused(400, "invalid"));
    expect(logFailure).not.toHaveBeenCalled();
  });

  it("does not let a wrong answer out", async () => {
    await expect(send(`${ID}/parts/7`, JSON.stringify({ name: "broken" }))).resolves.toEqual([
      500,
      "",
    ]);
  });

  it("logs where an answer is wrong and never what was in it", async () => {
    vi.mocked(logFailure).mockRestore();
    const printed = vi.spyOn(console, "error").mockReturnValue();
    const secret = "Mira earns 7000";
    const schema = z.object({
      people: z.array(z.object({ name: z.literal(["a", "b"]), age: z.number() })),
      notes: z.record(z.string(), z.number()),
      kind: z.union([z.string().max(3), z.number()]),
    });
    const wrong = {
      people: [{ name: secret, age: secret }, { name: secret }],
      notes: { [secret]: secret },
      kind: secret,
    };
    const route = { method: "GET", path: "/api/wrong", response: schema } as const;
    const own = new Hono<AppEnv>().get(route.path, defineOpenHandler(route)(standIn(() => wrong)));
    const response = await own.onError(onError).request(route.path);
    expect([response.status, await response.text()]).toEqual([500, ""]);
    expect(printed.mock.calls[0]?.[0]).toBe(
      "GET /api/wrong failed. The answer is wrong at people[].name invalid_value, " +
        "people[].age invalid_type, notes.* invalid_type, kind too_big",
    );
    expect(JSON.stringify(printed.mock.calls)).not.toContain("Mira");
    printed.mockRestore();
  });

  it("never names the key of a record, also when a field has the same name", () => {
    const review = z.object({ review: z.number(), names: z.record(z.string(), z.number()) });
    const schema = z.object({
      review,
      names: z.record(z.string(), review),
      either: z.array(z.union([review, z.null()])),
      mixed: z.intersection(review.partial(), z.record(z.string(), z.number())),
    });
    const wrong = { review: "x", names: { review: "x" } };
    const answer = { review: wrong, names: { review: wrong }, either: [], mixed: { review: "x" } };
    const placesIn = (given: unknown) => {
      try {
        checkAnswer(schema, given);
        return [];
      } catch (error) {
        return isWrongAnswer(error) ? error.places : [];
      }
    };
    expect(placesIn(answer)).toEqual([
      "review.review invalid_type",
      "review.names.* invalid_type",
      "names.*.review invalid_type",
      "names.*.names.* invalid_type",
      "mixed.* invalid_type",
    ]);
  });

  it("does not compile when it disagrees with its contract", () => {
    const { issues, labels, files } = api;
    const label = { id: ID, name: "Bug", color: "red" };
    const wrong = [
      // @ts-expect-error -- the path has no such name
      defineHandler(labels.delete)((_, { param }) => (param.number ? null : null)),
      // @ts-expect-error -- it takes no body
      defineHandler(issues.read)((_, { json }) => Promise.reject(new Error(String(json)))),
      // @ts-expect-error -- the body has no such field
      defineHandler(labels.rename)((_, { json }) => Promise.reject(new Error(json.title))),
      // @ts-expect-error -- the number of an issue is a number and no text
      defineHandler(issues.trash)((_, { param }) => takesText(param.number)),
      // @ts-expect-error -- it answers with a list
      defineHandler(labels.list)(() => null),
      // @ts-expect-error -- a label has more than that
      defineHandler(labels.create)(() => ({ id: label.id })),
      // @ts-expect-error -- it answers with bytes, so it has to say how
      defineHandler(files.download)(() => label),
      // @ts-expect-error -- its answer would go out unchecked
      defineHandler(labels.list)((c) => c.json([label])),
    ];
    expect(wrong).toHaveLength(8);
  });
});
