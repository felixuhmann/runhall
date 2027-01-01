import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import {
  callApi,
  workspaceIn,
  confirm,
  delayAnswer,
  loseReloads,
  MODELS,
  pickModel,
  test,
} from "./person.ts";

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
  await mira.getByRole("button", { name: "Add MCP server" }).click();
  const dialog = mira.getByRole("dialog");
  await dialog.getByLabel("Server name").fill("Mail");
  await dialog.getByLabel("Server address").fill(MODELS + "/mail");
  await dialog.getByRole("button", { name: "Add server" }).click();
  await mira.getByRole("button", { name: "Connect", exact: true }).last().click();
  await signIn(mira, "Team mail");
  await ana.goto(workspace + "/connections/mcp-servers");
  await expect(ana.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(ana.getByText(/Team mail/u)).toHaveCount(0);
  await expect(ana.getByRole("button", { name: "Add MCP server" })).toHaveCount(0);
  await ana.getByRole("button", { name: "Connect", exact: true }).click();
  await signIn(ana, "Personal mail");
  await mira.goto(agentPath + "/settings/tools");
  await expect(mira.getByText("Workspace default · Team mail")).toBeVisible();
  await mira.getByRole("switch", { name: "send" }).click();
  // The screen shows what was saved, also when nothing loads after it.
  const agent = "**/agents/" + agentPath.split("/").at(-1);
  await loseReloads(mira, agent);
  await mira.getByRole("button", { name: "Save tools" }).click();
  await expect(mira.getByText("Tools saved.")).toBeVisible();
  await expect(mira.getByRole("switch", { name: "send" })).toBeChecked();
  await mira.unroute(agent);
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
    await page.getByRole("button", { name: "Add MCP server" }).click();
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

const url = MODELS + "/mail/skills";
/** Puts a plugin with the skill letters and the server Mail on GitHub, and other files with it. */
async function publish(page: Page, repo: string, text: string, files: Record<string, string> = {}) {
  const schema = "https://agent-plugins.org/schemas/1.1.0/";
  const servers = {
    Mail: { type: "streamable-http", url },
    Local: { type: "stdio" },
    Fixed: { type: "streamable-http", url, headers: { "X-Team": "forma" } },
  };
  const response = await page.request.put(
    "http://127.0.0.1:" + process.env.E2E_GITHUB_PORT + "/" + repo + "/main",
    {
      data: {
        "plugin.json": JSON.stringify({
          name: "post-office",
          $schema: schema + "plugin.schema.json",
        }),
        "mcp.json": JSON.stringify({ $schema: schema + "mcp.schema.json", mcpServers: servers }),
        "skills/letters/SKILL.md":
          "---\nname: letters\ndescription: Write letters\nrequires: [Mail]\n---\n" + text,
        ...files,
      },
    },
  );
  expect(response.ok()).toBe(true);
}
async function showPlugin(page: Page, workspace: string, repo: string) {
  await page.goto(workspace + "/connections/plugins");
  await page.getByRole("link", { name: "Add plugin" }).click();
  await page.getByLabel("Link", { exact: true }).fill("https://github.com/" + repo);
  await page.getByRole("button", { name: "Show plugin" }).click();
}

test("previews a plugin, adds the selected server and shows its skills separately", async ({
  solo: { page, workspace },
}) => {
  const repo = "test/plugin-" + crypto.randomUUID();
  const preview = () => showPlugin(page, workspace, repo);
  await publish(page, repo, "Write the address.");
  await preview();
  await expect(page.getByRole("heading", { name: "Add plugin" })).toBeVisible();
  await expect(page.getByText("Write the address.")).toBeVisible();
  await expect(page.getByText(url)).toBeVisible();
  const select = page.getByRole("switch", { name: "Add server Mail" });
  await expect(select).not.toBeChecked();
  await select.press("Space");
  await page.getByRole("button", { name: "Install selected" }).click();
  await page.waitForURL(workspace + "/connections/plugins");
  await expect(page.getByText(/Installed letters and Mail/u)).toBeVisible();
  await preview();
  await expect(page.getByText("Same", { exact: true })).toHaveCount(2);
  await expect(page.getByRole("switch", { name: /server Mail/u })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Install selected" })).toBeDisabled();
  await publish(page, repo, "Write the address and date.");
  await page.goto(workspace + "/connections/plugins");
  await page.getByRole("link", { name: "Look for updates" }).click();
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

test("a plugin names what it leaves out, stands with its parts and takes them along", async ({
  team: { mira, ana, workspace },
}) => {
  const repo = "test/plugin-" + crypto.randomUUID();
  await publish(mira, repo, "Write the address.", {
    "hooks.json": JSON.stringify({ hooks: { PreToolUse: [] } }),
  });
  await mira.goto(workspace + "/connections/mcp-servers");
  await expect(mira.getByText("No MCP servers yet")).toBeVisible();
  await expect(mira.getByRole("link", { name: "Add plugin" })).toHaveCount(0);
  await mira.getByRole("link", { name: "Plugins", exact: true }).click();
  await expect(mira.getByText("No plugins yet")).toBeVisible();
  await showPlugin(mira, workspace, repo);
  const left = mira.getByRole("region", { name: "Left out" }).getByRole("listitem");
  await expect(left).toHaveText([
    /mcp\.json · Local: .*local program/u,
    /mcp\.json · Fixed: .*fixed headers/u,
    /hooks\.json · PreToolUse: .*does not run hooks/u,
  ]);
  await mira.getByRole("switch", { name: "Add server Mail" }).click();
  await mira.getByRole("button", { name: "Install selected" }).click();

  const plugin = mira.getByRole("group", { name: "post-office" });
  await expect(plugin.getByRole("link", { name: repo })).toBeVisible();
  await plugin.getByRole("link", { name: "Mail", exact: true }).click();
  await expect(mira.getByRole("link", { name: "Plugin · post-office" })).toBeVisible();
  await mira.getByRole("link", { name: "Skills", exact: true }).click();
  await expect(mira.getByText(/Plugin post-office/u)).toBeVisible();
  await mira.getByRole("link", { name: "letters", exact: true }).click();
  await mira.getByRole("link", { name: "Plugin post-office" }).click();

  await ana.goto(workspace + "/connections/plugins");
  await expect(ana.getByText(/Only an admin can remove it/u)).toBeVisible();
  await expect(ana.getByRole("button", { name: "Remove post-office" })).toHaveCount(0);

  await mira.getByRole("button", { name: "Remove post-office" }).click();
  const question = mira.getByRole("alertdialog");
  await expect(question.getByText("letters")).toBeVisible();
  await expect(question.getByText("Mail", { exact: true })).toBeVisible();
  await question.getByRole("button", { name: "Remove plugin" }).click();
  await expect(mira.getByText("No plugins yet")).toBeVisible();
  await mira.getByRole("link", { name: "MCP servers", exact: true }).click();
  await expect(mira.getByText("No MCP servers yet")).toBeVisible();
  await mira.getByRole("link", { name: "Skills", exact: true }).click();
  const archived = mira.getByRole("region", { name: "Archived" });
  await expect(archived.getByRole("link", { name: "letters" })).toBeVisible();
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
    api.toolServers.add,
    { workspaceId, serverId },
    { name: "Gmail", address: MODELS + "/mail", agentId: null, headers: {} },
  );
  await callApi(
    mira,
    api.skills.install,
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
      audience: { kind: "team" },
    },
  );
  await callApi(
    mira,
    api.agents.create,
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

test("an MCP server for one agent stays with it, from its settings and from Connections", async ({
  team: { mira, ana, workspace },
}) => {
  const workspaceId = workspaceIn(workspace);
  await pickModel(mira, workspace, "teammate");
  const { default: model } = await callApi(ana, api.models.listChoices, { workspaceId }, null);
  const make = async (page: Page, name: string, kind: "private" | "public") => {
    const agentId = crypto.randomUUID();
    await callApi(
      page,
      api.agents.create,
      { workspaceId, agentId },
      {
        name,
        face: "🧮",
        instructions: "Prepare payroll",
        model,
        skillIds: [],
        access: kind === "public" ? { kind, reads: [], edits: [] } : { kind },
      },
    );
    return workspace + "/agents/" + agentId;
  };
  const payroll = await make(ana, "Payroll", "private");
  const cleo = await make(ana, "Cleo", "private");
  await make(mira, "Desk", "public");
  const dialog = ana.getByRole("dialog");
  const who = dialog.getByRole("combobox", { name: "Who it is for" });

  await ana.goto(payroll + "/settings/tools");
  await ana.getByRole("button", { name: "Add MCP server" }).click();
  await expect(who).toContainText("Payroll");
  await expect(
    dialog.getByText("Only Payroll can work with it, with the account of whoever talks to it."),
  ).toBeVisible();
  await dialog.getByLabel("Server name").fill("Payslips");
  await dialog.getByLabel("Server address").fill(MODELS + "/mail");
  await dialog.getByRole("button", { name: "Add server" }).click();
  await expect(ana.getByText("Only this agent")).toBeVisible();
  await ana.getByRole("button", { name: "Connect", exact: true }).click();
  await signIn(ana, "Ana’s payslips");
  await ana.getByRole("switch", { name: "read", exact: true }).click();
  await ana.getByRole("button", { name: "Save tools" }).click();
  await expect(ana.getByText("Tools saved.")).toBeVisible();
  await expect(ana.getByRole("combobox", { name: "Payslips · read" })).toBeVisible();
  await ana.goto(payroll);
  const message = ana.getByRole("textbox", { name: "Message" });
  await message.fill("Use mail read");
  await message.press("Enter");
  await expect(ana.getByText("Delivered").first()).toBeVisible();

  await ana.goto(cleo + "/settings/tools");
  await expect(ana.getByText("No MCP servers yet")).toBeVisible();
  await expect(ana.getByText("Payslips")).toHaveCount(0);

  // Ana is a member, so she adds one only for an agent that she can edit.
  await ana.goto(workspace + "/connections/mcp-servers");
  const card = ana.getByRole("group", { name: "Payslips" });
  await expect(card.getByRole("link", { name: "Only for Payroll" })).toBeVisible();
  await expect(card.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(card.getByRole("heading", { name: "Workspace default" })).toHaveCount(0);
  await ana.getByRole("button", { name: "Add MCP server" }).click();
  await dialog.getByLabel("Server name").fill("Files");
  await dialog.getByLabel("Server address").fill(MODELS + "/mail/guest");
  await expect(dialog.getByRole("button", { name: "Add server" })).toBeDisabled();
  await who.press("Enter");
  await expect(ana.getByRole("option")).toHaveText([/Cleo/u, /Payroll/u]);
  await ana.getByRole("option", { name: "Cleo" }).click();
  await dialog.getByRole("button", { name: "Add server" }).click();
  await expect(ana.getByRole("link", { name: "Only for Cleo" })).toBeVisible();

  // Mira owns the workspace, so she can change every agent and choose every agent.
  await mira.goto(workspace + "/connections/mcp-servers");
  await mira.getByRole("button", { name: "Add MCP server" }).click();
  const miras = mira.getByRole("dialog");
  const whose = miras.getByRole("combobox", { name: "Who it is for" });
  await expect(whose).toContainText("Every agent");
  await whose.click();
  await mira.getByRole("option", { name: "Desk" }).click();
  await expect(
    miras.getByText("Only Desk can work with it, with an account of its own."),
  ).toBeVisible();
  await miras.getByLabel("Server name").fill("Tickets");
  await miras.getByLabel("Server address").fill(MODELS + "/mail/guest");
  await miras.getByRole("button", { name: "Add server" }).click();
  const tickets = mira.getByRole("group", { name: "Tickets" });
  await tickets.getByRole("button", { name: "Connect", exact: true }).click();
  await miras.getByLabel("Account name").fill("Desk tickets");
  await miras.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(tickets.getByText(/Desk tickets/u)).toBeVisible();
  await expect(tickets.getByRole("heading", { name: "Account of Desk" })).toBeVisible();
  await expect(tickets.getByRole("button", { name: "Use workspace default" })).toHaveCount(0);

  await ana.reload();
  const seen = ana.getByRole("group", { name: "Tickets" });
  await expect(seen.getByText("Desk uses an account of its own.", { exact: false })).toBeVisible();
  await expect(seen.getByRole("button")).toHaveCount(0);

  await ana.goto(payroll + "/settings/tools");
  await ana.getByRole("button", { name: "Remove Payslips" }).click();
  await expect(
    ana.getByText("Payroll loses access to this server", { exact: false }),
  ).toBeVisible();
  await confirm(ana, "Remove server");
  await expect(ana.getByText("Only this agent")).toHaveCount(0);
  await expect(ana.getByText("read · Changed or unavailable")).toBeVisible();

  const long = "W".repeat(40);
  await ana.setViewportSize({ width: 390, height: 844 });
  await ana.goto((await make(ana, long, "private")) + "/settings/tools");
  await ana.getByRole("button", { name: "Add MCP server" }).click();
  await expect(who).toContainText(long);
  expect(await dialog.evaluate((it) => it.scrollWidth - it.clientWidth)).toBe(0);
});

test("nothing offers to discard a new MCP server while it is saved", async ({
  solo: { page, workspace },
}) => {
  await page.goto(workspace + "/connections/skills");
  await page.getByRole("link", { name: "MCP servers" }).click();
  await page.getByRole("button", { name: "Add MCP server" }).click();
  const dialog = page.getByRole("dialog", { name: "Add MCP server" });
  await dialog.getByLabel("Server name").fill("Mail");
  await dialog.getByLabel("Server address").fill(MODELS + "/mail");
  const added = await delayAnswer(page, "PUT", "**/api/workspaces/*/mcp-servers/*");
  await dialog.getByRole("button", { name: "Add server" }).click();
  await added.arrived;
  await page.goBack();
  // oxlint-disable-next-line playwright/no-wait-for-timeout -- A question would take a moment to come.
  await page.waitForTimeout(200);
  await expect(page).toHaveURL(/mcp-servers$/u);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(dialog).toBeVisible();
  added.release();
  await expect(page.getByText("Server added.")).toBeVisible();
  await expect(dialog).toHaveCount(0);
});
