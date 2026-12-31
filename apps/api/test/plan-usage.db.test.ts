import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { api, endpoints } from "@company/shared";
import type { PlanPeriod, TokenCounts } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { bareDesk, bareDevice, listen, stepOf, untilOffered } from "./devices.ts";
import {
  browser,
  DAY,
  found,
  helperOf,
  join,
  person,
  read,
  startApp,
  stored,
  unrestricted,
  untilRun,
  work,
} from "./harness.ts";
import type { Person } from "./harness.ts";
import { macDesks } from "./mac-desk.ts";
import { untilAnswer } from "./mac-threads.ts";

const { origin } = await listen();
beforeAll(async () => {
  await work();
});

const none = { input: 0, cacheRead: 0, cacheWrite: 0, cacheWriteHour: 0, output: 0 };
const used = (tokens: Partial<TokenCounts>, model = "priced") => [{ ...none, ...tokens, model }];
const usageOf = (who: Person, workspaceId: string, period: PlanPeriod = "7d") =>
  who.ask(endpoints.planUsage, { workspaceId }, { period });
const inputs = async (who: Person, workspaceId: string) =>
  (await usageOf(who, workspaceId)).rows.map(({ input }) => input);
const turnsIn = (workspaceId: string) =>
  unrestricted((tx) => tx.turn.count({ where: { workspaceId } }));

const priced = {
  cost: expect.closeTo(0.47 + 0.05 + 0.075 + 0.4, 5) as unknown,
  saved: expect.closeTo(0.45, 5) as unknown,
};

describe.each(Object.entries(macDesks))("%s", { timeout: 60_000 }, (name, desk) => {
  it("counts what the plan of someone paid for, and nothing for the workspace", async () => {
    const it = await desk(
      [
        { acts: [{ search: "a" }], tokens: { input: 40, cacheRead: 50, cacheWrite: 6, output: 5 } },
        { text: "Done", tokens: { input: 7, output: 3 } },
      ],
      { origin, settings: { env: { CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-dummy" } } },
    );
    const { target } = await it.newThread();
    await it.ask(target);
    await untilAnswer(it, target, "Done");
    const { rows, plans } = await usageOf(it.mira, it.workspaceId);
    expect(rows).toEqual([
      {
        start: expect.stringContaining("T00:00:00.000Z") as unknown,
        harness: name,
        model: it.api.asked[0]?.model,
        input: 47,
        cacheRead: 50,
        cacheWrite: 6,
        cacheWriteHour: 0,
        output: 8,
        // The list here has a price for the model of Codex only.
        ...(name === "codex" ? priced : { cost: null, saved: null }),
      },
    ]);
    expect(plans).toMatchObject([{ harness: name, limits: null, device: { isOnline: true } }]);
    expect((await stored(it.workspaceId)).usage).toEqual([]);
  });
});

it("keeps the most that a turn said, in whatever order it comes, also once the turn is gone", async () => {
  const { mira, workspaceId, line, ask } = await bareDesk(origin);
  const target = await ask("Count");
  const { turnId, say } = await line.begin();
  const send = (input: number) => {
    line.send({ type: "usage", turnId, models: used({ input }) });
  };
  for (const input of [5, 9, 5, 9, 7]) {
    send(input);
  }
  say(2, stepOf("Done"));
  await untilRun(mira, target, "complete");
  expect(await inputs(mira, workspaceId)).toEqual([9]);
  await vi.waitFor(async () => expect(await turnsIn(workspaceId)).toBe(0));
  send(8);
  send(12);
  await vi.waitFor(async () => expect(await inputs(mira, workspaceId)).toEqual([12]));
  // A turn that never said anything while it was there is unknown.
  line.send({ type: "usage", turnId: randomUUID(), models: used({ input: 50 }) });
  line.offer(["bare", "new"]);
  await vi.waitFor(async () => {
    const { devices } = await mira.ask(endpoints.devices, { workspaceId }, null);
    expect(JSON.stringify(devices)).toContain("new");
  });
  expect(await inputs(mira, workspaceId)).toEqual([12]);
});

it("counts what comes after Stop, and each new attempt on its own", async () => {
  const { mira, workspaceId, line, ask } = await bareDesk(origin);
  const target = await ask("Count");
  const first = await line.begin();
  line.send({ type: "usage", turnId: first.turnId, models: [] });
  const { run } = await read(mira, target);
  await mira.ask(endpoints.stopRun, target, { runId: run.id });
  await line.next("stop");
  line.send({ type: "usage", turnId: first.turnId, models: used({ input: 3 }) });
  await vi.waitFor(async () => expect(await inputs(mira, workspaceId)).toEqual([3]));

  await ask("Again");
  const lost = await line.begin();
  line.send({ type: "usage", turnId: lost.turnId, models: used({ input: 10 }) });
  lost.say(2, { kind: "failed", reason: "retry" });
  const next = await line.begin();
  line.send({ type: "usage", turnId: next.turnId, models: used({ input: 100 }) });
  next.say(2, stepOf("Done"));
  await vi.waitFor(async () => expect(await inputs(mira, workspaceId)).toEqual([113]));
});

it("shows nothing of it to anyone else, and lets nobody add to it", async () => {
  const { mira, workspaceId, line, ask } = await bareDesk(origin);
  await ask("Count");
  const { turnId } = await line.begin();
  line.send({ type: "usage", turnId, models: used({ input: 9 }) });
  await vi.waitFor(async () => expect(await inputs(mira, workspaceId)).toEqual([9]));

  const [ana, sam, outsider] = await Promise.all([person("Ana"), person("Sam"), person()]);
  await join(mira, workspaceId, ana, "admin");
  await join(mira, workspaceId, sam);
  for (const other of [ana, sam]) {
    expect(await usageOf(other, workspaceId)).toMatchObject({ rows: [], plans: [] });
  }
  for (const nobody of [outsider, browser()]) {
    const answer = await nobody.call(endpoints.planUsage, { workspaceId }, { period: "7d" });
    expect(answer.status).toBe(nobody === outsider ? 404 : 401);
  }

  const theirs = await bareDevice(sam, workspaceId, { origin, model: "bare" });
  const wire = await theirs.dial();
  await untilOffered(sam, workspaceId);
  wire.send({ type: "usage", turnId, models: used({ input: 500 }) });
  // Its own turn comes after that on the same connection.
  const target = { workspaceId, conversationId: randomUUID() };
  await sam.ask(endpoints.ask, target, {
    agentId: await helperOf(sam, workspaceId),
    shared: false,
    question: "Mine",
    files: [],
    skills: [],
    model: { deviceId: theirs.requestId, harness: "scripted", model: "bare" },
  });
  const own = await wire.begin();
  wire.send({ type: "usage", turnId: own.turnId, models: used({ input: 1 }) });
  await vi.waitFor(async () => expect(await inputs(sam, workspaceId)).toEqual([1]));
  expect(await inputs(mira, workspaceId)).toEqual([9]);
  // Not in what the owner sees, nor in the budget.
  const { report } = await mira.ask(
    api.spending.read,
    { workspaceId },
    { month: null, whose: { kind: "everyone" } },
  );
  expect(report.months.at(-1)?.usage).toMatchObject({ cost: 0, tokensIn: 0 });

  await mira.ask(endpoints.removeMember, { workspaceId, userId: sam.id }, null);
  const left = await unrestricted((tx) =>
    tx.planUsage.findMany({ where: { workspaceId }, select: { userId: true } }),
  );
  expect(left).toEqual([{ userId: mira.id }]);
});

it("shows bars of hours or days, with the cost where a price is known", async () => {
  const mira = await person("Mira");
  const workspaceId = await found(mira);
  const add = (at: Date, models: ReturnType<typeof used>) =>
    unrestricted((tx) =>
      tx.planUsage.createMany({
        data: {
          workspaceId,
          turnId: randomUUID(),
          userId: mira.id,
          harness: "claude",
          at,
          models,
          total: 1,
        },
      }),
    );
  const now = Date.now();
  const all = { input: 100, cacheRead: 1000, cacheWrite: 40, cacheWriteHour: 50, output: 10 };
  await add(new Date(now), [...used(all), ...used({ input: 8 }, "unknown")]);
  await add(new Date(now), used(all));
  await add(new Date(now - 3 * DAY), used({ input: 1 }));
  await add(new Date(now - 40 * DAY), used({ input: 2 }));
  await add(new Date(now - 91 * DAY), used({ input: 4 }));

  const day = await usageOf(mira, workspaceId, "24h");
  expect(day.starts).toHaveLength(24);
  expect(day.hasPrices).toBe(true);
  expect(day.rows).toMatchObject([
    {
      model: "priced",
      input: 200,
      cacheRead: 2000,
      cacheWrite: 80,
      cacheWriteHour: 100,
      output: 20,
    },
    { model: "unknown", input: 8, cost: null, saved: null },
  ]);
  expect(day.rows[0]?.cost).toBeCloseTo(2 + 2 + 1 + 2 + 1);
  expect(day.rows[0]?.saved).toBeCloseTo(18);
  expect(day.starts).toContain(day.rows[0]?.start);
  for (const [period, bars, rows] of [
    ["7d", 7, 3],
    ["30d", 30, 3],
    ["90d", 90, 4],
  ] as const) {
    const it = await usageOf(mira, workspaceId, period);
    expect([it.starts.length, it.rows.length]).toEqual([bars, rows]);
    for (const { start } of it.rows) {
      expect(it.starts).toContain(start);
    }
  }

  const offline = startApp({ gitHubMirror: "http://127.0.0.1:9" });
  const again = await browser(offline).send(
    "POST",
    `/api/workspaces/${workspaceId}/plan-usage`,
    { period: "24h" },
    { cookie: mira.cookie() },
  );
  expect(endpoints.planUsage.output.parse(await again.json())).toMatchObject({
    hasPrices: false,
    rows: [{ model: "priced", input: 200, cost: null }, { model: "unknown" }],
  });
});

it("has the computer read again once, when its person asks another process for it", async () => {
  const { mira, workspaceId, deviceId, line } = await bareDesk(origin);
  const isReading = async () =>
    (await usageOf(mira, workspaceId)).plans.map(({ device }) => device.isReading);
  expect(await isReading()).toEqual([false]);
  const ana = await person("Ana");
  await join(mira, workspaceId, ana);
  expect(await ana.call(endpoints.refreshDevice, { workspaceId, deviceId }, null)).toMatchObject({
    status: 404,
  });
  expect(await isReading()).toEqual([false]);

  await mira.ask(endpoints.refreshDevice, { workspaceId, deviceId }, null);
  expect(await isReading()).toEqual([true]);
  await line.next("report");
  await line.next("ping");
  expect(line.heard.filter(({ type }) => type === "report")).toEqual([]);
  line.offer(["bare"]);
  await vi.waitFor(async () => expect(await isReading()).toEqual([false]));
});

it("can be asked again when the computer went offline or never answered", async () => {
  const { mira, workspaceId, deviceId, device, line } = await bareDesk(origin);
  const refresh = () => mira.ask(endpoints.refreshDevice, { workspaceId, deviceId }, null);
  const isReading = async () =>
    (await usageOf(mira, workspaceId)).plans.map(({ device: { isReading: it } }) => it);
  await refresh();
  await line.next("report");
  await unrestricted((tx) =>
    tx.device.updateMany({
      where: { id: deviceId },
      data: { askedAt: new Date(Date.now() - 31_000) },
    }),
  );
  expect(await isReading()).toEqual([false]);
  // The process that holds the connection has to see that too, which takes it a second.
  await sleep(3000);
  await refresh();
  await line.next("report");
  expect(await isReading()).toEqual([true]);

  await line.hangUp();
  expect(await isReading()).toEqual([false]);
  const next = await device.dial();
  await vi.waitFor(async () => {
    const [plan] = (await usageOf(mira, workspaceId)).plans;
    expect(plan?.device).toMatchObject({ isOnline: true, isReading: false });
  });
  await refresh();
  await next.next("report");
});

it("shows what is left of each plan to its person", async () => {
  const { mira, workspaceId, line } = await bareDesk(origin);
  const limits = {
    readAt: "2026-12-29T10:00:00.000Z",
    windows: [{ label: "Session", minutes: 300, used: 38, resetsAt: "2026-12-29T12:10:00.000Z" }],
  };
  line.offer(["bare"], limits);
  await vi.waitFor(async () =>
    expect((await usageOf(mira, workspaceId)).plans).toMatchObject([
      { harness: "scripted", limits, device: { isOnline: true } },
    ]),
  );
  await line.hangUp();
  expect((await usageOf(mira, workspaceId)).plans).toMatchObject([
    { limits, device: { isOnline: false } },
  ]);
});
