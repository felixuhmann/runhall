import { expect } from "@playwright/test";
import { linkFor } from "./mail.ts";
import {
  confirm,
  createWorkspace,
  heading,
  invite,
  joinAsNewAccount,
  loseAnswer,
  newPerson,
  signUp,
  test,
} from "./person.ts";

test("a changed second try creates what the form says", async ({ browser }) => {
  const { page, ...mira } = await newPerson(browser, "Mira Klein");
  await signUp({ page, ...mira });
  await page.getByLabel("Name").fill("Forma Studio");
  await loseAnswer(page, "**/api/workspaces/*");
  const create = page.getByRole("button", { name: "Create workspace" });
  await create.click();
  await expect(page.getByRole("alert")).toBeVisible();

  await page.getByLabel("Name").fill("Juniper");
  await create.click();
  await expect(page.getByText(/An earlier try already created a workspace/u)).toBeVisible();
  await create.click();
  await expect(heading(page, "Welcome to Juniper")).toBeVisible();
  await page.goto("/workspaces");
  await expect(page.getByRole("link", { name: /Forma Studio.*Owner/u })).toBeVisible();
  await expect(page.getByRole("link", { name: /Juniper.*Owner/u })).toBeVisible();
});

test("joining continues where it was cut off", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  await signUp(mira);
  const workspace = await createWorkspace(mira.page, "Forma Studio");
  const tryToJoin = async (name: string, lostStep: string) => {
    const person = await newPerson(browser, name);
    const { page } = person;
    await invite(mira.page, workspace, person.email);
    await page.goto(await linkFor(person.email));
    await loseAnswer(page, lostStep);
    await page.getByLabel("Name").fill(name);
    await page.getByLabel("Password").fill(person.password);
    await page.getByRole("button", { name: "Create account and join" }).click();
    return page;
  };

  const ana = await tryToJoin("Ana Rivera", "**/api/join/sign-up");
  await expect(ana.getByRole("alert")).toBeVisible();
  await ana.getByRole("button", { name: "Create account and join" }).click();
  await expect(heading(ana, "Inbox")).toBeVisible();

  const jay = await tryToJoin("Jay Moss", "**/api/auth/sign-in/email");
  await jay.getByRole("button", { name: "Accept invitation" }).click();
  await expect(heading(jay, "Inbox")).toBeVisible();

  const kim = await tryToJoin("Kim Vale", "**/api/join");
  await expect(heading(kim, "Inbox")).toBeVisible();
});

test("Back after leaving shows nothing of the workspace", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const ana = await newPerson(browser, "Ana Rivera");
  await signUp(mira);
  const workspace = await createWorkspace(mira.page, "Forma Studio");
  await invite(mira.page, workspace, ana.email);
  const { page } = ana;
  await joinAsNewAccount(ana, await linkFor(ana.email));
  await page.getByRole("link", { name: "Settings" }).click();
  await loseAnswer(page, "**/api/workspaces/*/members/*");
  await page.getByRole("button", { name: "Leave workspace" }).click();
  await confirm(page, "Leave workspace");
  await expect(heading(page, "This item is unavailable")).toBeVisible();
  await page.getByRole("link", { name: "Your workspaces" }).click();
  await expect(heading(page, "Your workspaces")).toBeVisible();

  await page.route("**/api/workspaces/**", (route) => route.abort());
  await page.goBack();
  await expect(heading(page, "This did not load")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Mira Klein")).toHaveCount(0);
});

test("the owner deletes a workspace after typing its name", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const ana = await newPerson(browser, "Ana Rivera");
  await signUp(mira);
  const { page } = mira;
  const workspace = await createWorkspace(page, "Forma Studio");
  await invite(page, workspace, ana.email);
  await joinAsNewAccount(ana, await linkFor(ana.email));
  await ana.page.goto(workspace + "/settings");
  await expect(ana.page.getByRole("button", { name: "Leave workspace" })).toBeEnabled();
  await expect(ana.page.getByRole("button", { name: "Delete workspace" })).toHaveCount(0);

  await page.goto(workspace + "/settings");
  await expect(page.getByRole("button", { name: "Leave workspace" })).toBeDisabled();
  await page.getByRole("button", { name: "Delete workspace" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Delete Forma Studio?" });
  const go = dialog.getByRole("button", { name: "Delete workspace" });
  await expect(go).toBeDisabled();
  await dialog.getByLabel("Type Forma Studio to go ahead").fill("Forma");
  await expect(go).toBeDisabled();
  await dialog.getByLabel("Type Forma Studio to go ahead").fill("Forma Studio");
  await go.click();
  await expect(heading(page, "Create workspace")).toBeVisible();
  await ana.page.getByRole("link", { name: "Inbox" }).click();
  await expect(heading(ana.page, "This item is unavailable")).toBeVisible();
});
