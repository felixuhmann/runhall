import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page, Route } from "@playwright/test";
import { api, endpoints } from "../packages/shared/src/index.ts";
import { addAgent, callApi, choose, pickModel, test, workspaceIn } from "./person.ts";

/** What the scripted models report for a request. */
const COST = "$0.00013";

async function ask(page: Page, agent: string) {
  await page.goto(agent);
  await page.getByRole("textbox", { name: "Message" }).fill("Does this work?");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Answer" })).toHaveText("Done after 0 steps.");
}

const table = (page: Page, name: string) => page.getByRole("table", { name, exact: true });
/** The row of a table that begins with this name. */
const row = (page: Page, name: string, of: string) =>
  table(page, name).getByRole("row").filter({ hasText: of });

test("the owner sees what everyone used, by person and by role", async ({
  team: { mira, ana, workspace },
}) => {
  const workspaceId = workspaceIn(workspace);
  const { members } = await callApi(mira, endpoints.people, { workspaceId }, null);
  const memberIds = members.flatMap(({ name, userId }) => (name === "Ana Rivera" ? [userId] : []));
  for (const name of ["Sales", "Finance"]) {
    const role = { name, unrestricted: false, memberIds };
    await callApi(mira, endpoints.saveReadRole, { workspaceId, roleId: randomUUID() }, role);
  }
  const hosted = await pickModel(mira, workspace, "steps-0", "Hosted");
  await ask(ana, await addAgent(ana, workspace, "Helper", hosted));

  await mira.goto(workspace + "/settings");
  await mira.getByRole("link", { name: "Spending" }).click();
  await expect(row(mira, "People", "Ana Rivera")).toContainText(COST);
  await expect(row(mira, "People", "Mira Klein")).toContainText("$0.00");
  for (const [of, cost] of [
    ["Sales", COST],
    ["Finance", COST],
    ["No role", "$0.00"],
  ] as const) {
    await expect(row(mira, "Roles", of)).toContainText(cost);
  }
  await expect(row(mira, "Agents", "Helper")).toContainText(COST);
  await expect(row(mira, "Providers", "Hosted")).toContainText(COST);
  await expect(row(mira, "Budgets of providers", "Hosted")).toContainText("No limit");
  await expect(table(mira, "Usage of the last 12 months").getByRole("row")).toHaveCount(13);

  // The dialog of Teammates sets the budget here too, and the table follows.
  await mira.getByRole("button", { name: "Set budget of Ana Rivera" }).press("Enter");
  await mira.getByLabel("Weekly budget in US dollars").fill("20.004");
  await mira.keyboard.press("Enter");
  await expect(row(mira, "People", "Ana Rivera")).toContainText("$20.00 of $20.004 left");
  await expect(mira.getByRole("button", { name: "Set budget of Ana Rivera" })).toBeFocused();

  // While the next report loads, nothing of the last one stands under the new name.
  const asked = new Promise<Route>((resolve) => {
    void mira.route("**/api/workspaces/*/spending", resolve, { times: 1 });
  });
  await mira.getByRole("combobox", { name: "Person or role" }).press("Enter");
  await mira.getByRole("option", { name: "Mira Klein" }).press("Enter");
  await expect(mira.getByRole("combobox", { name: "Person or role" })).toContainText("Mira Klein");
  await expect(mira.getByRole("table")).toHaveCount(0);
  await expect(mira.getByRole("main")).not.toContainText(COST);
  await (await asked).continue();
  await expect(mira.getByText(/^Nothing was used in/u)).toHaveCount(3);
  await expect(row(mira, "People", "Ana Rivera")).toHaveCount(0);
  await expect(table(mira, "Roles")).toHaveCount(0);
  await mira.reload();
  await expect(mira.getByRole("combobox", { name: "Person or role" })).toContainText("Mira Klein");
});

test("everyone finds their own usage behind their picture", async ({
  team: { mira, ana, workspace },
}) => {
  const hosted = await pickModel(mira, workspace, "steps-0-unpriced", "Local");
  await ask(ana, await addAgent(ana, workspace, "Helper", hosted));
  await ask(mira, await addAgent(mira, workspace, "Of Mira", hosted));
  const workspaceId = workspaceIn(workspace);
  const { members } = await callApi(mira, endpoints.people, { workspaceId }, null);
  const userId = members.find(({ name }) => name === "Ana Rivera")?.userId ?? "";
  const budget = { unit: "tokens", amount: 100 } as const;
  await callApi(mira, api.spending.setPersonBudget, { workspaceId, userId }, { budget });
  const target = { workspaceId, connectionId: hosted.connectionId };
  await callApi(mira, api.models.setBudget, target, { budget: { unit: "tokens", amount: 1 } });

  await choose(ana, "Ana Rivera", "Your usage");
  await expect(ana.getByRole("heading", { name: "Your usage" })).toBeVisible();
  await expect(
    ana.getByText("75 tokens of 100 tokens left this week. It starts again on Monday, 00:00 UTC."),
  ).toBeVisible();
  await expect(ana.getByRole("note")).toContainText("Local has used its budget for this month.");
  // Nobody reported a cost, so nothing says that it was free.
  await expect(row(ana, "Agents", "Helper")).toContainText("25 tokens without a price");
  await expect(row(ana, "Agents", "Helper")).not.toContainText("$");
  await expect(ana.getByRole("main")).not.toContainText("Mira");

  await ana.goto(workspace + "/settings");
  await expect(ana.getByRole("link", { name: "Teammates" })).toBeVisible();
  await expect(ana.getByRole("link", { name: "Spending" })).toHaveCount(0);
  await ana.goto(workspace + "/settings/spending");
  await expect(ana.getByRole("heading", { name: "This item is unavailable" })).toBeVisible();

  // Usage belongs to a workspace, and here there is none.
  await ana.goto("/workspaces");
  await ana.getByRole("button", { name: "Ana Rivera" }).click();
  await expect(ana.getByRole("menuitem")).toHaveText(["Sign out"]);
});
