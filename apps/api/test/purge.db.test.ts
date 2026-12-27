import { endpoints } from "@company/shared";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { createApp } from "../src/controllers/app.ts";
import { addPage, DAY, found, options, person, trashedDaysAgo, unrestricted } from "./harness.ts";

const start = (databaseUrl = options.databaseUrl) => {
  const { startJobs, close } = createApp({ ...options, databaseUrl });
  const stop = startJobs();
  return async () => {
    stop();
    await close();
  };
};

const HOUR = 60 * 60 * 1000;

const exists = (id: string) =>
  unrestricted(async (tx) => (await tx.page.count({ where: { id } })) === 1);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("deletes expired pages when the API starts and every hour after", async () => {
  const owner = await person("Owner");
  const workspaceId = await found(owner);
  const [first, second] = [await addPage(owner, workspaceId), await addPage(owner, workspaceId)];
  await trashedDaysAgo(first.id, 30.01);
  const stop = start();
  await vi.waitFor(() => expect(exists(first.id)).resolves.toBe(false));

  await trashedDaysAgo(second.id, 30.01);
  vi.advanceTimersByTime(HOUR);
  await vi.waitFor(() => expect(exists(second.id)).resolves.toBe(false));
  await stop();
});

it("deletes a file that nobody sent for a day", async () => {
  const owner = await person("Owner");
  const workspaceId = await found(owner);
  const { id } = await owner.upload(workspaceId, "a.csv", "1");
  await unrestricted((tx) =>
    tx.file.updateMany({ where: { id }, data: { createdAt: new Date(Date.now() - DAY) } }),
  );
  const stop = start();
  await vi.waitFor(async () => {
    const file = { workspaceId, fileId: id };
    expect((await owner.call(endpoints.downloadFile, file, null)).status).toBe(404);
  });
  await stop();
});

it("logs a failure and tries again an hour later", async () => {
  const log = vi.spyOn(console, "error").mockReturnValue();
  const stop = start("postgresql://nobody@127.0.0.1:1/nowhere");
  await vi.waitUntil(() => log.mock.calls.length === 1, { timeout: 30_000 });
  vi.advanceTimersByTime(HOUR);
  await vi.waitUntil(() => log.mock.calls.length === 2, { timeout: 30_000 });
  for (const [line] of log.mock.calls) {
    expect(line).toBe("Deleting what has expired failed");
  }
  await stop();
});
