import { randomUUID } from "node:crypto";
import { createSocket as createDatagramSocket } from "node:dgram";
import { getServers, setServers } from "node:dns";
import { createServer } from "node:http";
import { createServer as createSocketServer } from "node:net";
import type { Server } from "node:net";
import type { Transaction } from "@company/db";
import { api } from "@company/shared";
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

const UNUSED = { budget: null, used: { usd: 0, tokens: 0 } };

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
  reader.ask(api.models.readSettings, { workspaceId }, null);

type SaveInput = z.input<typeof api.models.saveConnection.json>;

const save = (actor: Person, params: Target, input: Partial<SaveInput> = {}) =>
  actor.call(api.models.saveConnection, params, {
    name: "Scripted",
    address: modelServer.address,
    key: null,
    ...input,
  });

type Target = Record<"workspaceId" | "connectionId", string>;
const add = (actor: Person, params: Target, name: string) =>
  actor.call(api.models.add, params, { name });
const remove = (actor: Person, params: Target, name: string) =>
  actor.ask(api.models.remove, params, { name });

const failed = (failure: ModelFailure) => [200, JSON.stringify({ saved: false, failure })];

async function listening(server: Server) {
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  afterAll(() => {
    server.close();
  });
  return z.object({ port: z.int() }).parse(server.address()).port;
}

/** The answer of a nameserver that knows one IPv4 address for every name. */
function answerTo(query: Buffer, address: Array<number>) {
  const typeAt = query.indexOf(0, 12) + 1;
  const isIpv4 = query.readUInt16BE(typeAt) === 1;
  const header = Buffer.from([0x81, 0x80, 0, 1, 0, isIpv4 ? 1 : 0, 0, 0, 0, 0]);
  // The name of the question, its type and class, a minute to live, and four bytes.
  const record = Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, ...address]);
  return Buffer.concat([
    query.subarray(0, 2),
    header,
    query.subarray(12, typeAt + 4),
    ...(isIpv4 ? [record] : []),
  ]);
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
  it("tests two connections, keeps them and picks the default", async () => {
    const workspaceId = await found(owner);
    const open = await connectModels(owner, workspaceId, { name: "Local" });
    const keyed = await connectModels(owner, workspaceId, {
      name: "Hosted",
      address: modelServer.address + "/",
      key: MODEL_KEY,
      models: ["works", "needs-key"],
    });
    const connections = [
      {
        id: open,
        name: "Local",
        address: modelServer.address,
        hasKey: false,
        models: [{ name: "works", reportsCost: true, readsPictures: false }],
        ...UNUSED,
      },
      {
        id: keyed,
        name: "Hosted",
        address: modelServer.address,
        hasKey: true,
        models: [
          { name: "needs-key", reportsCost: true, readsPictures: false },
          { name: "works", reportsCost: true, readsPictures: false },
        ],
        ...UNUSED,
      },
    ];
    await expect(list(owner, workspaceId)).resolves.toEqual({
      connections,
      default: null,
    });

    const picked = { connectionId: keyed, model: "needs-key" };
    await owner.ask(api.models.setDefault, { workspaceId }, picked);
    await expect(list(owner, workspaceId)).resolves.toEqual({
      connections,
      default: picked,
    });
  });

  it("asks for a streamed answer that uses the result of a tool", async () => {
    const workspaceId = await found(owner);
    const before = modelServer.requests.length;
    await connectModels(owner, workspaceId);
    expect(modelServer.requests.slice(before)).toMatchObject([
      { path: "/v1/models" },
      { path: "/v1/models" },
      { body: { stream: true, stream_options: { include_usage: true }, tool_choice: "auto" } },
      { body: { stream: true, messages: [{}, {}, { role: "tool" }] } },
      {
        body: {
          stream: true,
          messages: [{ role: "user", content: [{ type: "text" }, { type: "image_url" }] }],
        },
      },
    ]);
  });

  it("offers the suitable models an endpoint lists, and learns how much they read", async () => {
    const workspaceId = await found(owner);
    const connectionId = await connectModels(owner, workspaceId, { models: [] });
    const offered = await owner.ask(api.models.listOffered, { workspaceId, connectionId }, null);
    expect(offered.slice(0, 2)).toEqual([
      { name: "works", title: "Scripted: Works" },
      { name: "needs-key", title: null },
    ]);
    expect(offered.map(({ name }) => name)).not.toContain("draws");
    expect(offered.map(({ name }) => name)).not.toContain("lists-no-tools");

    await connectModels(owner, workspaceId, {
      connectionId,
      key: MODEL_KEY,
      models: ["works", "needs-key"],
    });
    expect((await stored(workspaceId)).models).toMatchObject([
      { name: "needs-key", contextWindow: 16_000 },
      { name: "works", contextWindow: 32_000 },
    ]);
  });

  it("does not need the endpoint to list its models", async () => {
    const workspaceId = await found(owner);
    const address = modelServer.unlisted;
    const connectionId = await connectModels(owner, workspaceId, { address });
    await expect(
      owner.ask(api.models.listOffered, { workspaceId, connectionId }, null),
    ).resolves.toEqual([]);
    expect((await stored(workspaceId)).models).toMatchObject([
      { name: "works", contextWindow: null },
    ]);
  });

  it("stops at twenty models, and adding one twice changes nothing", async () => {
    const workspaceId = await found(owner);
    const connectionId = await connectModels(owner, workspaceId);
    const params = { workspaceId, connectionId };
    await unrestricted((tx) =>
      tx.model.createMany({
        data: Array.from({ length: 18 }, (_, i) => ({ ...params, name: "m" + i })),
      }),
    );
    // Both see one free place before their tests.
    const answers = await Promise.all(
      ["researcher", "writer"].map((name) => outcome(add(owner, params, name))),
    );
    expect(answers.filter(([status]) => status !== 200)).toEqual([problem(409, "models_full")]);
    const before = await stored(workspaceId);
    expect(before.models).toHaveLength(20);
    expect((await outcome(add(owner, params, "works")))[0]).toBe(200);
    await expect(stored(workspaceId)).resolves.toEqual(before);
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
    const picked = { connectionId, model: "works" };
    await owner.ask(api.models.setDefault, { workspaceId }, picked);

    const input = { connectionId, key: MODEL_KEY, models: ["needs-key"] };
    await connectModels(owner, workspaceId, input);
    await remove(owner, { workspaceId, connectionId }, "missing");
    expect((await list(owner, workspaceId)).default).toEqual(picked);
    await remove(owner, { workspaceId, connectionId }, "works");
    expect((await list(owner, workspaceId)).default).toBeNull();

    await owner.ask(api.models.setDefault, { workspaceId }, { connectionId, model: "needs-key" });
    await owner.ask(api.models.removeConnection, { workspaceId, connectionId }, null);
    await expect(list(owner, workspaceId)).resolves.toEqual({
      connections: [],
      default: null,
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
        outcome(owner.call(api.models.setDefault, { workspaceId }, ask)),
      ).resolves.toEqual(problem(404, "not_found"));
    }
  });

  it("keeps the stored key when none is given", async () => {
    const workspaceId = await found(owner);
    const connectionId = await connectModels(owner, workspaceId, { key: MODEL_KEY });
    const requests = modelServer.requests.length;
    const rename = { connectionId, name: "Renamed", models: [] };
    await connectModels(owner, workspaceId, rename);
    expect(modelServer.requests).toHaveLength(requests);
    await connectModels(owner, workspaceId, { ...rename, models: ["needs-key"] });
    expect((await list(owner, workspaceId)).connections).toMatchObject([
      { name: "Renamed", hasKey: true },
    ]);
  });

  it("tests the models again with another key", async () => {
    const workspaceId = await found(owner);
    const connectionId = await connectModels(owner, workspaceId, {
      key: MODEL_KEY,
      models: ["works", "needs-key"],
    });
    const before = await stored(workspaceId);
    await expect(
      outcome(save(owner, { workspaceId, connectionId }, { key: "sk-wrong" })),
    ).resolves.toEqual(failed({ model: "needs-key", reason: "key_refused", status: 401 }));
    await expect(stored(workspaceId)).resolves.toEqual(before);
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
    await owner.ask(api.workspaces.transferOwnership, { workspaceId }, { userId: rotated.id });
    await expect(outcome(save(rotated, { workspaceId, connectionId }))).resolves.toEqual(
      problem(409, "key_required"),
    );
  });

  it("counts the letters of an address as it is saved", async () => {
    const params = { workspaceId: await found(owner), connectionId: randomUUID() };
    const room = 500 - modelServer.address.length - 1;
    const long = modelServer.address + "/" + "ä".repeat(Math.floor(room / 6) + 1);
    await expect(outcome(save(owner, params, { address: long }))).resolves.toEqual(
      problem(400, "invalid"),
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
    const connectionId = await connectModels(owner, workspaceId, { key: "sk-wrong" });
    await owner.ask(api.models.setDefault, { workspaceId }, { connectionId, model: "works" });
    const before = await stored(workspaceId);
    await expect(outcome(add(owner, { workspaceId, connectionId }, model))).resolves.toEqual(
      failed({ model, ...failure }),
    );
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
      ).resolves.toEqual(failed({ reason: "address_refused" }));
    }
    expect(connections).toBe(0);
    await expect(stored(workspaceId)).resolves.toEqual(before);
  });

  it("is refused when its name leads to a private address", async () => {
    const nameserver = createDatagramSocket("udp4", (query, { port, address }) => {
      nameserver.send(answerTo(query, [10, 0, 0, 5]), port, address);
    });
    await new Promise<void>((resolve) => {
      nameserver.bind(0, "127.0.0.1", resolve);
    });
    const servers = getServers();
    setServers(["127.0.0.1:" + nameserver.address().port]);
    try {
      const params = { workspaceId: await found(owner), connectionId: randomUUID() };
      const address = "https://models.example.com/v1";
      await expect(outcome(save(owner, params, { address }))).resolves.toEqual(
        failed({ reason: "address_refused" }),
      );
    } finally {
      setServers(servers);
      nameserver.close();
    }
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
        failed({ reason: "unreachable" }),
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
        () => save(owner, params, input),
        () => add(owner, params, "needs-key"),
        () => add(owner, params, "fails"),
        () => add(owner, params, "breaks-off"),
        () => owner.call(api.models.listOffered, params, null),
        () => save(owner, params, { ...input, address: "https://127.0.0.1" }),
        () => save(owner, params, { address: modelServer.unlisted }),
        () => owner.call(api.models.readSettings, { workspaceId }, null),
        () =>
          owner.call(api.models.setDefault, { workspaceId }, { connectionId, model: "needs-key" }),
      ]) {
        answers.push(await outcome(request()));
      }
      rows.push(await stored(workspaceId));
      answers.push(await outcome(owner.call(api.models.removeConnection, params, null)));
      rows.push(await stored(workspaceId));
    });
    expect(modelServer.requests.slice(requests).map((sent) => sent.authorization)).toEqual(
      Array.from({ length: 10 }, () => "Bearer " + MODEL_KEY),
    );
    expect(JSON.stringify([answers, rows, output])).not.toContain(MODEL_KEY);
    const sealedKey = z.string().parse(rows[0]?.connections[0]?.sealedKey);
    expect(JSON.stringify([answers, output])).not.toContain(sealedKey);
    expect((await stored(workspaceId)).events.map(({ kind, detail }) => [kind, detail])).toEqual([
      ["workspace.created", expect.anything()],
      [
        "models.connection_saved",
        { connectionId, name: "Scripted", address: modelServer.address, models: [] },
      ],
      [
        "models.model_added",
        { connectionId, name: "Scripted", address: modelServer.address, model: "needs-key" },
      ],
      [
        "models.default_model_picked",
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
      models: ["needs-key"],
    });
    const params = { workspaceId, connectionId };
    const attempts = (actor: Person) =>
      Promise.all(
        [
          actor.call(api.models.readSettings, { workspaceId }, null),
          save(actor, params),
          add(actor, params, "works"),
          actor.call(api.models.listOffered, params, null),
          actor.call(api.models.remove, params, { name: "needs-key" }),
          actor.call(api.models.setDefault, { workspaceId }, { connectionId, model: "needs-key" }),
          actor.call(api.models.removeConnection, params, null),
        ].map((request) => outcome(request)),
      );
    const refused = Array.from({ length: 7 }, () => problem(403, "forbidden"));

    const before = await stored(workspaceId);
    const requests = modelServer.requests.length;
    await expect(attempts(admin)).resolves.toEqual(refused);
    await expect(stored(workspaceId)).resolves.toEqual(before);
    expect(modelServer.requests).toHaveLength(requests);

    await owner.ask(api.workspaces.transferOwnership, { workspaceId }, { userId: admin.id });
    await expect(attempts(owner)).resolves.toEqual(refused);
    await connectModels(admin, workspaceId, { connectionId, models: ["needs-key"] });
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
        outsider.call(api.models.removeConnection, { workspaceId: elsewhere, connectionId }, null),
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

  it("adds no model to a connection that points elsewhere by then", async () => {
    const workspaceId = await found(owner);
    const connectionId = await connectModels(owner, workspaceId);
    const answer = await unrestricted(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "workspace" WHERE "id" = ${workspaceId}::uuid FOR UPDATE`;
      const adding = outcome(add(owner, { workspaceId, connectionId }, "writer"));
      await untilBlocked(tx);
      await tx.modelConnection.updateMany({
        where: { workspaceId },
        data: { address: modelServer.unlisted },
      });
      return { adding };
    });
    await expect(answer.adding).resolves.toEqual(problem(409, "changed_elsewhere"));
    expect((await stored(workspaceId)).models.map(({ name }) => name)).toEqual(["works"]);
  });
});

const budgets = async (workspaceId: string) =>
  (await list(owner, workspaceId)).connections.map(({ budget }) => budget);

describe("the budget of a provider", () => {
  it("is set by the owner only, and leaves its amount out of the history", async () => {
    const workspaceId = await found(owner);
    await join(owner, workspaceId, admin, "admin");
    const connectionId = await connectModels(owner, workspaceId, { name: "Hosted" });
    await connectModels(owner, workspaceId, { name: "Local" });
    const target = { workspaceId, connectionId };
    const budget = { unit: "usd" as const, amount: 12.5 };
    await expect(outcome(admin.call(api.models.setBudget, target, { budget }))).resolves.toEqual(
      problem(403, "forbidden"),
    );
    await expect(budgets(workspaceId)).resolves.toEqual([null, null]);

    await expect(owner.ask(api.models.setBudget, target, { budget })).resolves.toMatchObject({
      id: connectionId,
      budget,
    });
    await expect(budgets(workspaceId)).resolves.toEqual([budget, null]);
    const { events } = await stored(workspaceId);
    expect(events.at(-1)).toMatchObject({
      kind: "models.budget_changed",
      detail: { connectionId, name: "Hosted", isOn: true },
    });
    expect(JSON.stringify(events.map(({ detail }) => detail))).not.toContain("12.5");
    // Another name or key is still the same provider.
    await save(owner, target, { name: "Renamed" });
    await expect(budgets(workspaceId)).resolves.toEqual([budget, null]);
    await owner.ask(api.models.setBudget, target, { budget: null });
    await expect(budgets(workspaceId)).resolves.toEqual([null, null]);
  });

  it("is in dollars when all its models report charges, and in tokens otherwise", async () => {
    const workspaceId = await found(owner);
    const connectionId = await connectModels(owner, workspaceId, { models: ["works"] });
    const target = { workspaceId, connectionId };
    const set = (unit: "usd" | "tokens", amount: number) =>
      outcome(owner.call(api.models.setBudget, target, { budget: { unit, amount } }));
    await expect(set("tokens", 5000)).resolves.toEqual(problem(409, "changed_elsewhere"));
    expect((await set("usd", 5))[0]).toBe(200);
    for (const [unit, amount] of [
      ["usd", 0],
      ["usd", -1],
      ["tokens", 1.5],
    ] as const) {
      await expect(set(unit, amount)).resolves.toEqual(problem(400, "invalid"));
    }

    // The budget stays as it is until the owner sets it again.
    await add(owner, target, "steps-1-unpriced");
    await expect(budgets(workspaceId)).resolves.toEqual([{ unit: "usd", amount: 5 }]);
    await expect(set("usd", 6)).resolves.toEqual(problem(409, "changed_elsewhere"));
    expect((await set("tokens", 5000))[0]).toBe(200);
  });
});

it("offers pictures only when the model reads the code in the image", async () => {
  const workspaceId = await found(owner);
  await connectModels(owner, workspaceId, { models: ["follows", "works"] });
  const { connections } = await list(owner, workspaceId);
  expect(connections[0]?.models).toMatchObject([
    { name: "follows", readsPictures: true },
    { name: "works", readsPictures: false },
  ]);
});
