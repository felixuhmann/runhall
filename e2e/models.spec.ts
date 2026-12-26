import { expect } from "@playwright/test";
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
  test,
} from "./person.ts";

const MODELS = "http://127.0.0.1:" + process.env.E2E_MODEL_PORT;

test("the owner connects, picks, changes and removes a model", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const { page } = mira;
  await signUp(mira);
  const workspace = await createWorkspace(page, "Forma Studio");
  await page.goto(workspace + "/settings");
  await page.getByRole("link", { name: "Models" }).click();
  await expect(page.getByText("No models are connected")).toBeVisible();

  await page.getByRole("button", { name: "Add connection" }).click();
  const dialog = (name: string) => page.getByRole("dialog", { name });
  const connect = dialog("Add connection").getByRole("button", { name: "Add connection" });
  await connect.click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveAccessibleDescription(
    "Enter a name.",
  );
  await page.getByLabel("Name", { exact: true }).fill("Hosted");
  await page.getByLabel("Endpoint").fill("https://10.0.0.1/v1");
  await page.getByLabel("API key").fill(MODEL_KEY);
  await connect.click();
  await expect(page.getByText(/does not connect to this address/u)).toBeVisible();
  await expect(page.getByLabel("API key")).toHaveValue(MODEL_KEY);
  await page.getByLabel("Endpoint").fill(MODELS + "/v1/");
  await connect.click();

  // A new connection asks for its first model right away.
  const add = dialog("Add model");
  const search = add.getByRole("combobox", { name: "Models" });
  await expect(add.getByRole("option", { name: "Scripted: Works" })).toBeVisible();
  await search.fill("tools");
  await expect(add.getByRole("option", { name: "lists-no-tools" })).toHaveCount(0);
  await add.getByRole("option", { name: "ignores-tools" }).click();
  await expect(add.getByText(/did not use the tool/u)).toBeVisible();
  await search.fill("needs-k");
  await add.getByRole("option", { name: "needs-key", exact: true }).click();
  await expect(page.getByText("needs-key passed its test and is added.")).toBeVisible();
  await expect(add).toBeHidden();
  await expect(page.getByText(MODELS + "/v1 · API key stored")).toBeVisible();

  // The endpoint does not list this one.
  await page.getByRole("button", { name: "Add model" }).click();
  await expect(add.getByRole("option", { name: "needs-key", exact: true })).toBeDisabled();
  await search.fill("steps-1-unpriced");
  await add.getByRole("option", { name: "Add “steps-1-unpriced”" }).click();
  await expect(
    page.getByRole("listitem").getByText("steps-1-unpriced", { exact: true }),
  ).toBeVisible();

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
  const save = page.getByRole("button", { name: "Save changes" });
  await expect(page.getByLabel("API key")).toHaveValue("");
  await page.getByLabel("Endpoint").fill(MODELS + "/moved");
  await save.click();
  await expect(page.getByLabel("API key")).toHaveAccessibleDescription(/Enter the key again/u);
  // The form focuses the refused field a second time from a timer, which would take the typing below.
  await page.evaluate(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve);
    });
  });
  await page.getByLabel("Endpoint").fill(MODELS + "/v1");
  await page.getByLabel("Name", { exact: true }).fill("Studio models");
  await save.click();
  await expect(page.getByText("Studio models is saved.")).toBeVisible();
  await expect(forAsk).toContainText("needs-key · Studio models");

  await page.getByRole("button", { name: "Remove steps-1-unpriced" }).click();
  await confirm(page, "Remove model");
  await expect(page.getByText("steps-1-unpriced was removed.")).toBeVisible();
  await page.getByRole("button", { name: "Remove needs-key" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("Ask uses this model");
  await page.getByRole("button", { name: "Cancel" }).click();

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
  const workspace = await createWorkspace(mira.page, "Forma Studio");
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
  await expect(
    mira.page.getByText("Ana Rivera now owns Forma Studio. You are an admin."),
  ).toBeVisible();
  await expect(mira.page.getByRole("row", { name: /Mira Klein.*Admin/u })).toBeVisible();
  await expect(mira.page.getByRole("row", { name: /Ana Rivera.*Owner/u })).toBeVisible();
  await ana.page.reload();
  await expect(heading(ana.page, "Models")).toBeVisible();
  await mira.page.goto(workspace + "/settings/models");
  await expect(heading(mira.page, "This item is unavailable")).toBeVisible();
});
