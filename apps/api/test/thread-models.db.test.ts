import { randomUUID } from "node:crypto";
import { api, modelKey } from "@company/shared";
import type { PickedModel } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { z } from "zod";
import {
  askingHelper,
  connectModels,
  found,
  holdAfter,
  join,
  modelServer,
  outcome,
  person,
  pickModel,
  problem,
  read,
  say,
  stored,
  unrestricted,
  untilBlocked,
  untilRun,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import { MODEL_KEY } from "./model-server.ts";

let owner: Person;
let alex: Person;

beforeAll(async () => {
  [owner, alex] = await Promise.all([person("Owner"), person("Alex")]);
  await work();
});

/** A workspace whose default is `model` on the first endpoint, and Alex in it. */
async function team(model = "researcher") {
  const workspaceId = await found(owner);
  await join(owner, workspaceId, alex);
  await pickModel(owner, workspaceId, model);
  const [first] = (await owner.ask(api.models.readSettings, { workspaceId }, null)).connections;
  return { workspaceId, first: { connectionId: first?.id ?? "", model } };
}

/** A second endpoint, at another path of the scripted server and with a key. */
async function second(workspaceId: string, models = ["researcher"]) {
  const address = modelServer.origin + "/second";
  const input = { name: "Second", address, key: MODEL_KEY, models };
  return { connectionId: await connectModels(owner, workspaceId, input), model: models[0] ?? "" };
}

async function start(asker: Person, workspaceId: string, question: string, model?: PickedModel) {
  const target = { workspaceId, conversationId: randomUUID() };
  await asker.ask(api.conversations.ask, target, {
    ...(await askingHelper(asker, workspaceId, question)),
    ...(model && { model }),
  });
  return target;
}

/** The last request about `question` that an endpoint got, as the model received it. */
function lastSent(question: string, path = "/v1") {
  const { body } =
    modelServer.requests.findLast(
      (request) =>
        request.path.startsWith(path + "/") && JSON.stringify(request.body).includes(question),
    ) ?? {};
  return body === undefined
    ? []
    : z
        .object({ messages: z.array(z.looseObject({ role: z.string(), content: z.unknown() })) })
        .parse(body).messages;
}

const removeModel = (workspaceId: string, { connectionId, model }: PickedModel) =>
  owner.ask(api.models.remove, { workspaceId, connectionId }, { name: model });

describe.concurrent("picking a model", () => {
  it("lets anyone start a thread on each endpoint, and each gets only its own", async () => {
    const { workspaceId, first } = await team();
    const other = await second(workspaceId);
    const threads = [first, other].map(() => ({ workspaceId, conversationId: randomUUID() }));
    const input = await askingHelper(alex, workspaceId, "");
    const responses = [
      await alex.call(api.models.listChoices, { workspaceId }, null),
      ...(await Promise.all(
        [first, other].map((model, index) =>
          alex.call(api.conversations.ask, threads[index] ?? {}, {
            ...input,
            question: `Which endpoint is ${index === 0 ? "first" : "second"} ${workspaceId}`,
            model,
          }),
        ),
      )),
    ];
    const texts = await Promise.all(responses.map((response) => response.text()));
    expect(responses.map(({ status }) => status)).toEqual([200, 200, 200]);
    expect(JSON.parse(texts[0] ?? "")).toEqual({
      endpoints: [
        { id: first.connectionId, name: "Scripted", models: ["researcher"] },
        { id: other.connectionId, name: "Second", models: ["researcher"] },
      ],
      devices: [],
      isWaiting: false,
      default: first,
    });
    for (const text of texts) {
      expect(text).not.toContain(modelServer.origin);
      expect(text).not.toContain(MODEL_KEY);
    }

    for (const thread of threads) {
      await untilRun(alex, thread, "complete");
    }
    const asked = (path: string) =>
      modelServer.requests
        .filter((request) => request.path.startsWith(path + "/chat"))
        .map(({ body }) => JSON.stringify(body))
        .filter((body) => body.includes(workspaceId));
    expect(asked("/v1").length).toBeGreaterThan(0);
    expect(asked("/v1").every((body) => body.includes("is first"))).toBe(true);
    expect(asked("/second").length).toBeGreaterThan(0);
    expect(asked("/second").every((body) => body.includes("is second"))).toBe(true);
  });

  it("starts on the owner's default, and a thread keeps its model when the default changes", async () => {
    const { workspaceId, first } = await team();
    const target = await start(alex, workspaceId, "Default first " + workspaceId);
    await untilRun(alex, target, "complete");
    const other = await second(workspaceId);
    await owner.ask(api.models.setDefault, { workspaceId }, other);

    await say(alex, target, "And again?");
    await expect(untilRun(alex, target, "complete")).resolves.toMatchObject({ model: first });
    expect(lastSent("And again?", "/v1")).not.toEqual([]);
    expect(lastSent("And again?", "/second")).toEqual([]);
  });

  it("refuses a model that is not there, and another workspace's", async () => {
    const { workspaceId } = await team();
    const elsewhere = await team();
    const missing = [{ connectionId: randomUUID(), model: "researcher" }, { ...elsewhere.first }];
    for (const model of missing) {
      const target = { workspaceId, conversationId: randomUUID() };
      await expect(
        outcome(
          alex.call(api.conversations.ask, target, {
            ...(await askingHelper(alex, workspaceId, "Here?")),
            model,
          }),
        ),
      ).resolves.toEqual(problem(409, "model_removed"));
    }
    await expect(
      outcome(owner.call(api.models.listChoices, { workspaceId: randomUUID() }, null)),
    ).resolves.toEqual(problem(404, "not_found"));
    expect((await stored(workspaceId)).conversations).toEqual([]);
  });

  it("saves no thread when its model goes while the question is on its way", async () => {
    const { workspaceId, first } = await team();
    const target = { workspaceId, conversationId: randomUUID() };
    const input = await askingHelper(alex, workspaceId, "Gone?");
    let asking: Promise<unknown> = Promise.resolve();
    await unrestricted(async (tx) => {
      await tx.$queryRaw`SELECT id FROM workspace WHERE id = ${workspaceId}::uuid FOR UPDATE`;
      asking = outcome(alex.call(api.conversations.ask, target, { ...input, model: first }));
      await untilBlocked(tx);
      await tx.model.deleteMany({ where: { workspaceId } });
    });
    await expect(asking).resolves.toEqual(problem(409, "model_removed"));
    expect((await stored(workspaceId)).conversations).toEqual([]);
  });
});

describe.concurrent("a thread whose model was removed", () => {
  it("asks for a model, and goes on with the new one without the old one's reasoning", async () => {
    const { workspaceId, first } = await team("thinks");
    const question = "What do you think " + workspaceId;
    const target = await start(alex, workspaceId, question);
    await untilRun(alex, target, "complete");
    await removeModel(workspaceId, first);
    await expect(read(alex, target)).resolves.toMatchObject({ model: null });

    const followUp = { files: [], skills: [], id: randomUUID(), text: "And now?" };
    await expect(outcome(alex.call(api.conversations.say, target, followUp))).resolves.toEqual(
      problem(409, "model_removed"),
    );
    const other = await second(workspaceId);
    await alex.ask(api.conversations.say, target, { ...followUp, model: other });
    await expect(untilRun(alex, target, "complete")).resolves.toMatchObject({ model: other });

    const sent = JSON.stringify(lastSent(question, "/second"));
    expect(sent).toContain("And now?");
    expect(sent).toContain("search_pages");
    expect(sent).toContain("Thought it through.");
    expect(sent).not.toMatch(/reasoning|Thought about|signed-/u);
  });

  it("refuses a model other than the one a teammate's window picked first", async () => {
    const { workspaceId, first } = await team();
    const target = await start(alex, workspaceId, "Which one " + workspaceId);
    await untilRun(alex, target, "complete");
    const other = await second(workspaceId, ["researcher", "works"]);
    await removeModel(workspaceId, first);
    const input = { files: [], skills: [], id: randomUUID(), text: "Go on", model: other };
    await alex.ask(api.conversations.say, target, input);
    await alex.ask(api.conversations.say, target, input);

    const elsewhere = {
      files: [],
      skills: [],
      id: randomUUID(),
      text: "Go on",
      model: { ...other, model: "works" },
    };
    await untilRun(alex, target, "complete");
    await expect(outcome(alex.call(api.conversations.say, target, elsewhere))).resolves.toEqual(
      problem(409, "changed_elsewhere"),
    );
    const { log } = await stored(workspaceId);
    expect(log.filter(({ kind }) => kind === "question")).toHaveLength(2);
  });

  it("takes one of two picks that arrive together, and says so to the other", async () => {
    const { workspaceId, first } = await team();
    const target = await start(alex, workspaceId, "Who picks " + workspaceId);
    await untilRun(alex, target, "complete");
    await removeModel(workspaceId, first);
    const picks = [
      await second(workspaceId, ["steps-1-every-300"]),
      await second(workspaceId, ["steps-1-every-300"]),
    ];
    const answers = await Promise.all(
      picks.map((model, index) =>
        outcome(
          alex.call(api.conversations.say, target, {
            files: [],
            skills: [],
            id: randomUUID(),
            text: `Window ${index}`,
            model,
          }),
        ),
      ),
    );
    expect(answers).toContainEqual(problem(409, "changed_elsewhere"));
    expect(answers.filter(([status]) => status === 200)).toHaveLength(1);
    const { model, events } = await untilRun(alex, target, "complete");
    const winner = picks.findIndex(
      (picked) => model !== null && modelKey(picked) === modelKey(model),
    );
    expect(events.flatMap((event) => ("text" in event ? [event.text] : []))).toContain(
      `Window ${winner}`,
    );
    expect(JSON.stringify(events)).not.toContain(`Window ${1 - winner}`);
  });

  it("pauses a run at work, and Continue goes on with a newly picked model", async () => {
    const { workspaceId, first } = await team("steps-2");
    const question = "How long " + workspaceId;
    const held = holdAfter(question, "step 1");
    const target = await start(alex, workspaceId, question);
    await held.entered;
    await removeModel(workspaceId, first);
    held.release();
    await expect(untilRun(alex, target, "paused")).resolves.toMatchObject({
      model: null,
      run: { reason: "model_removed" },
    });

    await expect(
      outcome(
        alex.call(api.conversations.say, target, {
          files: [],
          skills: [],
          id: randomUUID(),
          text: null,
        }),
      ),
    ).resolves.toEqual(problem(409, "model_removed"));
    const other = await second(workspaceId, ["steps-2"]);
    await alex.ask(api.conversations.say, target, {
      files: [],
      skills: [],
      id: randomUUID(),
      text: null,
      model: other,
    });
    await expect(untilRun(alex, target, "complete")).resolves.toMatchObject({ model: other });
  });
});

describe.concurrent("reasoning", () => {
  it("goes back to the model until its answer is done, and not with the next question", async () => {
    const { workspaceId } = await team("thinks");
    const question = "Think it over " + workspaceId;
    const target: Target = await start(alex, workspaceId, question);
    await untilRun(alex, target, "complete");
    const within = lastSent(question);
    expect(within.at(-2)).toMatchObject({
      role: "assistant",
      reasoning_content: "Thought about searching.",
      tool_calls: [{ extra_content: { google: { thought_signature: expect.any(String) } } }],
    });

    await say(alex, target, "Think again");
    await untilRun(alex, target, "complete");
    const next = lastSent("Think again");
    expect(next.filter(({ role }) => role === "assistant")).toHaveLength(3);
    const earlier = next.slice(
      0,
      next.findIndex(({ content }) => content === "Think again"),
    );
    expect(JSON.stringify(earlier)).toContain("Thought it through.");
    expect(JSON.stringify(earlier)).not.toMatch(/reasoning|Thought about|signed-/u);
    expect(next.at(-2)).toMatchObject({ reasoning_content: "Thought about searching." });
  });
});
