import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import { databaseUrl, runSql } from "../scripts/fresh-database.mts";
import {
  allowError,
  callApi,
  confirm,
  delayAnswer,
  pickModel,
  test,
  workspaceIn,
} from "./person.ts";

const written = {
  name: "send-order",
  description: "Sends an order.",
  body: "1. Send it.",
};

/** A thread of Mira, as if they had recorded something in it without a computer. */
async function taught(mira: Page, workspace: string) {
  await pickModel(mira, workspace, "works");
  const workspaceId = workspaceIn(workspace);
  const { default: model } = await callApi(mira, api.models.listChoices, { workspaceId }, null);
  const agentId = crypto.randomUUID();
  const agent = { name: "Desk", face: "🧮", instructions: "Order supplies.", model };
  await callApi(
    mira,
    api.agents.create,
    { workspaceId, agentId },
    { ...agent, skillIds: [], access: { kind: "private" } },
  );
  const conversationId = crypto.randomUUID();
  const begin = { files: [], skills: [], agentId, shared: false, question: "Begin" };
  await callApi(mira, api.conversations.ask, { workspaceId, conversationId }, begin);
  const thread = `${workspace}/agents/${agentId}/threads/${conversationId}`;
  return {
    thread,
    /** Returns the ID and the path of the draft. */
    draft: async (draft = written, question: string | null = null) => {
      const recordingId = crypto.randomUUID();
      await runSql(databaseUrl("runhall_test_e2e"), {
        text: `INSERT INTO recording (workspace_id, id, conversation_id, user_id, actions, draft, question)
          SELECT workspace_id, $1::uuid, id, private_to, $2::jsonb, $3::jsonb, $4 FROM conversation WHERE id = $5`,
        values: [
          recordingId,
          JSON.stringify([{ url: "https://shop.example", text: "Click the button “Send”" }]),
          JSON.stringify(draft),
          question,
          conversationId,
        ],
      });
      return { target: { workspaceId, recordingId }, path: `${thread}/drafts/${recordingId}` };
    },
  };
}

const unavailable = (page: Page) => page.getByRole("heading", { name: "This item is unavailable" });

test("a discarded draft is gone, and only text that was not saved stays to copy", async ({
  team: { mira, workspace },
}) => {
  const { thread, draft } = await taught(mira, workspace);
  const { path } = await draft();
  await mira.goto(path);
  await mira.getByRole("button", { name: "Discard" }).click();
  await mira.getByRole("alertdialog").getByRole("button", { name: "Discard" }).click();
  await mira.waitForURL(thread);
  await mira.goBack();
  await expect(unavailable(mira)).toBeVisible();
  await expect(mira.getByLabel("Your text")).toHaveCount(0);

  const other = await draft();
  await mira.goto(other.path);
  await mira.getByLabel("Description").fill("Orders what the kitchen needs.");
  await callApi(mira, api.recordings.discard, other.target, null);
  await mira.getByRole("button", { name: "Save" }).click();
  await expect(unavailable(mira)).toBeVisible();
  await expect(mira.getByLabel("Your text")).toHaveValue(/Orders what the kitchen needs\./u);
  await expect(mira.getByRole("button", { name: "Save" })).toHaveCount(0);
});

test("a draft with long words fits a phone and says what to correct", async ({
  team: { mira, workspace },
}) => {
  const { draft } = await taught(mira, workspace);
  await mira.setViewportSize({ width: 390, height: 844 });
  const long = "W".repeat(1024);
  const asking = await draft(written, "Is it https://shop.example/" + long + "?");
  const width = () => mira.evaluate(() => document.documentElement.scrollWidth);
  const fits = async () => {
    await expect(mira.getByRole("button", { name: "Discard" })).toBeInViewport();
    expect(await width()).toBe(390);
    const box = await mira.getByRole("textbox").first().boundingBox();
    expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(390);
  };
  await mira.goto(asking.path);
  await mira.getByRole("button", { name: "Discard" }).scrollIntoViewIfNeeded();
  await fits();

  const { path } = await draft({ ...written, description: long, body: "1. Send it.\n".repeat(80) });
  await mira.goto(path);
  const name = mira.getByLabel("Name", { exact: true });
  await name.fill("Wrong name");
  const save = mira.getByRole("button", { name: "Save" });
  await save.focus();
  await fits();
  await save.press("Enter");
  await expect(name).toBeFocused();
  await expect(name).toBeInViewport();
  await expect(mira.getByText(/^Use small letters and digits/u)).toBeInViewport();
});

test("an answer that was not sent is not lost on the way out", async ({
  team: { mira, workspace },
}) => {
  const { thread, draft } = await taught(mira, workspace);
  const { path } = await draft(written, "Which address do you use?");
  await mira.goto(path);
  const answer = mira.getByLabel("Which address do you use?");
  await answer.fill("The office");
  await mira.getByRole("link", { name: "Thread", exact: true }).click();
  await mira.getByRole("button", { name: "Keep editing" }).click();
  await expect(answer).toHaveValue("The office");
  await mira.getByRole("button", { name: "Skip" }).click();
  await expect(mira.getByLabel("Name", { exact: true })).toHaveValue("send-order");
  await mira.getByRole("link", { name: "Thread", exact: true }).click();
  await mira.waitForURL(thread);
});

test("many drafts stay behind one button", async ({ team: { mira, workspace } }) => {
  const { thread, draft } = await taught(mira, workspace);
  await mira.setViewportSize({ width: 390, height: 600 });
  const drafts = await Promise.all(Array.from({ length: 18 }, () => draft()));
  await mira.goto(thread);
  await mira.getByRole("button", { name: "Drafts (18)" }).click();
  await expect(mira.getByRole("menuitem")).toHaveCount(drafts.length);
  await mira.keyboard.press("End");
  await expect(mira.getByRole("menuitem").last()).toBeInViewport();
  await mira.keyboard.press("Enter");
  await mira.waitForURL(/\/drafts\/[^/]+$/u);
  await expect(mira.getByLabel("Name", { exact: true })).toHaveValue("send-order");
});

const endings = {
  saved: {
    method: "POST",
    end: (mira: Page) => mira.getByRole("button", { name: "Save" }).click(),
    says: "send-order is ready.",
  },
  discarded: {
    method: "DELETE",
    end: async (mira: Page) => {
      await mira.getByRole("button", { name: "Discard" }).click();
      await confirm(mira, "Discard");
    },
    says: "Draft discarded.",
  },
};

for (const [ending, { method, end, says }] of Object.entries(endings)) {
  test(`whoever leaves while a draft is ${ending} stays where they went`, async ({
    team: { mira, workspace },
  }) => {
    const { thread, draft } = await taught(mira, workspace);
    await draft();
    const agent = thread.slice(0, thread.indexOf("/threads/"));
    await mira.goto(agent);
    await mira.getByRole("link", { name: "Begin", exact: true }).click();
    await mira.waitForURL(thread);
    await mira.getByRole("button", { name: "Drafts (1)" }).click();
    await mira.getByRole("menuitem").click();
    const { arrived, release } = await delayAnswer(mira, method, "**/recordings/**");
    await end(mira);
    await arrived;
    await mira.goBack();
    await mira.waitForURL(thread);
    await mira.goBack();
    await mira.waitForURL(agent);
    release();
    await expect(mira.getByText(says)).toBeVisible();
    await expect(mira).toHaveURL(agent);
  });
}

test("whoever leaves while Done makes a draft stays where they went", async ({
  team: { mira, workspace },
}) => {
  const { thread, draft } = await taught(mira, workspace);
  const { target } = await draft();
  const desktop = "**/conversations/*/computer";
  const recording = { id: target.recordingId, milliseconds: 5000, actions: 1, isOver: true };
  // Nobody sees the picture while someone else has control, so it needs no computer.
  const driver = { name: "Ana Rivera", isYou: false, remainingMs: 60_000 };
  await mira.route(desktop, (route) =>
    route.fulfill({
      json: { state: "awake", isPublic: false, canDrive: true, driver, recording },
    }),
  );
  const saved = await callApi(mira, api.recordings.read, target, null);
  const finish = desktop + "/recordings/*";
  await mira.route(finish, (route) => route.fulfill({ json: saved }));
  const agent = thread.slice(0, thread.indexOf("/threads/"));
  const openThread = async () => {
    await mira.goto(agent);
    await mira.getByRole("link", { name: "Begin", exact: true }).click();
    await mira.waitForURL(thread);
    await mira.getByRole("button", { name: "Computer", exact: true }).click();
  };
  const done = mira.getByRole("button", { name: "Done" });
  await openThread();
  await done.click();
  await mira.waitForURL(`${thread}/drafts/${target.recordingId}`);

  await openThread();
  const held: Array<() => void> = [];
  await mira.route(finish, async (route) => {
    await new Promise<void>((resolve) => {
      held.push(resolve);
    });
    await route.fulfill({ json: saved });
  });
  const delivered = mira.waitForResponse(finish);
  await done.click();
  await expect.poll(() => held.length).toBe(1);
  await mira.goBack();
  await mira.waitForURL(agent);
  held.forEach((release) => {
    release();
  });
  await delivered;
  await expect(mira.waitForURL(/\/drafts\//u, { timeout: 1000 })).rejects.toThrow("Timeout");
});

test("drafts that did not load are not taken for none", async ({ team: { mira, workspace } }) => {
  const { thread, draft } = await taught(mira, workspace);
  await draft();
  const conversation = `/conversations/${thread.split("/").at(-1)}`;
  const list = `/api/workspaces/${workspaceIn(workspace)}${conversation}/recordings`;
  allowError(mira, `500 (Internal Server Error) at ${list}`);
  await mira.route("**" + list, (route) => route.fulfill({ status: 500, json: {} }));
  await mira.goto(thread);
  await expect(mira.getByText("The draft skills of this thread did not load.")).toBeVisible();
  await mira.unroute("**" + list);
  await mira.getByRole("button", { name: "Try again" }).click();
  await expect(mira.getByRole("button", { name: "Drafts (1)" })).toBeVisible();
  await expect(mira.getByText("The draft skills of this thread did not load.")).toHaveCount(0);
});
