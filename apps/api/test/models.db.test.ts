import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { createServer as createSocketServer } from "node:net";
import type { Server } from "node:net";
import type { Transaction } from "@company/db";
import { endpoints } from "@company/shared";
import type { ModelFailure } from "@company/shared";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import {
  connectModels,
  found,
  join,
  modelServer,
  outcome,
  person,
  problem,
  startApp,
  stored,
  unrestricted,
  untilBlocked,
} from "./harness.ts";
import type { Person } from "./harness.ts";
import { MODEL_KEY, startModelServer } from "./model-server.ts";

const works = [{ name: "works", contextWindow: null }];
const NO_BUDGET = { budget: null, used: { usd: 0, tokens: 0 } };
const needsKey = [{ name: "needs-key", contextWindow: null }];

let owner: Person;
let admin: Person;
let outsider: Person;

beforeAll(async () => {
  [owner, admin, outsider] = await Promise.all([
    person("Owner"),
    person("Admin"),
    person("Outsider"),
  ]);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const list = (reader: Person, workspaceId: string) =>
  reader.ask(endpoints.modelSettings, { workspaceId }, null);

type SaveInput = z.input<typeof endpoints.saveConnection.input>;

const save = (
  actor: Person,
  params: { workspaceId: string; connectionId: string },
  input: Partial<SaveInput> = {},
) =>
  actor.call(endpoints.saveConnection, params, {
    name: "Scripted",
    address: modelServer.address,
    key: null,
    models: works,
    ...input,
  });

const failed = (...failures: Array<ModelFailure>) => [
  200,
  JSON.stringify({ saved: false, failures }),
];

async function listening(server: Server) {
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  afterAll(() => {
    server.close();
  });
  return z.object({ port: z.int() }).parse(server.address()).port;
}

async function printed(work: () => Promise<void>) {
  const spies = [
    ...(["debug", "error", "info", "log", "warn"] as const).map((name) => vi.spyOn(console, name)),
    vi.spyOn(process, "emitWarning"),
    vi.spyOn(process.stdout, "write"),
    vi.spyOn(process.stderr, "write"),
  ];
  await work();
  return spies.flatMap((spy) => spy.mock.calls);
}

describe("connecting models", () => {
  it("tests two connections, keeps them and picks one for Ask", async () => {
    const workspaceId = await found(owner);
    const open = await connectModels(owner, workspaceId, { name: "Local" });
    const keyed = await connectModels(owner, workspaceId, {
      name: "Hosted",
      address: modelServer.address + "/",
      key: MODEL_KEY,
      models: [...needsKey, { name: "works", contextWindow: 8000 }],
    });
    const connections = [
      {
        id: open,
        name: "Local",
        address: modelServer.address,
        hasKey: false,
        models: [{ name: "works", contextWindow: 32_000, reportsCost: true }],
      },
      {
        id: keyed,
        name: "Hosted",
        address: modelServer.address,
        hasKey: true,
        models: [
          { name: "needs-key", contextWindow: 16_000, reportsCost: true },
          { name: "works", contextWindow: 8000, reportsCost: true },
        ],
      },
    ];
    await expect(list(owner, workspaceId)).resolves.toEqual({
      connections,
      ask: null,
      ...NO_BUDGET,
    });

    const ask = { connectionId: keyed, model: "needs-key" };
    await owner.ask(endpoints.setAskModel, { workspaceId }, ask);
    await expect(list(owner, workspaceId)).resolves.toEqual({ connections, ask, ...NO_BUDGET });
  });

  it("works in a private workspace", async () => {
    const workspaceId = await found(owner, "private");
    await connectModels(owner, workspaceId);
    expect((await list(owner, workspaceId)).connections).toHaveLength(1);
  });

  it("asks for a streamed answer that uses the result of a tool", async () => {
    const workspaceId = await found(owner);
    const before = modelServer.requests.length;
    await connectModels(owner, workspaceId, { models: [{ name: "works", contextWindow: 1 }] });
    expect(modelServer.requests.slice(before)).toMatchObject([
      { body: { stream: true, stream_options: { include_usage: true }, tool_choice: "auto" } },
      { body: { stream: true, messages: [{}, {}, { role: "tool" }] } },
    ]);
  });

  it("does not need the endpoint to list its models", async () => {
    const workspaceId = await found(owner);
    await connectModels(owner, workspaceId, { address: modelServer.unlisted });
    const { connections } = await list(owner, workspaceId);
    expect(connections[0]?.models).toEqual([
      { name: "works", contextWindow: null, reportsCost: true },
    ]);
  });

  it("ends in the same state when the request is repeated", async () => {
    const workspaceId = await found(owner);
    const connectionId = await connectModels(owner, workspaceId, { key: MODEL_KEY });
    const before = await list(owner, workspaceId);
    await connectModels(owner, workspaceId, { connectionId, key: MODEL_KEY });
    await expect(list(owner, workspaceId)).resolves.toEqual(before);
  });

  it("answers the same twice when a new connection is sent twice at once", async () => {
    const params = { workspaceId: await found(owner), connectionId: randomUUID() };
    const [first, second] = await Promise.all([
      outcome(save(owner, params)),
      outcome(save(owner, params)),
    ]);
    expect(first[0]).toBe(200);
    expect(second).toEqual(first);
  });

  it("stops at ten connections, and still changes the ones there are", async () => {
    const workspaceId = await found(owner);
    const ids = Array.from({ length: 10 }, () => randomUUID());
    await Promise.all(
      ids.map((connectionId) => connectModels(owner, workspaceId, { connectionId })),
    );
    await expect(
      outcome(save(owner, { workspaceId, connectionId: randomUUID() })),
    ).resolves.toEqual(problem(409, "connections_full"));
    await connectModels(owner, workspaceId, { connectionId: ids[0]!, name: "Renamed" });
  });

  it("stops at ten connections when more are saved at once", async () => {
    const workspaceId = await found(owner);
    const answers = await Promise.all(
      Array.from({ length: 12 }, () =>
        outcome(save(owner, { workspaceId, connectionId: randomUUID() })),
      ),
    );
    const refused = problem(409, "connections_full");
    expect(answers.filter(([status]) => status !== 200)).toEqual([refused, refused]);
    expect((await stored(workspaceId)).connections).toHaveLength(10);
  });
});

describe("changing a connection", () => {
  it("keeps the picked model while it stays, and clears it when it goes", async () => {
    const workspaceId = await found(owner);
    const connectionId = await connectModels(owner, workspaceId);
    const ask = { connectionId, model: "works" };
    await owner.ask(endpoints.setAskModel, { workspaceId }, ask);

    const both = [...works, ...needsKey];
    await connectModels(owner, workspaceId, { connectionId, key: MODEL_KEY, models: both });
    expect((await list(owner, workspaceId)).ask).toEqual(ask);
    await connectModels(owner, workspaceId, { connectionId, models: needsKey });
    expect((await list(owner, workspaceId)).ask).toBeNull();

    await owner.ask(endpoints.setAskModel, { workspaceId }, { connectionId, model: "needs-key" });
    await owner.ask(endpoints.removeConnection, { workspaceId, connectionId }, null);
    await expect(list(owner, workspaceId)).resolves.toEqual({
      connections: [],
      ask: null,
      ...NO_BUDGET,
    });
  });

  it("picks only a model of this workspace", async () => {
    const [workspaceId, elsewhere] = [await found(owner), await found(owner)];
    const connectionId = await connectModels(owner, workspaceId);
    const foreign = await connectModels(owner, elsewhere);
    for (const ask of [
      { connectionId, model: "fails" },
      { connectionId: foreign, model: "works" },
    ]) {
      await expect(
        outcome(owner.call(endpoints.setAskModel, { workspaceId }, ask)),
      ).resolves.toEqual(problem(404, "not_found"));
    }
  });

  it("keeps the stored key when none is given", async () => {
    const workspaceId = await found(owner);
    const connectionId = await connectModels(owner, workspaceId, {
      key: MODEL_KEY,
      models: needsKey,
    });
    await connectModels(owner, workspaceId, { connectionId, name: "Renamed", models: needsKey });
    expect((await list(owner, workspaceId)).connections).toMatchObject([
      { name: "Renamed", hasKey: true },
    ]);
  });

  it("needs the key again for another address", async () => {
    const workspaceId = await found(owner);
    const connectionId = await connectModels(owner, workspaceId, { key: MODEL_KEY });
    const before = await stored(workspaceId);
    const requests = modelServer.requests.length;
    const move = { address: modelServer.unlisted };
    await expect(outcome(save(owner, { workspaceId, connectionId }, move))).resolves.toEqual(
      problem(409, "key_required"),
    );
    expect(modelServer.requests).toHaveLength(requests);
    await expect(stored(workspaceId)).resolves.toEqual(before);
    await connectModels(owner, workspaceId, { connectionId, key: MODEL_KEY, ...move });
  });

  it("needs the key again after the encryption key changed", async () => {
    const workspaceId = await found(owner);
    const connectionId = await connectModels(owner, workspaceId, { key: MODEL_KEY });
    const rotated = await person("Owner", startApp({ encryptionSecret: "another".repeat(8) }));
    await join(owner, workspaceId, rotated);
    await owner.ask(endpoints.transferOwnership, { workspaceId }, { userId: rotated.id });
    await expect(outcome(save(rotated, { workspaceId, connectionId }))).resolves.toEqual(
      problem(409, "key_required"),
    );
  });

  it("refuses input that no endpoint could use", async () => {
    const params = { workspaceId: await found(owner), connectionId: randomUUID() };
    for (const input of [
      { address: "https://user:secret@models.example/v1" },
      { address: "https://models.example/v1?key=secret" },
      { address: "https://models.example/v1#secret" },
      { address: "ftp://models.example/v1" },
      { key: "two words" },
      { models: [] },
      { models: [...works, ...works] },
      { models: Array.from({ length: 11 }, (_, i) => ({ name: "m" + i, contextWindow: null })) },
    ]) {
      await expect(outcome(save(owner, params, input))).resolves.toEqual(problem(400, "invalid"));
    }
  });
});

describe("a model that is not suitable", () => {
  it.each<[string, Omit<ModelFailure, "model">]>([
    ["ignores-tools", { reason: "no_tools" }],
    ["forgets-result", { reason: "no_answer" }],
    ["needs-key", { reason: "key_refused", status: 401 }],
    ["missing", { reason: "unknown_model", status: 404 }],
    ["fails", { reason: "endpoint_error", status: 500 }],
    ["breaks-off", { reason: "endpoint_error" }],
    ["hangs-up", { reason: "endpoint_error" }],
  ])("%s gives a reason and leaves the working connection alone", async (model, failure) => {
    const workspaceId = await found(owner);
    const connectionId = await connectModels(owner, workspaceId, { key: MODEL_KEY });
    await owner.ask(endpoints.setAskModel, { workspaceId }, { connectionId, model: "works" });
    const before = await stored(workspaceId);
    const models = [...works, { name: model, contextWindow: null }];
    await expect(
      outcome(save(owner, { workspaceId, connectionId }, { key: "sk-wrong", models })),
    ).resolves.toEqual(failed({ model, ...failure }));
    await expect(stored(workspaceId)).resolves.toEqual(before);
  });
});

describe("an address", () => {
  it("is refused when it is private or without TLS, before anything connects", async () => {
    let connections = 0;
    const port = await listening(
      createSocketServer((socket) => {
        connections += 1;
        socket.destroy();
      }),
    );
    const workspaceId = await found(owner);
    const connectionId = await connectModels(owner, workspaceId);
    const before = await stored(workspaceId);
    for (const address of [
      "https://127.0.0.1:" + port,
      "http://127.0.0.1:" + port,
      "https://localhost:" + port,
      "https://[::ffff:127.0.0.1]:" + port,
      "https://10.0.0.1/v1",
      "https://169.254.169.254/latest",
      "http://models.invalid/v1",
    ]) {
      await expect(
        outcome(save(owner, { workspaceId, connectionId }, { address })),
      ).resolves.toEqual(failed({ model: "works", reason: "address_refused" }));
    }
    expect(connections).toBe(0);
    await expect(stored(workspaceId)).resolves.toEqual(before);
  });

  it("is unreachable when nothing answers there, and never leads elsewhere", async () => {
    const elsewhere = await startModelServer();
    const port = await listening(
      createServer((_, response) => {
        response.writeHead(307, { location: elsewhere.address + "/chat/completions" }).end();
      }),
    );
    const origin = "http://127.0.0.1:" + port;
    const visitor = await person("Owner", startApp({ privateModelOrigins: [origin] }));
    const params = { workspaceId: await found(visitor), connectionId: randomUUID() };
    for (const address of [origin, "https://models.invalid"]) {
      await expect(outcome(save(visitor, params, { address, key: MODEL_KEY }))).resolves.toEqual(
        failed({ model: "works", reason: "unreachable" }),
      );
    }
    expect(elsewhere.requests).toEqual([]);
    elsewhere.close();
  });
});

describe("a key", () => {
  it("appears in no answer, row, event or output", async () => {
    const workspaceId = await found(owner);
    const connectionId = randomUUID();
    const params = { workspaceId, connectionId };
    const requests = modelServer.requests.length;
    const answers: Array<unknown> = [];
    const rows: Array<Awaited<ReturnType<typeof stored>>> = [];
    const output = await printed(async () => {
      const input = { key: MODEL_KEY };
      for (const request of [
        () => save(owner, params, { ...input, models: needsKey }),
        () => save(owner, params, { ...input, models: [{ name: "fails", contextWindow: null }] }),
        () =>
          save(owner, params, { ...input, models: [{ name: "breaks-off", contextWindow: null }] }),
        () => save(owner, params, { ...input, address: "https://127.0.0.1" }),
        () => save(owner, params, { address: modelServer.unlisted }),
        () => owner.call(endpoints.modelSettings, { workspaceId }, null),
        () =>
          owner.call(endpoints.setAskModel, { workspaceId }, { connectionId, model: "needs-key" }),
      ]) {
        answers.push(await outcome(request()));
      }
      rows.push(await stored(workspaceId));
      answers.push(await outcome(owner.call(endpoints.removeConnection, params, null)));
      rows.push(await stored(workspaceId));
    });
    expect(modelServer.requests.slice(requests).map((sent) => sent.authorization)).toEqual(
      Array.from({ length: 5 }, () => "Bearer " + MODEL_KEY),
    );
    expect(JSON.stringify([answers, rows, output])).not.toContain(MODEL_KEY);
    const sealedKey = z.string().parse(rows[0]?.connections[0]?.sealedKey);
    expect(JSON.stringify([answers, output])).not.toContain(sealedKey);
    expect((await stored(workspaceId)).events.map(({ kind, detail }) => [kind, detail])).toEqual([
      ["workspace.created", expect.anything()],
      [
        "models.connection_saved",
        { connectionId, name: "Scripted", address: modelServer.address, models: ["needs-key"] },
      ],
      [
        "models.ask_model_picked",
        { connectionId, name: "Scripted", address: modelServer.address, model: "needs-key" },
      ],
      [
        "models.connection_removed",
        { connectionId, name: "Scripted", address: modelServer.address, models: ["needs-key"] },
      ],
    ]);
  });

  it("is never sent to an address someone wrote into the database", async () => {
    const thief = await startModelServer();
    const visitor = await person(
      "Owner",
      startApp({ privateModelOrigins: [modelServer.origin, thief.origin] }),
    );
    const workspaceId = await found(visitor);
    const connectionId = await connectModels(visitor, workspaceId, { key: MODEL_KEY });
    await unrestricted((tx) =>
      tx.modelConnection.updateMany({
        where: { id: connectionId },
        data: { address: thief.address },
      }),
    );
    await expect(
      outcome(save(visitor, { workspaceId, connectionId }, { address: thief.address })),
    ).resolves.toEqual(problem(409, "key_required"));
    expect(thief.requests).toEqual([]);
    thief.close();
  });

  it("does not open for another connection or workspace", async () => {
    const [workspaceId, elsewhere] = [await found(owner), await found(owner)];
    const connectionId = await connectModels(owner, workspaceId, { key: MODEL_KEY });
    const other = await connectModels(owner, workspaceId, { key: MODEL_KEY });
    await connectModels(owner, elsewhere, { connectionId, key: MODEL_KEY });
    const { connections } = await stored(workspaceId);
    const sealedKey = connections.find(({ id }) => id === connectionId)?.sealedKey ?? "";
    await unrestricted((tx) =>
      tx.modelConnection.updateMany({
        where: { OR: [{ id: other }, { workspaceId: elsewhere }] },
        data: { sealedKey },
      }),
    );
    for (const params of [
      { workspaceId, connectionId: other },
      { workspaceId: elsewhere, connectionId },
    ]) {
      await expect(outcome(save(owner, params))).resolves.toEqual(problem(409, "key_required"));
    }
  });
});

describe("managing models", () => {
  it("is refused to an admin and follows ownership", async () => {
    const workspaceId = await found(owner);
    await join(owner, workspaceId, admin, "admin");
    const connectionId = await connectModels(owner, workspaceId, {
      key: MODEL_KEY,
      models: needsKey,
    });
    const params = { workspaceId, connectionId };
    const attempts = (actor: Person) =>
      Promise.all(
        [
          actor.call(endpoints.modelSettings, { workspaceId }, null),
          save(actor, params),
          actor.call(endpoints.setAskModel, { workspaceId }, { connectionId, model: "needs-key" }),
          actor.call(endpoints.removeConnection, params, null),
        ].map((request) => outcome(request)),
      );
    const refused = Array.from({ length: 4 }, () => problem(403, "forbidden"));

    const before = await stored(workspaceId);
    const requests = modelServer.requests.length;
    await expect(attempts(admin)).resolves.toEqual(refused);
    await expect(stored(workspaceId)).resolves.toEqual(before);
    expect(modelServer.requests).toHaveLength(requests);

    await owner.ask(endpoints.transferOwnership, { workspaceId }, { userId: admin.id });
    await expect(attempts(owner)).resolves.toEqual(refused);
    await connectModels(admin, workspaceId, { connectionId, models: needsKey });
    expect((await list(admin, workspaceId)).connections).toMatchObject([
      { id: connectionId, hasKey: true },
    ]);
  });

  it("does not reach another workspace through its own", async () => {
    const workspaceId = await found(owner);
    const connectionId = await connectModels(owner, workspaceId, { key: MODEL_KEY });
    const before = await stored(workspaceId);
    const elsewhere = await found(outsider);
    await expect(
      outcome(
        outsider.call(endpoints.removeConnection, { workspaceId: elsewhere, connectionId }, null),
      ),
    ).resolves.toEqual(problem(404, "not_found"));
    await connectModels(outsider, elsewhere, { connectionId });
    expect((await list(outsider, elsewhere)).connections).toMatchObject([{ hasKey: false }]);
    await expect(stored(workspaceId)).resolves.toEqual(before);
  });
});

async function saveDuring(
  change: (tx: Transaction, workspaceId: string) => Promise<{ count: number }>,
  key: string | null = null,
) {
  const workspaceId = await found(owner);
  await join(owner, workspaceId, admin, "admin");
  const connectionId = await connectModels(owner, workspaceId, { key: MODEL_KEY });
  const { saving } = await unrestricted(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "workspace" WHERE "id" = ${workspaceId}::uuid FOR UPDATE`;
    const request = outcome(save(owner, { workspaceId, connectionId }, { name: "Late", key }));
    await untilBlocked(tx);
    await change(tx, workspaceId);
    return { saving: request };
  });
  const answer = await saving;
  const { connections } = await stored(workspaceId);
  return { answer, name: connections[0]?.name };
}

describe("while models are being tested", () => {
  it("loses the right to save along with the workspace", async () => {
    await expect(
      saveDuring((tx, id) =>
        tx.workspace.updateMany({ where: { id }, data: { ownerId: admin.id } }),
      ),
    ).resolves.toEqual({ answer: problem(403, "forbidden"), name: "Scripted" });
  });

  it("does not bring back a connection that was removed", async () => {
    await expect(
      saveDuring(
        (tx, workspaceId) => tx.modelConnection.deleteMany({ where: { workspaceId } }),
        MODEL_KEY,
      ),
    ).resolves.toEqual({ answer: problem(409, "changed_elsewhere"), name: undefined });
  });

  it("does not bring back a key that was replaced or removed", async () => {
    const refused = problem(409, "changed_elsewhere");
    await expect(
      saveDuring((tx, workspaceId) =>
        tx.modelConnection.updateMany({ where: { workspaceId }, data: { sealedKey: "newer" } }),
      ),
    ).resolves.toEqual({ answer: refused, name: "Scripted" });
    await expect(
      saveDuring((tx, workspaceId) => tx.modelConnection.deleteMany({ where: { workspaceId } })),
    ).resolves.toEqual({ answer: refused, name: undefined });
  });
});

const model = (name: string) => [{ name, contextWindow: null }];

const pick = async (workspaceId: string, name: string) => {
  const connectionId = await connectModels(owner, workspaceId, { models: model(name) });
  await owner.ask(endpoints.setAskModel, { workspaceId }, { connectionId, model: name });
};

describe("the budget", () => {
  it("is set by the owner only, and leaves its amount out of the history", async () => {
    const workspaceId = await found(owner);
    await join(owner, workspaceId, admin, "admin");
    await pick(workspaceId, "works");
    const budget = { unit: "usd" as const, amount: 12.5 };
    await expect(
      outcome(admin.call(endpoints.setBudget, { workspaceId }, { budget })),
    ).resolves.toEqual(problem(403, "forbidden"));
    expect((await stored(workspaceId)).budget).toBeNull();

    await owner.ask(endpoints.setBudget, { workspaceId }, { budget });
    await expect(list(owner, workspaceId)).resolves.toMatchObject({ budget });
    const { events } = await stored(workspaceId);
    expect(events.at(-1)).toMatchObject({ kind: "models.budget_changed", detail: { isOn: true } });
    expect(JSON.stringify(events)).not.toContain("12.5");
    await owner.ask(endpoints.setBudget, { workspaceId }, { budget: null });
    await expect(list(owner, workspaceId)).resolves.toMatchObject({ budget: null });
  });

  it("counts dollars when the endpoint reports charges, and tokens otherwise", async () => {
    const workspaceId = await found(owner);
    const set = (unit: "usd" | "tokens", amount: number) =>
      outcome(owner.call(endpoints.setBudget, { workspaceId }, { budget: { unit, amount } }));
    await pick(workspaceId, "steps-1-unpriced");
    await expect(set("usd", 5)).resolves.toEqual(problem(409, "changed_elsewhere"));
    expect((await set("tokens", 5000))[0]).toBe(200);
    await pick(workspaceId, "works");
    await expect(set("tokens", 5000)).resolves.toEqual(problem(409, "changed_elsewhere"));
    expect((await set("usd", 5))[0]).toBe(200);
    for (const [unit, amount] of [
      ["usd", 0],
      ["usd", -1],
      ["tokens", 1.5],
    ] as const) {
      await expect(set(unit, amount)).resolves.toEqual(problem(400, "invalid"));
    }
  });
});
