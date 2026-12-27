import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import { callApi, workspaceIn, confirm, MODELS, pickModel, test } from "./person.ts";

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
  await pickModel(mira, workspace, "teammate");
  await mira.goto(workspace + "/agents");
  await mira.getByRole("button", { name: "New agent" }).click();
  await mira.getByLabel("Name", { exact: true }).fill("Finance");
  await mira.getByLabel("Instructions").fill("Prepare payroll");
  await mira.getByRole("button", { name: "Create agent" }).click();
  await expect(mira.getByRole("heading", { name: "Finance", level: 1 })).toBeVisible();
  const agentPath = new URL(mira.url()).pathname;
  await mira.goto(workspace + "/inbox");
  await mira.getByRole("link", { name: "Connections", exact: true }).click();
  await mira.getByRole("link", { name: "MCP servers" }).click();
  await mira.getByRole("button", { name: "Add server" }).click();
  const dialog = mira.getByRole("dialog");
  await dialog.getByLabel("Server name").fill("Mail");
  await dialog.getByLabel("Server address").fill(MODELS + "/mail");
  await dialog.getByRole("button", { name: "Add server" }).click();
  await mira.getByRole("button", { name: "Connect", exact: true }).last().click();
  await signIn(mira, "Team mail");
  await ana.goto(workspace + "/connections/mcp-servers");
  await expect(ana.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(ana.getByText(/Team mail/u)).toHaveCount(0);
  await expect(ana.getByRole("button", { name: "Add server" })).toHaveCount(0);
  await ana.getByRole("button", { name: "Connect", exact: true }).click();
  await signIn(ana, "Personal mail");
  await mira.goto(agentPath + "/settings/tools");
  await expect(mira.getByText("Workspace default · Team mail")).toBeVisible();
  await mira.getByRole("switch", { name: "send" }).click();
  await mira.getByRole("button", { name: "Save tools" }).click();
  await expect(mira.getByText("Tools saved.")).toBeVisible();
  await mira.reload();
  await expect(mira.getByRole("switch", { name: "send" })).toBeChecked();
  await mira.getByRole("button", { name: "Connect", exact: true }).click();
  await signIn(mira, "Finance mail");
  await expect(mira).toHaveURL(agentPath + "/settings/tools");
  await expect(mira.getByRole("combobox", { name: "Mail · send" })).toContainText("Ask");
  await ana.goto(agentPath);
  const message = ana.getByRole("textbox", { name: "Message" });
  await message.fill("Use mail send");
  await message.press("Enter");
  const card = ana.getByRole("group", { name: "Finance: Mail · send" });
  await expect(card.getByText("Finance mail")).toBeVisible();
  await expect(card.getByText("Agent account · Finance mail")).toBeVisible();
  await expect(card.locator("dt")).toHaveText(["subject · Text", "copies · JSON", "draft · JSON"]);
  await expect(card.locator("dd")).toHaveText(["May figures", '["Finance","Sales"]', "false"]);
  const thread = ana.url();
  await ana.goto(workspace + "/inbox");
  await expect(card.getByText("Finance mail")).toBeVisible();
  await card.getByRole("button", { name: "Allow once" }).press("Enter");
  await expect(ana.getByText("You are all caught up")).toBeVisible();
  await ana.goto(thread);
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
  await page.goto(workspace + "/connections/mcp-servers");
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
  await page.goto(workspace + "/connections/mcp-servers?sign-in=failed");
  await expect(page.getByText(/Sign-in did not finish/u)).toBeVisible();
  await expect(page).toHaveURL(workspace + "/connections/mcp-servers");
  await page.reload();
  await expect(page.getByText(/Sign-in did not finish/u)).toHaveCount(0);
});

test("previews a plugin, adds the selected server and shows its skills separately", async ({
  solo: { page, workspace },
}) => {
  const repo = "test/plugin-" + crypto.randomUUID();
  const schema = "https://agent-plugins.org/schemas/1.1.0/";
  const url = MODELS + "/mail/skills";
  const publish = async (text: string) => {
    const response = await page.request.put(
      "http://127.0.0.1:" + process.env.E2E_GITHUB_PORT + "/" + repo + "/main",
      {
        data: {
          "plugin.json": JSON.stringify({
            name: "post-office",
            $schema: schema + "plugin.schema.json",
          }),
          "mcp.json": JSON.stringify({
            $schema: schema + "mcp.schema.json",
            mcpServers: { Mail: { type: "streamable-http", url }, Unsupported: { type: "stdio" } },
          }),
          "skills/letters/SKILL.md":
            "---\nname: letters\ndescription: Write letters\nrequires: [Mail]\n---\n" + text,
        },
      },
    );
    expect(response.ok()).toBe(true);
  };
  const preview = async () => {
    await page.goto(workspace + "/connections/mcp-servers");
    await page.getByRole("link", { name: "Add plugin" }).click();
    await page.getByLabel("Link", { exact: true }).fill("https://github.com/" + repo);
    await page.getByRole("button", { name: "Show plugin" }).click();
  };
  await publish("Write the address.");
  await preview();
  await expect(page.getByRole("heading", { name: "Add plugin" })).toBeVisible();
  await expect(page.getByText("Write the address.")).toBeVisible();
  await expect(page.getByText(url)).toBeVisible();
  await expect(page.getByText(/Unsupported/u)).toBeVisible();
  const select = page.getByRole("switch", { name: "Add server Mail" });
  await expect(select).not.toBeChecked();
  await select.press("Space");
  await page.getByRole("button", { name: "Install selected" }).click();
  await page.waitForURL(workspace + "/connections/mcp-servers");
  await expect(page.getByText(/Plugin · post-office/u)).toBeVisible();
  await expect(page.getByText(/Installed letters and Mail/u)).toBeVisible();
  await preview();
  await expect(page.getByText("Same", { exact: true })).toHaveCount(2);
  await expect(page.getByRole("switch", { name: /server Mail/u })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Install selected" })).toBeDisabled();
  await publish("Write the address and date.");
  await preview();
  await expect(page.getByText("Changed", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "See what changes" }).click();
  await expect(page.getByRole("dialog").getByText(/Write the address and date/u)).toBeVisible();
  await page.getByRole("button", { name: "Apply update" }).click();
  await expect(page.getByText("Same", { exact: true })).toHaveCount(2);
  await page.getByRole("link", { name: "Skills", exact: true }).first().click();
  await expect(page.getByText("Needs Mail", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "letters", exact: true }).click();
  await expect(page.getByText("Needs Mail", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Account name").fill("Personal mail");
  await dialog.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Needs Mail", { exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Skills", exact: true }).first().click();
  await expect(page.getByRole("link", { name: "letters" })).toBeVisible();
  const server = page.getByRole("region", { name: "From servers" });
  await expect(server.getByText("postage")).toBeVisible();
  await expect(server.getByText("Mail · Personal mail")).toBeVisible();
  await expect(server.getByText("Read only")).toBeVisible();
  await expect(server.getByRole("link")).toHaveCount(0);
  await page.reload();
  await page.getByRole("searchbox").fill("rates");
  await expect(server.getByText("postage")).toBeVisible();
  await expect(page.getByRole("link", { name: "letters" })).toHaveCount(0);
});

test("someone who uses a public agent sees whom to ask for a missing server account", async ({
  team: { mira, ana, workspace },
}) => {
  const workspaceId = workspaceIn(workspace);
  const serverId = crypto.randomUUID();
  const agentId = crypto.randomUUID();
  const id = crypto.randomUUID();
  await callApi(
    mira,
    endpoints.addServer,
    { workspaceId, serverId },
    { name: "Gmail", address: MODELS + "/mail", headers: {} },
  );
  await callApi(
    mira,
    endpoints.installSkills,
    { workspaceId },
    {
      from: {
        kind: "upload",
        files: [
          {
            path: "SKILL.md",
            content: btoa(
              "---\nname: letters\ndescription: Write letters\nmetadata:\n  requires: Gmail\n---\nPost a letter.",
            ),
          },
        ],
      },
      skills: [{ id, path: "", base: null }],
      servers: [],
      isMine: false,
    },
  );
  await callApi(
    mira,
    endpoints.createAgent,
    { workspaceId, agentId },
    {
      name: "Finance",
      face: "📬",
      instructions: "Prepare payroll",
      model: null,
      skillIds: [id],
      access: { kind: "public", reads: [], edits: [] },
    },
  );
  const url = workspace + "/connections/skills/" + id + "/agents";
  await ana.goto(url);
  await expect(ana.getByText("Needs Gmail")).toBeVisible();
  await expect(ana.getByText("Ask someone who can edit Finance to connect it.")).toBeVisible();
  await expect(ana.getByRole("button", { name: "Connect", exact: true })).toHaveCount(0);
  await mira.goto(url);
  await mira.getByRole("button", { name: "Connect", exact: true }).click();
  const dialog = mira.getByRole("dialog", { name: "Connect for Finance" });
  await dialog.getByLabel("Account name").fill("Finance mail");
  await dialog.getByRole("button", { name: "Continue", exact: true }).click();
  await dialog.getByRole("button", { name: "Continue to sign in" }).click();
  await expect(mira.getByText("Account connected.")).toBeVisible();
  await expect(mira).toHaveURL(url);
  await expect(mira.getByText("Needs Gmail")).toBeVisible();
  await ana.reload();
  await expect(
    ana.getByText("Ask someone who can edit Finance to choose its tools."),
  ).toBeVisible();
  await mira.getByRole("link", { name: "Choose its tools" }).click();
  await expect(mira).toHaveURL(workspace + "/agents/" + agentId + "/settings/tools");
  await mira.getByRole("switch", { name: "read", exact: true }).click();
  await mira.getByRole("button", { name: "Save tools" }).click();
  await expect(mira.getByText("Tools saved.")).toBeVisible();
  await mira.goto(url);
  await expect(mira.getByRole("switch", { name: "Finance" })).toBeVisible();
  await expect(mira.getByText("Needs Gmail")).toHaveCount(0);
  await ana.reload();
  await expect(ana.getByRole("switch", { name: "Finance" })).toBeVisible();
  await expect(ana.getByText("Needs Gmail")).toHaveCount(0);
  await expect(ana.getByText("Finance mail")).toHaveCount(0);
  await ana.goto(workspace + "/connections/skills/" + id);
  await expect(ana.getByText("Needs Gmail")).toBeVisible();
  await expect(ana.getByText("More from its SKILL.md")).toHaveCount(0);
});
