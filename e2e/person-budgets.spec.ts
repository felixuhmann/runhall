import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { actOn, addAgent, choose, holdAnswer, newMark, pickModel, test } from "./person.ts";

async function setWeekly(page: Page, workspace: string, name: string, amount: string) {
  await actOn(page, workspace, name, "Set budget");
  await page.getByLabel("Weekly budget in US dollars").fill(amount);
  await page.getByRole("button", { name: "Save budget" }).click();
}

test("work of a person without a budget left pauses until an admin raises it", async ({
  team: { mira, ana, workspace },
}) => {
  await pickModel(mira, workspace, "steps-2", "Local");
  const hosted = await pickModel(mira, workspace, "steps-2", "Hosted");
  const helper = await addAgent(ana, workspace, "Helper", hosted);
  const question = `How far? ${newMark()}`;
  const held = await holdAnswer(question, { until: "step 1" });
  await ana.goto(helper);
  await ana.getByRole("textbox", { name: "Message" }).fill(question);
  await ana.keyboard.press("Enter");
  await expect(ana.getByText("steps-2 · Hosted")).toBeVisible();

  await setWeekly(mira, workspace, "Ana Rivera", "0.0001");
  await expect(mira.getByText("The budget of Ana Rivera is saved.")).toBeVisible();
  await held.release();
  const why =
    "Ana Rivera has used their budget for this week. Ask the owner or an admin to raise it in Teammates. It starts again on Monday.";
  await expect(ana.getByRole("status")).toContainText(why);
  await expect(ana.getByText(/another provider/u)).toHaveCount(0);
  await expect(ana.getByRole("button", { name: /^Model: /u })).toHaveCount(0);
  await ana.getByRole("button", { name: "Continue" }).press("Enter");
  await expect(ana.getByRole("alert")).toContainText(why);

  // Members see the list without a menu, so Ana cannot raise it.
  await ana.goto(workspace + "/settings/members");
  await expect(ana.getByRole("cell", { name: "Mira Klein" })).toBeVisible();
  await expect(ana.getByRole("button", { name: /^Actions for/u })).toHaveCount(0);
  await ana.goBack();

  await setWeekly(mira, workspace, "Ana Rivera", "5");
  await expect(mira.getByText("The budget of Ana Rivera is saved.")).toBeVisible();
  await ana.getByRole("button", { name: "Continue" }).press("Enter");
  await expect(ana.getByRole("region", { name: "Answer" })).toHaveText("Done after 2 steps.");
  await expect(
    ana.getByText(/^Ana Rivera has used their budget.* You continued\.$/u),
  ).toBeVisible();
});

test("the owner sets a weekly budget for themselves, in dollars or tokens", async ({
  solo: { page, workspace },
}) => {
  await actOn(page, workspace, "Mira Klein", "Set budget");
  const dialog = page.getByRole("dialog", { name: "Set budget of Mira Klein" });
  const dollars = dialog.getByLabel("Weekly budget in US dollars");
  const save = dialog.getByRole("button", { name: "Save budget" });
  await expect(dollars).toHaveAccessibleDescription(
    "Reported costs this week: $0.00. Leave it empty for no limit.",
  );
  await dollars.fill("0");
  await save.click();
  await expect(dollars).toHaveAccessibleDescription(
    "Enter an amount above zero, or leave it empty.",
  );
  await dollars.fill("20");
  await dollars.press("Enter");
  await expect(page.getByText("The budget of Mira Klein is saved.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Actions for Mira Klein" })).toBeFocused();

  await pickModel(page, workspace, "steps-0-unpriced", "Local");
  await choose(page, "Actions for Mira Klein", "Set budget");
  await expect(dollars).toHaveValue("20");
  await expect(dialog.getByRole("note")).toHaveText(
    "Dollars leave out steps-0-unpriced of Local, because nobody reports what it costs. Tokens count every model.",
  );
  await dialog.getByLabel("Count in").press("Enter");
  await page.getByRole("option", { name: "Tokens" }).press("Enter");
  const tokens = dialog.getByLabel("Weekly budget in tokens");
  await expect(tokens).toHaveValue("");
  await expect(tokens).toHaveAccessibleDescription(
    "Used 0 tokens this week. This replaces the budget of $20.00. Leave it empty for no limit.",
  );
  await expect(dialog.getByRole("note")).toHaveCount(0);
  await tokens.fill("5000");
  await save.click();
  await choose(page, "Actions for Mira Klein", "Set budget");
  await expect(tokens).toHaveValue("5000");
  await tokens.fill("");
  await save.click();
  await expect(page.getByText("Mira Klein has no budget now.")).toBeVisible();
});
