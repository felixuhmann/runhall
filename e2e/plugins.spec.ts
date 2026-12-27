import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import { addAgent, callApi, MODELS, pickModel, test, workspaceIn } from "./person.ts";

const schema = "https://agent-plugins.org/schemas/1.1.0/";
const newRepo = () => "test/plugin-" + crypto.randomUUID();
const text = (name: string) => `---\nname: ${name}\ndescription: Write ${name}\n---\nBegin.`;

/** Puts a plugin with these skills and maybe the server Mail on GitHub, in place of what was there. */
async function publish(
  page: Page,
  repo: string,
  name: string,
  skills: Array<string>,
  mail = false,
) {
  const url = MODELS + "/mail/skills";
  const mcpServers = { Mail: { type: "streamable-http", url } };
  const response = await page.request.put(
    "http://127.0.0.1:" + process.env.E2E_GITHUB_PORT + "/" + repo + "/main",
    {
      data: {
        "plugin.json": JSON.stringify({ name, $schema: schema + "plugin.schema.json" }),
        ...(mail && {
          "mcp.json": JSON.stringify({ $schema: schema + "mcp.schema.json", mcpServers }),
        }),
        ...Object.fromEntries(skills.map((skill) => [`skills/${skill}/SKILL.md`, text(skill)])),
      },
    },
  );
  expect(response.ok()).toBe(true);
}

const lookAt = (page: Page, workspace: string, repo: string) =>
  page.goto(
    `${workspace}/connections/plugins/new?${new URLSearchParams({ link: "https://github.com/" + repo }).toString()}`,
  );
async function install(page: Page) {
  await page.getByRole("button", { name: "Install selected" }).click();
  await page.waitForURL(/\/connections\/plugins$/u);
}

test("asks again when a plugin got another part since the question", async ({
  solo: { page, workspace },
}) => {
  const repo = newRepo();
  await publish(page, repo, "office", ["letters"], true);
  await lookAt(page, workspace, repo);
  await install(page);
  await page.getByRole("button", { name: "Remove office" }).click();
  const question = page.getByRole("alertdialog");
  await expect(question.getByText("Everyone loses 1 skill.")).toBeVisible();

  const other = await page.context().newPage();
  await lookAt(other, workspace, repo);
  await other.getByRole("switch", { name: "Add server Mail" }).click();
  await install(other);

  await question.getByRole("button", { name: "Remove plugin" }).press("Enter");
  await expect(question.getByText("This changed in another tab")).toBeVisible();
  await expect(question.getByText("Everyone loses 1 skill and 1 MCP server.")).toBeVisible();
  // A second Enter must not go ahead without a look at the new question.
  await expect(question.getByRole("button", { name: "Remove plugin" })).not.toBeFocused();
  await other.reload();
  await expect(other.getByRole("link", { name: "Mail", exact: true })).toBeVisible();
  await question.getByRole("button", { name: "Remove plugin" }).click();
  await expect(page.getByText("No plugins yet")).toBeVisible();
});

test("an update of a Mine plugin stays Mine and switches nothing on", async ({
  team: { ana, mira, workspace },
}) => {
  const repo = newRepo();
  await publish(ana, repo, "notes", ["diary"]);
  await lookAt(ana, workspace, repo);
  await ana.getByRole("radio", { name: /Mine/u }).click();
  await install(ana);
  await publish(ana, repo, "notes", ["journal"]);
  await ana.getByRole("link", { name: "Look for updates" }).click();
  await expect(ana.getByRole("radio", { name: /Mine/u })).toBeChecked();
  const gone = ana.getByRole("region", { name: "No longer in this plugin" });
  await expect(gone.getByRole("link", { name: "diary" })).toBeVisible();
  const journal = ana.getByRole("switch", { name: "Install journal" });
  await expect(journal).not.toBeChecked();
  await journal.click();
  await install(ana);
  await expect(ana.getByRole("group", { name: "notes" })).toHaveCount(1);
  await mira.goto(workspace + "/connections/plugins");
  await expect(mira.getByText("No plugins yet")).toBeVisible();

  // Without the card it came from, what is installed says whose it is.
  await publish(ana, repo, "notes", ["letters"]);
  await lookAt(ana, workspace, repo);
  await expect(ana.getByRole("radio", { name: /Mine/u })).toBeChecked();
});

test("adds a plugin for one agent from its settings, and no other agent has any of it", async ({
  team: { ana, mira, workspace },
}) => {
  const model = await pickModel(mira, workspace, "works");
  const [payroll, cleo] = [
    await addAgent(ana, workspace, "Payroll", model),
    await addAgent(ana, workspace, "Cleo", model),
  ];
  const repo = newRepo();
  await publish(ana, repo, "office", ["letters"], true);

  await ana.goto(payroll + "/settings/tools");
  await ana.getByRole("link", { name: "Add plugin" }).click();
  // The other tab and a reload keep the agent.
  await ana.getByRole("tab", { name: "Upload" }).click();
  await ana.getByRole("tab", { name: "From GitHub" }).click();
  await ana.reload();
  await ana.getByLabel("Link", { exact: true }).fill("https://github.com/" + repo);
  await ana.getByRole("button", { name: "Show plugin" }).click();
  await expect(ana.getByRole("radio", { name: /One agent/u })).toBeChecked();
  const who = ana.getByRole("combobox", { name: "Agent" });
  await expect(who).toContainText("Payroll");

  // A member adds a server only for an agent that they can edit.
  const server = ana.getByRole("switch", { name: "Add server Mail" });
  await ana.getByRole("radio", { name: /Team/u }).click();
  await expect(server).toHaveCount(0);
  await expect(ana.getByText(/^Ask an admin to add this server/u)).toBeVisible();
  await ana.getByRole("radio", { name: /One agent/u }).press("Space");
  // Looking at another audience keeps the agent.
  await expect(who).toContainText("Payroll");
  await who.press("Enter");
  await expect(ana.getByRole("option")).toHaveText([/Cleo/u, /Payroll/u]);
  await ana.getByRole("option", { name: "Payroll" }).click();
  await server.click();
  await expect(ana.getByRole("switch", { name: "Install letters" })).toBeChecked();
  await install(ana);

  const card = ana.getByRole("group", { name: "office" });
  await expect(card.getByRole("link", { name: "Only for Payroll" })).toBeVisible();
  await expect(card.getByRole("link", { name: "Mail" })).toBeVisible();
  await card.getByRole("link", { name: "Look for updates" }).click();
  await expect(who).toContainText("Payroll");
  await expect(ana.getByText("Same", { exact: true })).toHaveCount(2);

  await ana.goto(workspace + "/connections/skills");
  const group = ana.getByRole("region", { name: "For one agent" });
  await expect(group.getByText(/Only for Payroll/u)).toBeVisible();
  await ana.goto(payroll + "/settings");
  await expect(ana.getByRole("option", { name: /letters/u })).toBeDisabled();
  await expect(ana.getByText("Only for this agent, so it always has it")).toBeVisible();
  await ana.goto(cleo + "/settings");
  await expect(ana.getByRole("link", { name: "Add skill" })).toBeVisible();
  await expect(ana.getByText("letters")).toHaveCount(0);
  await ana.goto(cleo + "/settings/tools");
  await expect(ana.getByText("No MCP servers yet")).toBeVisible();

  // The same plugin for the other agent. Removing one leaves the other.
  await lookAt(ana, workspace, repo);
  await ana.getByRole("radio", { name: /One agent/u }).click();
  await who.press("Enter");
  await ana.getByRole("option", { name: "Cleo" }).click();
  await install(ana);
  const cards = ana.getByRole("group", { name: "office" });
  await expect(cards).toHaveCount(2);
  await cards
    .filter({ hasText: "Only for Payroll" })
    .getByRole("button", { name: "Remove office" })
    .click();
  const question = ana.getByRole("alertdialog");
  await expect(question.getByText("Payroll loses 1 skill and 1 MCP server.")).toBeVisible();
  await question.getByRole("button", { name: "Remove plugin" }).click();
  await expect(cards).toHaveCount(1);
  await expect(cards.getByRole("link", { name: "Only for Cleo" })).toBeVisible();
});

test("adds a plugin only under Plugins", async ({ solo: { page, workspace } }) => {
  const repo = newRepo();
  await publish(page, repo, "office", ["letters"], true);
  await page.goto(workspace + "/connections/skills/new");
  await page.getByLabel("Link", { exact: true }).fill("https://github.com/" + repo);
  await page.getByRole("button", { name: "Show skills" }).click();
  await expect(page.getByText("This is a whole plugin")).toBeVisible();
  await expect(page.getByRole("button", { name: /Install/u })).toHaveCount(0);
  await page.getByRole("link", { name: "Add it as a plugin" }).click();
  await expect(page.getByRole("heading", { name: "Add plugin" })).toBeVisible();
  await expect(page.getByLabel("Link", { exact: true })).toHaveValue("https://github.com/" + repo);
  await expect(page.getByRole("switch", { name: "Add server Mail" })).toBeVisible();
});

test("a long name wraps in a question on a phone", async ({ solo: { page, workspace } }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const name = "w".repeat(64);
  await callApi(
    page,
    endpoints.createSkill,
    { workspaceId: workspaceIn(workspace), skillId: crypto.randomUUID() },
    { name, description: "Write", body: "Begin.", audience: { kind: "team" }, files: [] },
  );
  await page.goto(workspace + "/connections/skills");
  await page.getByRole("link", { name }).click();
  await page.getByRole("button", { name: "Archive" }).click();
  const question = page.getByRole("alertdialog");
  await expect(question).toBeVisible();
  const boxes = await Promise.all(
    [question, ...(await question.getByRole("button").all())].map((part) => part.boundingBox()),
  );
  for (const box of boxes) {
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390);
  }
});

test("a plugin with a new name says so and moves nothing by itself", async ({
  solo: { page, workspace },
}) => {
  const repo = newRepo();
  await publish(page, repo, "office", ["letters"], true);
  await lookAt(page, workspace, repo);
  await page.getByRole("switch", { name: "Add server Mail" }).click();
  await install(page);
  await publish(page, repo, "bureau", ["letters"], true);
  await page.getByRole("link", { name: "Look for updates" }).click();
  await expect(page.getByText(/different plugin from office/u)).toBeVisible();
  const move = page.getByRole("switch", { name: "Move letters here from office" });
  await expect(move).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Install selected" })).toBeDisabled();
  await move.click();
  await install(page);
  await expect(
    page.getByRole("group", { name: "bureau" }).getByRole("link", { name: "letters" }),
  ).toBeVisible();
  await expect(
    page.getByRole("group", { name: "office" }).getByRole("link", { name: "Mail" }),
  ).toBeVisible();
});
