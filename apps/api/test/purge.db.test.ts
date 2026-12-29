import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { createApp } from "../src/controllers/app.ts";
import {
  addIssue,
  addPage,
  DAY,
  found,
  options,
  person,
  stored,
  trashedDaysAgo,
  unrestricted,
} from "./harness.ts";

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

it("deletes an issue 30 days after it went to Trash, with its history", async () => {
  const owner = await person("Owner");
  const workspaceId = await found(owner);
  const input = { body: "", status: "todo", priority: "none", assigneeId: null } as const;
  for (const title of ["Old", "Recent"]) {
    const id = randomUUID();
    const issue = {
      ...input,
      id,
      title,
      dueOn: null,
      parent: null,
      labelIds: [],
      assignment: null,
      dealId: null,
      companyId: null,
    };
    const { number } = await owner.ask(endpoints.createIssue, { workspaceId }, issue);
    await owner.ask(endpoints.trashIssue, { workspaceId, number: String(number) }, null);
  }
  const daysAgo = (number: number, days: number) =>
    unrestricted((tx) =>
      tx.issue.updateMany({
        where: { workspaceId, number },
        data: { trashedAt: new Date(Date.now() - days * DAY) },
      }),
    );
  await daysAgo(1, 30.01);
  await daysAgo(2, 29.99);
  const stop = start();
  await vi.waitFor(async () => expect((await stored(workspaceId)).issues).toHaveLength(1));
  const { issues, issueRevisions, workEvents } = await stored(workspaceId);
  expect(issues[0]?.number).toBe(2);
  expect(issueRevisions.map(({ title }) => title)).toEqual(["Recent"]);
  expect(workEvents).toHaveLength(1);
  await stop();
});

it("deletes a project 30 days after it went to Trash, and keeps its issue", async () => {
  const owner = await person("Owner");
  const workspaceId = await found(owner);
  const [projectId, id] = [randomUUID(), randomUUID()];
  await owner.ask(
    endpoints.createIssue,
    { workspaceId },
    {
      id,
      title: "Kept",
      body: "",
      status: "todo",
      priority: "none",
      assigneeId: null,
      dueOn: null,
      parent: null,
      labelIds: [],
      assignment: null,
      dealId: null,
      companyId: null,
    },
  );
  const trashedAt = new Date(Date.now() - 30.01 * DAY);
  await unrestricted(async (tx) => {
    await tx.project.createMany({
      data: {
        workspaceId,
        id: projectId,
        kind: "project",
        name: "Old",
        status: "backlog",
        trashedAt,
      },
    });
    await tx.issue.updateMany({ where: { id }, data: { projectId } });
  });
  const stop = start();
  await vi.waitFor(async () =>
    expect(await unrestricted((tx) => tx.project.count({ where: { id: projectId } }))).toBe(0),
  );
  expect((await stored(workspaceId)).issues).toMatchObject([{ id, projectId: null }]);
  await stop();
});

it("deletes a company, its deal and a contact 30 days after they went to Trash, and keeps the work", async () => {
  const owner = await person("Owner");
  const workspaceId = await found(owner);
  const issue = await addIssue(owner, workspaceId);
  const trashedAt = new Date(Date.now() - 30.01 * DAY);
  const [companyId, dealId] = [randomUUID(), randomUUID()];
  await unrestricted(async (tx) => {
    await tx.company.createMany({
      data: { workspaceId, id: companyId, name: "Old", relationship: "other", trashedAt },
    });
    const stage = await tx.dealStage.findFirstOrThrow({ where: { workspaceId } });
    await tx.deal.createMany({
      data: {
        workspaceId,
        id: dealId,
        name: "Old",
        description: "",
        companyId,
        stageId: stage.id,
        addedOn: trashedAt,
        trashedAt,
        trashedWithCompany: true,
      },
    });
    await tx.project.createMany({
      data: {
        workspaceId,
        id: randomUUID(),
        kind: "project",
        name: "Pilot",
        status: "backlog",
        companyId,
      },
    });
    await tx.issue.updateMany({ where: { id: issue.id }, data: { companyId, dealId } });
    await tx.contact.createMany({
      data: { workspaceId, id: randomUUID(), name: "Old", doNotContact: false, trashedAt },
    });
  });
  const stop = start();
  await vi.waitFor(async () =>
    expect(
      await unrestricted(async (tx) => [
        await tx.company.count({ where: { workspaceId } }),
        await tx.contact.count({ where: { workspaceId } }),
        await tx.deal.count({ where: { workspaceId } }),
      ]),
    ).toEqual([0, 0, 0]),
  );
  await expect(
    unrestricted(async (tx) => [
      await tx.project.findMany({ where: { workspaceId }, select: { companyId: true } }),
      await tx.issue.findMany({
        where: { workspaceId },
        select: { companyId: true, dealId: true },
      }),
    ]),
  ).resolves.toEqual([[{ companyId: null }], [{ companyId: null, dealId: null }]]);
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
