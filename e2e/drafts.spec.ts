import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import { databaseUrl, runSql } from "../scripts/fresh-database.mjs";
import { callApi, pickModel, test, workspaceIn } from "./person.ts";

const written = {
  name: "send-order",
  description: "Sends an order.",
  body: "1. Send it.",
};

/** A thread of Mira, as if they had recorded something in it without a computer. */
async function taught(mira: Page, workspace: string) {
  await pickModel(mira, workspace, "works");
  const workspaceId = workspaceIn(workspace);
  const { default: model } = await callApi(mira, endpoints.modelChoices, { workspaceId }, null);
  const agentId = crypto.randomUUID();
  const agent = { name: "Desk", face: "🧮", instructions: "Order supplies.", model };
  await callApi(
    mira,
    endpoints.createAgent,
    { workspaceId, agentId },
    { ...agent, skillIds: [], access: { kind: "private" } },
  );
  const conversationId = crypto.randomUUID();
  const begin = { files: [], skills: [], agentId, shared: false, question: "Begin" };
  await callApi(mira, endpoints.ask, { workspaceId, conversationId }, begin);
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
  await callApi(mira, endpoints.discardRecording, other.target, null);
  await mira.getByRole("button", { name: "Save" }).click();
  await expect(unavailable(mira)).toBeVisible();
  await expect(mira.getByLabel("Your text")).toHaveValue(/Orders what the kitchen needs\./u);
  await expect(mira.getByRole("button", { name: "Save" })).toHaveCount(0);
});
