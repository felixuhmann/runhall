import { setTimeout as sleep } from "node:timers/promises";
import { endpoints } from "@company/shared";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { createApp } from "../src/controllers/app.ts";
import { addPage, DAY, env, found, person, trashedDaysAgo, unrestricted } from "./harness.ts";

const start = (databaseUrl: string) => {
  const { startJobs, close } = createApp({
    baseUrl: env.BASE_URL,
    authSecret: env.AUTH_SECRET,
    encryptionSecret: env.ENCRYPTION_KEY,
    privateModelOrigins: [],
    mailer: { send: () => Promise.resolve() },
    rateLimit: false,
    databaseUrl,
  });
  const stop = startJobs();
  return async () => {
    stop();
    await close();
  };
};

const exists = (id: string) =>
  unrestricted(async (tx) => (await tx.page.count({ where: { id } })) === 1);

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("deletes expired pages when the API starts and every day after", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const owner = await person("Owner");
  const workspaceId = await found(owner);
  const [first, second, recent] = [
    await addPage(owner, workspaceId),
    await addPage(owner, workspaceId),
    await addPage(owner, workspaceId),
  ];
  const child = await addPage(owner, workspaceId, { parentId: first.id });
  await trashedDaysAgo(first.id, 30.01);
  await trashedDaysAgo(recent.id, 29.99);
  const stop = start(env.DATABASE_URL);
  await vi.waitUntil(async () => !(await exists(first.id)));

  await trashedDaysAgo(second.id, 30.01);
  vi.advanceTimersByTime(DAY);
  await vi.waitUntil(async () => !(await exists(second.id)));
  await expect(exists(recent.id)).resolves.toBe(true);
  await expect(owner.ask(endpoints.page, { workspaceId, pageId: child.id }, null)).resolves.toEqual(
    { ...child, parentId: null },
  );
  await stop();
});

it("logs a failure and keeps running", async () => {
  const log = vi.spyOn(console, "error").mockReturnValue();
  const stop = start("postgresql://nobody@127.0.0.1:1/nowhere");
  await vi.waitUntil(() => log.mock.calls.length > 0, { timeout: 10_000 });
  expect(log.mock.calls[0]?.[0]).toBe("Deleting expired pages failed");
  // An unhandled rejection would fail this file.
  await sleep(50);
  await stop();
});
