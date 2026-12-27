import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import { callApi, confirm, MODELS, pickModel, test, workspaceIn } from "./person.ts";

async function signIn(page: Page, name: string) {
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Account name").fill(name);
  await expect(dialog.getByRole("combobox")).toHaveCount(0);
  await expect(dialog.getByLabel(/Client ID/u)).toHaveCount(0);
  await dialog.getByRole("button", { name: "Continue", exact: true }).click();
  await dialog.getByRole("button", { name: "Continue to sign in" }).click();
  await expect(page.getByText(name, { exact: false })).toBeVisible();
  await expect(page).not.toHaveURL(/sign-in=/u);
  await expect(page.getByText(/mail\.read/u)).toHaveCount(0);
}

test("connect mail, choose the agent's tools, revoke and reconnect", async ({
  team: { mira, ana, workspace },
}) => {
  const workspaceId = workspaceIn(workspace);
  const agentId = randomUUID();
  await pickModel(mira, workspace, "teammate");
  await callApi(
    mira,
    endpoints.createAgent,
    { workspaceId, agentId },
    {
      name: "Finance",
      face: "📬",
      instructions: "Prepare payroll",
      model: (await callApi(mira, endpoints.modelChoices, { workspaceId }, null)).default,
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
  await signIn(mira, "Team mail");
  await ana.goto(workspace + "/connections/servers");
  await expect(ana.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(ana.getByText(/Team mail/u)).toHaveCount(0);
  await expect(ana.getByRole("button", { name: "Add server" })).toHaveCount(0);
  await ana.getByRole("button", { name: "Connect", exact: true }).click();
  await signIn(ana, "Personal mail");
  await mira.goto(workspace + "/agents/" + agentId + "/settings/tools");
  await expect(mira.getByText("Workspace default · Team mail")).toBeVisible();
  await mira.getByRole("switch", { name: "send" }).click();
  await mira.getByRole("button", { name: "Save tools" }).click();
  await expect(mira.getByText("Tools saved.")).toBeVisible();
  await mira.reload();
  await expect(mira.getByRole("switch", { name: "send" })).toBeChecked();
  await mira.getByRole("button", { name: "Connect", exact: true }).click();
  await signIn(mira, "Finance mail");
  await expect(mira).toHaveURL(workspace + "/agents/" + agentId + "/settings/tools");
  await expect(mira.getByRole("combobox", { name: "Mail · send" })).toContainText("Ask");
  await ana.goto(workspace + "/agents/" + agentId);
  const message = ana.getByRole("textbox", { name: "Message" });
  await message.fill("Use mail send");
  await message.press("Enter");
  const card = ana.getByRole("group", { name: "Finance: Mail · send" });
  await expect(card.getByText("Finance mail")).toBeVisible();
  await expect(card.getByText("May figures")).toBeVisible();
  await expect(card.getByText(/Sales/u)).toBeVisible();
  await card.getByRole("button", { name: "Allow once" }).press("Enter");
  await expect(card.getByText("Delivered")).toBeVisible();
  await ana.reload();
  await expect(card.getByText("Delivered")).toBeVisible();
  await mira.getByRole("button", { name: "Revoke" }).click();
  await confirm(mira, "Revoke");
  await expect(mira.getByText(/Reconnect needed/u)).toBeVisible();
  await expect(mira.getByText("Workspace default · Team mail")).toHaveCount(0);
  await expect(mira.getByText("Reconnect Finance mail to use send")).toBeVisible();
  await expect(mira.getByRole("button", { name: "Remove send" })).toBeVisible();
  await mira.getByRole("button", { name: "Reconnect" }).click();
  await signIn(mira, "Finance mail again");
  await mira.getByRole("button", { name: "Use workspace default" }).click();
  await confirm(mira, "Use workspace default");
  await expect(mira.getByText("Workspace default · Team mail")).toBeVisible();
});

test("asks for a key only when needed and sends saved headers", async ({
  solo: { page, workspace },
}) => {
  await page.goto(workspace + "/connections/servers");
  const dialog = page.getByRole("dialog");
  const add = async (kind: string) => {
    await page.getByRole("button", { name: "Add server" }).click();
    await dialog.getByLabel("Server name").fill(kind);
    await dialog.getByLabel("Server address").fill(MODELS + "/mail/" + kind);
  };
  const submit = async (name: string) => {
    await dialog.getByRole("button", { name: "Add server" }).click();
    await page.getByRole("button", { name: "Connect", exact: true }).first().click();
    await dialog.getByLabel("Account name").fill(name);
    await dialog.getByRole("button", { name: "Continue" }).click();
  };
  await add("key");
  await submit("Key account");
  await dialog.getByLabel("Key", { exact: true }).fill("scripted-key");
  await dialog.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByText(/Key account/u)).toBeVisible();
  await add("header");
  await dialog.getByRole("button", { name: "Add header" }).click();
  await dialog.getByLabel("Header name").fill("X-API-Key");
  await dialog.getByLabel("Value").fill("invisible-header");
  await submit("Header account");
  await expect(page.getByText(/Header account/u)).toBeVisible();
  await expect(page.getByText("invisible-header")).toHaveCount(0);
  await page.goto(workspace + "/connections/servers?sign-in=failed");
  await expect(page.getByText(/Sign-in did not finish/u)).toBeVisible();
  await expect(page).toHaveURL(workspace + "/connections/servers");
  await page.reload();
  await expect(page.getByText(/Sign-in did not finish/u)).toHaveCount(0);
});
