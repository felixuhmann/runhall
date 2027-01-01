import { setTimeout as sleep } from "node:timers/promises";
import { expect } from "@playwright/test";
import { MODEL_KEY } from "../apps/api/test/model-server.ts";
import {
  MODELS,
  actOn,
  addAgent,
  choose,
  confirm,
  heading,
  pickModel,
  setBudget,
  test,
} from "./person.ts";

test("the owner connects, picks, changes and removes a model", async ({
  solo: { page, workspace },
}) => {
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
  // The next dialog opens before the reload that names the new model has come back.
  await page.route("**/api/workspaces/*/models", async (route) => {
    if (route.request().method() === "GET") {
      await sleep(1500);
    }
    await route.continue();
  });
  await search.fill("needs-k");
  await page.route(
    "**/api/workspaces/*/models",
    async (route) => {
      const response = await route.fetch();
      await sleep(1200);
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  await add.getByRole("option", { name: "needs-key", exact: true }).click();
  await expect(page.getByText("needs-key passed its test and is added.")).toBeVisible();
  await expect(add).toBeHidden();
  await expect(page.getByText(MODELS + "/v1 · API key stored")).toBeVisible();

  await expect(page.getByText(/Nothing limits it until you set a budget\./u)).toBeVisible();
  await setBudget(page, "0", "Hosted");
  const amount = page.getByLabel("Monthly budget in US dollars");
  await expect(amount).toHaveAccessibleDescription(
    "Enter an amount above zero, or leave it empty.",
  );
  await page.getByRole("button", { name: "Cancel" }).click();
  await setBudget(page, "12.5", "Hosted");
  await expect(page.getByText("The budget of Hosted is saved.")).toBeVisible();
  await page.getByRole("button", { name: "Set budget of Hosted" }).click();
  await expect(amount).toHaveValue("12.5");
  await page.getByRole("button", { name: "Cancel" }).click();

  // The endpoint does not list this one.
  await page.getByRole("button", { name: "Add model" }).click();
  await expect(add.getByRole("option", { name: "needs-key", exact: true })).toBeDisabled();
  await page.unroute("**/api/workspaces/*/models");
  await search.fill("steps-1-unpriced");
  await add.getByRole("option", { name: "Add “steps-1-unpriced”" }).click();
  await expect(
    page.getByRole("listitem").getByText("steps-1-unpriced", { exact: true }),
  ).toBeVisible();

  await page.getByRole("combobox", { name: "Default model" }).click();
  await page.getByRole("option", { name: "needs-key · Hosted" }).click();
  await expect(page.getByText("New agents now start on needs-key · Hosted.")).toBeVisible();
  await page.reload();
  const defaultModel = page.getByRole("combobox", { name: "Default model" });
  await expect(defaultModel).toContainText("needs-key · Hosted");

  // The budget counts dollars, so it leaves the added model out until it is set again in tokens.
  await expect(page.getByText("Used $0.00 of $12.50 this month.")).toBeVisible();
  await expect(page.getByRole("note")).toHaveText(
    "Usage of steps-1-unpriced does not count toward this budget in dollars. When it runs out, all models here pause. Set a budget in tokens to count every model.",
  );
  await page.getByRole("button", { name: "Set budget of Hosted" }).click();
  const tokens = page.getByLabel("Monthly budget in tokens");
  await expect(tokens).toHaveValue("");
  await expect(tokens).toHaveAccessibleDescription(/^This replaces the budget of \$12\.50\./u);
  await tokens.fill("5000");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Used 0 tokens of 5,000 tokens this month.")).toBeVisible();
  await expect(page.getByRole("note")).toHaveCount(0);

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
  await expect(defaultModel).toContainText("needs-key · Studio models");

  await page.getByRole("button", { name: "Remove steps-1-unpriced" }).click();
  await confirm(page, "Remove model");
  await expect(page.getByText("steps-1-unpriced was removed.")).toBeVisible();
  await page.getByRole("button", { name: "Remove needs-key" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("New agents start on this model");
  await page.getByRole("button", { name: "Cancel" }).click();

  await choose(page, "Actions for Studio models", "Remove");
  await expect(page.getByRole("alertdialog")).toContainText("New agents start on needs-key");
  await confirm(page, "Remove connection");
  await expect(page.getByText("Studio models was removed.")).toBeVisible();
  await expect(page.getByText("No models are connected")).toBeVisible();
});

test("an admin sees no models until the workspace is theirs", async ({
  team: { mira, ana, workspace },
}) => {
  await actOn(mira, workspace, "Ana Rivera", "Make admin");
  await expect(mira.getByText("Ana Rivera is now an admin.")).toBeVisible();

  await ana.goto(workspace + "/settings");
  await expect(ana.getByRole("button", { name: "Save changes" })).toBeVisible();
  await expect(ana.getByRole("link", { name: "Models" })).toHaveCount(0);
  await ana.goto(workspace + "/settings/models");
  await expect(heading(ana, "This item is unavailable")).toBeVisible();

  await actOn(mira, workspace, "Ana Rivera", "Transfer ownership");
  await confirm(mira, "Transfer ownership");
  await expect(mira.getByText("Ana Rivera now owns Forma Studio. You are an admin.")).toBeVisible();
  await expect(mira.getByRole("row", { name: /Mira Klein.*Admin/u })).toBeVisible();
  await expect(mira.getByRole("row", { name: /Ana Rivera.*Owner/u })).toBeVisible();
  await ana.reload();
  await expect(heading(ana, "Models")).toBeVisible();
  await mira.goto(workspace + "/settings/models");
  await expect(heading(mira, "This item is unavailable")).toBeVisible();
});

test("the first model shows on a page that was open before", async ({
  team: { mira, ana, workspace },
}) => {
  await ana.goto(await addAgent(ana, workspace, "Helper", null));
  await expect(ana.getByText("There is no model yet.")).toBeVisible();
  await pickModel(mira, workspace, "works");
  await ana.getByRole("button", { name: "Pick a model" }).click();
  await expect(ana.getByRole("option", { name: "works" })).toBeVisible();
});
