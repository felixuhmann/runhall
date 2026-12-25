import { expect, test } from "@playwright/test";
import { MODEL_KEY } from "../apps/api/test/model-server.ts";
import { linkFor } from "./mail.ts";
import {
  actOn,
  choose,
  confirm,
  createWorkspace,
  heading,
  invite,
  joinAsNewAccount,
  newPerson,
  setBudget,
  signUp,
} from "./person.ts";

const MODELS = "http://127.0.0.1:" + process.env.E2E_MODEL_PORT;

test("the owner connects, picks, changes and removes a model", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const { page } = mira;
  await signUp(mira);
  const workspace = await createWorkspace(page, "Team", "Forma Studio");
  await page.goto(workspace + "/settings");
  await page.getByRole("link", { name: "Models" }).click();
  await expect(page.getByText("No models are connected")).toBeVisible();

  await page.getByRole("button", { name: "Add connection" }).click();
  await expect(page.getByText(/includes restricted pages/u)).toBeVisible();
  await page.getByRole("button", { name: "Test and save" }).click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveAccessibleDescription(
    "Enter a name.",
  );
  await page.getByLabel("Name", { exact: true }).fill("Hosted");
  await page.getByLabel("Address").fill(MODELS + "/v1/");
  await page.getByLabel("Key").fill(MODEL_KEY);
  await page.getByLabel("Model 1", { exact: true }).fill("needs-key");
  await page.getByRole("button", { name: "Add another model" }).click();
  await page.getByLabel("Model 2", { exact: true }).fill("ignores-tools");
  await page.getByLabel("Context window 2").fill("8000");
  await page.getByRole("button", { name: "Test and save" }).click();

  await expect(page.getByText(/^Nothing was saved/u)).toBeVisible();
  await expect(page.getByLabel("Model 2", { exact: true })).toHaveAccessibleDescription(
    /did not use the tool/u,
  );
  await expect(page.getByLabel("Model 1", { exact: true })).toHaveAccessibleDescription("");
  await expect(page.getByLabel("Key")).toHaveValue(MODEL_KEY);
  await page.getByLabel("Model 2", { exact: true }).fill("works");
  await page.getByRole("button", { name: "Test and save" }).click();
  await expect(page.getByText("Hosted passed its test and is saved.")).toBeVisible();
  await expect(page.getByText(MODELS + "/v1 · Key stored")).toBeVisible();
  await expect(page.getByText("16,000 tokens")).toBeVisible();
  await expect(page.getByText("8,000 tokens")).toBeVisible();

  await page.getByRole("combobox", { name: "Model for Ask" }).click();
  await page.getByRole("option", { name: "needs-key · Hosted" }).click();
  await expect(page.getByText("Ask now uses needs-key · Hosted.")).toBeVisible();
  await page.reload();
  const forAsk = page.getByRole("combobox", { name: "Model for Ask" });
  await expect(forAsk).toContainText("needs-key · Hosted");

  await setBudget(page, "0");
  const amount = page.getByLabel("Monthly budget in US dollars");
  await expect(amount).toHaveAccessibleDescription(
    "Enter an amount above zero, or leave it empty.",
  );
  await page.getByRole("button", { name: "Cancel" }).click();
  await setBudget(page, "12.5");
  await expect(page.getByText("The budget is saved.")).toBeVisible();
  await expect(page.getByText("of $12.50.")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Set budget" }).click();
  await expect(amount).toHaveValue("12.5");
  await page.getByRole("button", { name: "Cancel" }).click();

  await choose(page, "Actions for Hosted", "Edit");
  await expect(page.getByLabel("Key")).toHaveValue("");
  await page.getByLabel("Address").fill(MODELS + "/moved");
  await page.getByRole("button", { name: "Test and save" }).click();
  await expect(page.getByLabel("Key")).toHaveAccessibleDescription(/Enter the key again/u);
  // The form focuses the refused field a second time from a timer, which would take the typing below.
  await page.evaluate(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve);
    });
  });
  await page.getByLabel("Address").fill(MODELS + "/v1");
  await page.getByLabel("Name", { exact: true }).fill("Studio models");
  await page.getByRole("button", { name: "Remove model 2" }).click();
  await page.getByRole("button", { name: "Test and save" }).click();
  await expect(page.getByText("Studio models passed its test and is saved.")).toBeVisible();
  await expect(forAsk).toContainText("needs-key · Studio models");

  await choose(page, "Actions for Studio models", "Remove");
  await expect(page.getByRole("alertdialog")).toContainText("Ask uses needs-key");
  await confirm(page, "Remove connection");
  await expect(page.getByText("Studio models was removed.")).toBeVisible();
  await expect(page.getByText("No models are connected")).toBeVisible();
});

test("an admin sees no models until the workspace is theirs", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const ana = await newPerson(browser, "Ana Rivera");
  await signUp(mira);
  const workspace = await createWorkspace(mira.page, "Team", "Forma Studio");
  await invite(mira.page, workspace, ana.email);
  await joinAsNewAccount(ana, await linkFor(ana.email));
  await actOn(mira.page, workspace, ana.name, "Make admin");
  await expect(mira.page.getByText("Ana Rivera is now an admin.")).toBeVisible();

  await ana.page.goto(workspace + "/settings");
  await expect(ana.page.getByRole("button", { name: "Save changes" })).toBeVisible();
  await expect(ana.page.getByRole("link", { name: "Models" })).toHaveCount(0);
  await ana.page.goto(workspace + "/settings/models");
  await expect(heading(ana.page, "This item is unavailable")).toBeVisible();

  await actOn(mira.page, workspace, ana.name, "Transfer ownership");
  await confirm(mira.page, "Transfer ownership");
  await expect(mira.page.getByText(/Ana Rivera now owns/u)).toBeVisible();
  await ana.page.reload();
  await expect(heading(ana.page, "Models")).toBeVisible();
  await mira.page.goto(workspace + "/settings/models");
  await expect(heading(mira.page, "This item is unavailable")).toBeVisible();
});
