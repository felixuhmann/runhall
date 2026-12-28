import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import { callApi, pickModel, workspaceIn } from "./person.ts";

/** An agent for everyone, or only for whoever has this window. Without a model it cannot work. */
export async function newAgent(
  page: Page,
  workspace: string,
  name: string,
  kind: "public" | "private" = "public",
  model = "issue-worker",
) {
  const target = { workspaceId: workspaceIn(workspace), agentId: randomUUID() };
  await callApi(page, endpoints.createAgent, target, {
    name,
    face: kind === "public" ? "🦊" : "🔭",
    instructions: "Help.",
    model: model === "" ? null : await pickModel(page, workspace, model),
    skillIds: [],
    access: kind === "public" ? { kind, reads: [], edits: [] } : { kind },
  });
  return target.agentId;
}

/** An agent that makes the calls a message lists, step by step. */
export async function withDesk(page: Page, workspace: string) {
  const agentId = await newAgent(page, workspace, "Desk", "public", "follows");
  return { workspaceId: workspaceIn(workspace), agentId, path: `${workspace}/agents/${agentId}` };
}

export async function say(page: Page, ...steps: Array<Array<{ name: string; input: object }>>) {
  const box = page.getByRole("textbox", { name: "Message" });
  await box.fill(`Work. Calls: ${JSON.stringify(steps)}`);
  await box.press("Enter");
}
