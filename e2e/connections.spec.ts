import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import { callApi, confirm, MODELS, test, workspaceIn } from "./person.ts";

async function pasteKey(page: Page, label: string) {
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Account label").fill(label);
  await dialog.getByRole("combobox").click();
  await page.getByRole("option", { name: "API key" }).click();
  await dialog.getByLabel("API key").fill("scripted-mail-key");
  await dialog.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Label: " + label, { exact: false })).toBeVisible();
}

test("connect mail, choose the agent's tools, revoke and reconnect", async ({
  team: { mira, ana, workspace },
}) => {
  const workspaceId = workspaceIn(workspace);
  const agentId = randomUUID();
  await callApi(
    mira,
    endpoints.createAgent,
    { workspaceId, agentId },
    {
      name: "Finance",
      face: "📬",
      instructions: "Prepare payroll",
      model: null,
      access: { kind: "public", reads: [], edits: [] },
    },
  );
  await mira.goto(workspace + "/inbox");
  await mira.getByRole("link", { name: "Connections", exact: true }).click();
  await mira.getByRole("button", { name: "Add server" }).click();
  const dialog = mira.getByRole("dialog");
  await dialog.getByLabel("Server name").fill("Mail");
  await dialog.getByLabel("Server address").fill(MODELS + "/mail");
  await dialog.getByRole("button", { name: "Add server" }).click();
  await mira.getByRole("button", { name: "Connect", exact: true }).last().click();
  await pasteKey(mira, "Team mail");
  await ana.goto(workspace + "/connections/servers");
  await expect(ana.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(ana.getByText(/Team mail/u)).toHaveCount(0);
  await expect(ana.getByRole("button", { name: "Add server" })).toHaveCount(0);
  await ana.getByRole("button", { name: "Connect", exact: true }).click();
  await ana.getByLabel("Account label").fill("Personal mail");
  await ana.getByRole("button", { name: "Sign in", exact: true }).click();
  await ana.getByRole("button", { name: "Continue to sign in" }).click();
  await expect(ana.getByText(/Label: Personal mail/u)).toBeVisible();
  await mira.goto(workspace + "/agents/" + agentId + "/settings/tools");
  await expect(mira.getByText("Workspace default · Team mail")).toBeVisible();
  await mira.getByRole("switch", { name: "send" }).click();
  await mira.getByRole("button", { name: "Save tools" }).click();
  await expect(mira.getByText("Tools saved.")).toBeVisible();
  await mira.reload();
  await expect(mira.getByRole("switch", { name: "send" })).toBeChecked();
  await mira.getByRole("button", { name: "Connect", exact: true }).click();
  await pasteKey(mira, "Finance mail");
  await mira.getByRole("button", { name: "Revoke" }).click();
  await confirm(mira, "Revoke");
  await expect(mira.getByText(/Reconnect needed/u)).toBeVisible();
  await expect(mira.getByText("Workspace default · Team mail")).toHaveCount(0);
  await mira.getByRole("button", { name: "Reconnect" }).click();
  await pasteKey(mira, "Finance mail again");
  await mira.getByRole("button", { name: "Use workspace default" }).click();
  await confirm(mira, "Use workspace default");
  await expect(mira.getByText("Workspace default · Team mail")).toBeVisible();
});
