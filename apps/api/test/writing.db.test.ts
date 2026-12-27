import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { serve } from "@hono/node-server";
import { endpoints } from "@company/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import {
  holdAnswer,
  addPage,
  env,
  found,
  join,
  outcome,
  PASSWORD,
  person,
  pickModel,
  problem,
  requestsAbout,
  refusedBy,
  refusedFor,
  setBudget,
  setPersonBudget,
  startApp,
  stored,
} from "./harness.ts";
import type { Person } from "./harness.ts";

let owner: Person;
let member: Person;

beforeAll(async () => {
  [owner, member] = await Promise.all([person("Owner"), person("Member")]);
});

async function pageWith(model: string | null) {
  const workspaceId = await found(owner);
  await join(owner, workspaceId, member);
  if (model) {
    await pickModel(owner, workspaceId, model);
  }
  const { id: pageId } = await addPage(owner, workspaceId);
  return { workspaceId, pageId };
}
type Place = Awaited<ReturnType<typeof pageWith>>;

const usedIn = async ({ workspaceId }: Place) =>
  (await owner.ask(endpoints.modelSettings, { workspaceId }, null)).connections[0]?.used;

const complete = (place: Place, before: string) =>
  member.ask(endpoints.completeText, place, { before, after: "" });
const rewrite = (place: Place, text: string) =>
  outcome(member.call(endpoints.rewriteText, place, { text, instruction: "Make it shorter" }));

describe.concurrent("writing with the default model", () => {
  it("suggests how a text goes on and counts what it used", async () => {
    const place = await pageWith("writer");
    const before = await stored(place.workspaceId);
    await expect(complete(place, "The launch moved")).resolves.toEqual({
      text: " because the supplier was late.\n",
    });
    await expect(usedIn(place)).resolves.toEqual({ usd: 0.000125, tokens: 25 });
    const { pages, usage } = await stored(place.workspaceId);
    expect(pages).toEqual(before.pages);
    expect(usage).toMatchObject([{ personId: member.id, agentId: null }]);
  });

  it("rewrites a passage and counts what it used", async () => {
    const place = await pageWith("writer");
    await expect(rewrite(place, "A **very** very late\n\n- launch")).resolves.toEqual([
      200,
      JSON.stringify({ text: "A **very** late\n\n- launch" }),
    ]);
    await expect(usedIn(place)).resolves.toEqual({ usd: 0.000125, tokens: 25 });
    const { usage } = await stored(place.workspaceId);
    expect(usage).toMatchObject([{ personId: member.id, agentId: null }]);
  });

  it("says why it cannot rewrite, and suggests nothing", async () => {
    const place = await pageWith(null);
    await expect(rewrite(place, "Late")).resolves.toEqual(problem(409, "no_model"));
    await expect(complete(place, "Late")).resolves.toEqual({ text: "" });

    await pickModel(owner, place.workspaceId, "writer");
    await setBudget(owner, place.workspaceId, { unit: "usd", amount: 0.0001 });
    await complete(place, "Late");
    const question = "Late " + randomUUID();
    await expect(rewrite(place, question)).resolves.toEqual(refusedBy());
    await expect(complete(place, question)).resolves.toEqual({ text: "" });
    expect(requestsAbout(question)).toHaveLength(0);
  });

  it("stops for a writer whose own budget is used up, and for nobody else", async () => {
    const place = await pageWith("writer");
    await setPersonBudget(owner, place.workspaceId, member, { unit: "usd", amount: 0.0001 });
    await complete(place, "Late");
    const question = "Late " + randomUUID();
    await expect(rewrite(place, question)).resolves.toEqual(refusedFor(member));
    await expect(complete(place, question)).resolves.toEqual({ text: "" });
    expect(requestsAbout(question)).toHaveLength(0);
    await owner.ask(endpoints.rewriteText, place, { text: question, instruction: "Shorter" });
  });

  it.each(["says-nothing", "ends-with-length", "refuses-401"])(
    "handles a model that %s",
    async (model) => {
      const place = await pageWith(model);
      await expect(rewrite(place, "Late")).resolves.toEqual(problem(502, "model_failed"));
      await expect(complete(place, "Late")).resolves.toEqual({ text: "" });
    },
  );

  it("is closed to people who cannot open the page", async () => {
    const place = await pageWith("writer");
    await owner.ask(endpoints.setPageAccess, place, {
      access: { kind: "selected", readerIds: [owner.id], roleIds: [] },
      base: { kind: "everyone" },
    });
    const question = "Late " + randomUUID();
    const missing = problem(404, "not_found");
    await expect(rewrite(place, question)).resolves.toEqual(missing);
    await expect(
      outcome(member.call(endpoints.completeText, place, { before: question, after: "" })),
    ).resolves.toEqual(missing);
    expect(requestsAbout(question)).toHaveLength(0);
  });
});

it("ends the model's work when the writer hangs up", async () => {
  const { workspaceId, pageId } = await pageWith("writer");
  const server = serve({ fetch: startApp().fetch, port: 0, hostname: "127.0.0.1" });
  afterAll(() => server.close());
  await once(server, "listening");
  const { port } = z.object({ port: z.int() }).parse(server.address());
  const post = (path: string, body: object, cookie = "", signal: AbortSignal | null = null) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: env.BASE_URL, cookie },
      body: JSON.stringify(body),
      signal,
    });
  const { headers } = await post("/api/auth/sign-in/email", {
    email: member.email,
    password: PASSWORD,
  });
  const cookie = headers
    .getSetCookie()
    .map((each) => each.split(";")[0])
    .join("; ");

  const question = "Late " + randomUUID();
  holdAnswer(question);
  const hangUp = new AbortController();
  const answer = post(
    `/api/workspaces/${workspaceId}/pages/${pageId}/complete`,
    { before: question, after: "" },
    cookie,
    hangUp.signal,
  );
  await vi.waitFor(() => {
    expect(requestsAbout(question)).toHaveLength(1);
  });
  hangUp.abort();
  await expect(answer).rejects.toThrow("aborted");
  await vi.waitFor(() => {
    expect(requestsAbout(question)[0]?.isCancelled).toBe(true);
  });
});
