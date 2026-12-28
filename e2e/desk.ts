import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import { callApi, pickModel, workspaceIn } from "./person.ts";

/** An agent that makes the calls a message lists, step by step. */
export async function withDesk(page: Page, workspace: string) {
  const workspaceId = workspaceIn(workspace);
  await pickModel(page, workspace, "follows");
  const { default: model } = await callApi(page, endpoints.modelChoices, { workspaceId }, null);
  const agentId = randomUUID();
  await callApi(
    page,
    endpoints.createAgent,
    { workspaceId, agentId },
    {
      name: "Desk",
      face: "🧾",
      instructions: "Look after the work.",
      model,
      skillIds: [],
      access: { kind: "public", reads: [], edits: [] },
    },
  );
  return { workspaceId, agentId, path: `${workspace}/agents/${agentId}` };
}

export async function say(page: Page, ...steps: Array<Array<{ name: string; input: object }>>) {
  const box = page.getByRole("textbox", { name: "Message" });
  await box.fill(`Work. Calls: ${JSON.stringify(steps)}`);
  await box.press("Enter");
}
