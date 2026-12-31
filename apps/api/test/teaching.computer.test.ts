import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { Prisma } from "@company/db";
import { api, endpoints } from "@company/shared";
import { serve } from "@hono/node-server";
import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
// fallow-ignore-next-line boundary-violation -- The same person as in the tests of the computer itself.
import {
  connectViewer,
  docker as dockerApi,
  placesIn,
} from "../../../packages/computer/test/harness.ts";
import { createRuntime } from "../src/app/create-runtime.ts";
import { screenServer } from "../src/app/sockets.ts";
import { computerOptions, removeLeftovers } from "../src/modules/computers/host.service.ts";
import { dockerClient } from "../src/platform/docker.ts";
import { run, steps } from "./control-server.ts";
import {
  askNew,
  env,
  found,
  modelServer,
  options,
  person,
  pickModel,
  startApp,
  unrestricted,
  untilRun,
  work,
} from "./harness.ts";
import { untilDraft } from "./teaching.ts";

const docker = dockerClient(env.DOCKER_SOCKET ?? "");
const server = serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: startApp().fetch,
  websocket: { server: screenServer() },
});

beforeAll(async () => {
  await work({ computers: computerOptions({ image: env.COMPUTER_IMAGE ?? "", awake: 1 }) }, docker);
});
afterAll(async () => {
  server.close();
  await unrestricted((tx) => tx.computer.deleteMany());
  const { database, modelFetch } = createRuntime(options);
  await removeLeftovers({ database, docker });
  await Promise.all([database.close(), modelFetch.close()]);
});

/** Every row of every table, the queue included, as text. */
const everythingStored = () =>
  unrestricted(async (tx) => {
    const tables = await tx.$queryRaw<Array<{ name: string }>>`
      SELECT format('%I.%I', schemaname, tablename) AS name FROM pg_tables
      WHERE schemaname IN ('public', 'pgboss')`;
    const rows: Array<string> = [];
    for (const { name } of tables) {
      const found = await tx.$queryRaw<Array<{ row: string }>>(
        Prisma.sql`SELECT t::text AS row FROM ${Prisma.raw(name)} t`,
      );
      rows.push(...found.map(({ row }) => row));
    }
    return rows.join("\n");
  });

it(
  "stores, sends and logs nothing secret that someone typed or pasted",
  { timeout: 120_000 },
  async () => {
    const logged: Array<unknown> = [];
    for (const kind of ["log", "info", "warn", "error"] as const) {
      vi.spyOn(console, kind).mockImplementation((...words) => logged.push(...words));
    }
    const mira = await person("Mira");
    const workspaceId = await found(mira);
    const model = await pickModel(mira, workspaceId, "follows");
    const agentId = randomUUID();
    await mira.ask(
      api.agents.create,
      { workspaceId, agentId },
      {
        name: "Shop",
        face: "🛒",
        instructions: "Order.",
        model,
        skillIds: [],
        access: { kind: "private" },
      },
    );
    const site = await readFile(
      // fallow-ignore-next-line boundary-violation -- And the same test site.
      new URL("../../../packages/computer/test/site.mjs", import.meta.url),
      "utf8",
    );
    const { id } = await mira.upload(workspaceId, "site.mjs", site);
    const start =
      "cp inputs/*/site.mjs ~; (nohup node ~/site.mjs > ~/site.log 2>&1 &); until curl -so /dev/null localhost:8000; do sleep 0.1; done";
    const thread = await askNew(
      mira,
      workspaceId,
      steps(
        [run(start)],
        [{ name: "browser_open", input: { url: "http://127.0.0.1:8000/checkout" } }],
      ),
      agentId,
      [],
      [id],
    );
    const { events } = await untilRun(mira, thread, "complete", 60_000);
    expect(events.length).toBeGreaterThan(0);
    const log = await unrestricted((tx) =>
      tx.event.findMany({ where: { conversationId: thread.conversationId } }),
    );
    const places = placesIn(JSON.stringify(log.map(({ content }) => content)));
    const place = (name: string): [number, number] => {
      const [x, y] = places[name] ?? [];
      if (x === undefined || y === undefined) {
        throw new Error("The page has no " + name);
      }
      return [x, y];
    };

    const take = { ...thread, recordingId: randomUUID() };
    await mira.ask(endpoints.startRecording, take, null);
    if (!server.listening) {
      await once(server, "listening");
    }
    const { port } = z.object({ port: z.number() }).parse(server.address());
    const path = endpoints.screen.path
      .replace(":workspaceId", workspaceId)
      .replace(":conversationId", thread.conversationId);
    const screen = await connectViewer(`ws://127.0.0.1:${port}${path}`, {
      origin: env.BASE_URL,
      cookie: mira.cookie(),
    });
    screen.copy("hunter2-pasted");
    await screen.click(place("word"));
    await sleep(500);
    await screen.paste();
    await screen.click(place("reference"));
    await screen.write("Jay 4111111111111111");
    await screen.click(place("box0"));
    for (const digit of "482913") {
      await screen.write(digit);
      await sleep(400);
    }
    await screen.click(place("send"));
    // The next page has them in its address, its heading and on its button.
    await sleep(1500);
    await screen.click([80, 230]);
    await sleep(300);
    const { recording } = z
      .object({ recording: z.object({ actions: z.number() }) })
      .parse(await mira.ask(endpoints.desktop, thread, null));
    const done = await mira.ask(endpoints.finishRecording, take, null);
    const draft = await untilDraft(mira, take, "ready");
    screen.socket.terminate();

    const computer = await unrestricted((tx) => tx.computer.findFirstOrThrow());
    const containers = z
      .array(z.object({ Id: z.string(), Names: z.array(z.string()) }))
      .parse((await dockerApi("GET", "/containers/json?all=true")).body);
    const container = containers.find(({ Names }) => Names.some((it) => it.includes(computer.id)));
    const { body: printed } = await dockerApi(
      "GET",
      `/containers/${container?.Id}/logs?stdout=true&stderr=true`,
    );
    const everything = {
      stored: await everythingStored(),
      sent: JSON.stringify(modelServer.requests),
      answered: JSON.stringify([done, draft, recording]),
      logged: JSON.stringify(logged) + String(printed),
    };
    vi.restoreAllMocks();
    // What is no secret arrived everywhere, so the search below looks at the right places.
    for (const place of [everything.stored, everything.sent, everything.answered]) {
      expect(place).toContain("Jay (hidden)");
      expect(place).toContain("/checkout/(hidden)/(hidden)");
    }
    expect(container).toBeDefined();
    for (const [where, text] of Object.entries(everything)) {
      const secret =
        /hunter2|(?<![\da-f])482[\s-]?913(?![\da-f])|4111[\s-]?1111/u.exec(text)?.index ?? -1;
      expect([where, secret < 0 ? "" : text.slice(secret - 80, secret + 40)]).toEqual([where, ""]);
    }
  },
);
