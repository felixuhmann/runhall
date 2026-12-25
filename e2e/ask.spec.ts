import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { linkFor } from "./mail.ts";
import { createWorkspace, heading, invite, joinAsNewAccount, newPerson, signUp } from "./person.ts";

const MODELS = "http://127.0.0.1:" + process.env.E2E_MODEL_PORT;

async function connect(page: Page, workspace: string, model: string) {
  await page.goto(workspace + "/settings/models");
  await page.getByRole("button", { name: "Add connection" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Scripted");
  await page.getByLabel("Address").fill(MODELS + "/v1");
  await page.getByLabel("Model 1", { exact: true }).fill(model);
  await page.getByRole("button", { name: "Test and save" }).click();
  await page.getByRole("combobox", { name: "Model for Ask" }).click();
  await page.getByRole("option", { name: `${model} · Scripted` }).click();
  await expect(page.getByText(`Ask now uses ${model} · Scripted.`)).toBeVisible();
}

async function addPage(page: Page, workspace: string, title: string, text: string) {
  await page.goto(workspace + "/brain/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Text").fill(text);
  await page.getByRole("button", { name: "Save page" }).click();
  await expect(heading(page, title)).toBeVisible();
}

async function ask(page: Page, question: string) {
  await page.getByRole("link", { name: "Ask", exact: true }).click();
  await expect(page.getByLabel("Question")).toBeFocused();
  await page.keyboard.type(question);
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/brain\/ask\/[^/]+$/u);
}

test("a member asks, leaves, returns to the answer and opens the page it names", async ({
  browser,
}) => {
  const mira = await newPerson(browser, "Mira Klein");
  const ana = await newPerson(browser, "Ana Rivera");
  await signUp(mira);
  const workspace = await createWorkspace(mira.page, "Team", "Forma Studio");
  await invite(mira.page, workspace, ana.email);
  await joinAsNewAccount(ana, await linkFor(ana.email));
  await addPage(mira.page, workspace, "Launch plan", "The launch moved because of the supplier.");

  await ana.page.goto(workspace + "/brain");
  await ana.page.getByRole("link", { name: "Ask", exact: true }).click();
  await ana.page.getByLabel("Question").fill("Why did the launch move?");
  await ana.page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(ana.page.getByRole("alert")).toContainText("Mira Klein owns this workspace");
  await mira.page.goto(workspace + "/brain/ask");
  await mira.page.getByLabel("Question").fill("Why?");
  await mira.page.getByRole("button", { name: "Ask", exact: true }).click();
  await mira.page.getByRole("link", { name: "Choose one in Models" }).click();
  await expect(heading(mira.page, "Models")).toBeVisible();
  await connect(mira.page, workspace, "slow-researcher");

  await ana.page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(ana.page.getByText("Searched for “launch” · 1 page")).toBeVisible();
  await expect(ana.page.getByText("Thought 2.")).toBeVisible();
  await expect(ana.page.getByRole("status")).toHaveText("Writing the answer");
  const address = ana.page.url();
  await ana.page.close();

  // Mira owns the workspace and still cannot open it.
  await mira.page.goto(address);
  await expect(heading(mira.page, "This item is unavailable")).toBeVisible();

  const returned = await ana.page.context().newPage();
  await returned.goto(address);
  await expect(returned.getByText("Searched for “launch” · 1 page")).toBeVisible();
  const answer = returned.getByRole("region", { name: "Answer" });
  await expect(answer).toContainText("The launch moved because of the supplier.", {
    timeout: 20_000,
  });
  await expect(returned.getByRole("button", { name: "Stop" })).toHaveCount(0);
  await answer.getByRole("link", { name: "Launch plan" }).click();
  await expect(heading(returned, "Launch plan")).toBeVisible();
});

test("Stop keeps the text so far", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const { page } = mira;
  await signUp(mira);
  const workspace = await createWorkspace(page, "Private", "Mira’s notes");
  await connect(page, workspace, "slow-researcher");
  await page.goto(workspace + "/brain");
  await ask(page, "What is slow?");
  await expect(page.getByText("Thought 3.")).toBeVisible();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByRole("status")).toContainText("You stopped this.");
  await page.reload();
  await expect(page.getByText("You stopped this.")).toBeVisible();
  await expect(page.getByText(/Thought 3\./u)).toBeVisible();
  await expect(page.getByText("The pages do not say.")).toHaveCount(0);
});
