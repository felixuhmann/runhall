import { expect } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import { linkFor } from "./mail.ts";
import {
  actOn,
  callApi,
  confirm,
  createWorkspace,
  delayAnswer,
  heading,
  invite,
  joinAsNewAccount,
  loseReloads,
  newPerson,
  register,
  signIn,
  signUp,
  test,
  workspaceIn,
} from "./person.ts";

test("an invited person joins and sees only what a member may do", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const ana = await newPerson(browser, "Ana Rivera");
  await signUp(mira);
  const workspace = await createWorkspace(mira.page, "Forma Studio");
  await invite(mira.page, workspace, ana.email);
  const link = await linkFor(ana.email);
  await joinAsNewAccount(ana, link);

  await ana.page.goto(workspace + "/settings/members");
  await expect(ana.page.getByRole("row", { name: /Mira Klein.*Owner/u })).toBeVisible();
  await expect(ana.page).toHaveTitle("Teammates · Forma Studio · Runhall");
  await expect(ana.page.getByRole("row", { name: /Ana Rivera.*Member/u })).toBeVisible();
  await expect(ana.page.getByRole("button", { name: "Invite" })).toHaveCount(0);
  await ana.page.goto(workspace + "/settings");
  await expect(heading(ana.page, "General")).toBeVisible();
  await expect(ana.page.getByLabel("Name")).toBeDisabled();
  await expect(ana.page.getByRole("button", { name: "Save changes" })).toHaveCount(0);

  await actOn(mira.page, workspace, ana.name, "Make admin");
  await expect(mira.page.getByText("Ana Rivera is now an admin.")).toBeVisible();
  await ana.page.reload();
  await ana.page.getByLabel("Name").fill("Forma Labs");
  await ana.page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    ana.page.getByText(/^Owned by Mira Klein. Last saved .* by Ana Rivera/u),
  ).toBeVisible();

  const stranger = await newPerson(browser, "Sam Stone");
  await stranger.page.goto(link);
  await expect(heading(stranger.page, "This item is unavailable")).toBeVisible();
});

test("two tabs keep separate workspaces", async ({ solo: { page, workspace } }) => {
  const secondTab = await page.context().newPage();
  const juniper = await createWorkspace(secondTab, "Juniper");

  await page.goto(workspace + "/settings");
  await secondTab.goto(juniper + "/settings");
  await secondTab.getByLabel("Name").fill("My desk");
  await secondTab.getByRole("button", { name: "Save changes" }).click();
  await expect(secondTab.getByText("Changes saved.")).toBeVisible();
  await secondTab.reload();
  await expect(secondTab.getByLabel("Name")).toHaveValue("My desk");
  await page.reload();
  await expect(page.getByLabel("Name")).toHaveValue("Forma Studio");
});

test("settings show what another tab saved while the answer to an earlier save was on its way", async ({
  solo: { page, workspace },
}) => {
  await page.goto(workspace + "/settings");
  await page.getByLabel("Name").fill("By Mira");
  const workspaceId = workspaceIn(workspace);
  const { arrived, release } = await delayAnswer(page, "PATCH", "**/workspaces/" + workspaceId);
  await page.getByRole("button", { name: "Save changes" }).click();
  await arrived;
  const other = { name: "Renamed elsewhere", timeZone: "UTC", issuePrefix: "NEW" };
  await callApi(page, api.workspaces.edit, { workspaceId }, other);
  release();
  await expect(page.getByText("Changes saved.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("Renamed elsewhere");
  await expect(page.getByLabel("Issue prefix")).toHaveValue("NEW");
});

test("settings keep what someone writes while a save is on its way", async ({
  solo: { page, workspace },
}) => {
  await page.goto(workspace + "/settings");
  const [name, prefix] = [
    page.getByRole("textbox", { name: "Name" }),
    page.getByLabel("Issue prefix"),
  ];
  await name.fill("First name");
  await prefix.fill("ONE");
  const url = "**/workspaces/" + workspaceIn(workspace);
  const { arrived, release } = await delayAnswer(page, "PATCH", url);
  await page.getByRole("button", { name: "Save changes" }).click();
  await arrived;
  // Also what was there before the save is something new now.
  await name.fill("Forma Studio");
  release();
  await expect(page.getByText("Changes saved.")).toBeVisible();
  await expect(name).toHaveValue("Forma Studio");
  await expect(prefix).toHaveValue("ONE");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("button", { name: "Forma Studio, menu" })).toBeVisible();
});

test("settings keep a field that is put back while a save is on its way", async ({
  solo: { page, workspace },
}) => {
  await page.goto(workspace + "/settings");
  const name = page.getByRole("textbox", { name: "Name" });
  await name.fill("First name");
  const url = "**/workspaces/" + workspaceIn(workspace);
  const { arrived, release } = await delayAnswer(page, "PATCH", url);
  await page.getByRole("button", { name: "Save changes" }).click();
  await arrived;
  await name.fill("Forma Studio");
  // The window loads what is saved by now, before the answer to the save.
  await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("button", { name: "First name, menu" })).toBeVisible();
  await expect(name).toHaveValue("Forma Studio");
  release();
  await expect(page.getByText("Changes saved.")).toBeVisible();
  await expect(name).toHaveValue("Forma Studio");
});

test("settings show a name that someone else saved again while an earlier save was on its way", async ({
  solo: { page, workspace },
}) => {
  await page.goto(workspace + "/settings");
  const name = page.getByRole("textbox", { name: "Name" });
  await name.fill("First name");
  const workspaceId = workspaceIn(workspace);
  const { arrived, release } = await delayAnswer(page, "PATCH", "**/workspaces/" + workspaceId);
  await page.getByRole("button", { name: "Save changes" }).click();
  await arrived;
  // So the window never loads the name that it saved.
  const other = { name: "Forma Studio", timeZone: "UTC", issuePrefix: "FOR" };
  await callApi(page, api.workspaces.edit, { workspaceId }, other);
  release();
  await expect(page.getByText("Changes saved.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Forma Studio, menu" })).toBeVisible();
  await expect(name).toHaveValue("Forma Studio");
});

test("settings show what was saved when nothing loads after it", async ({
  solo: { page, workspace },
}) => {
  await page.goto(workspace + "/settings");
  await page.getByLabel("Name").fill("By Mira");
  await loseReloads(page, "**/workspaces/" + workspaceIn(workspace));
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Changes saved.")).toBeVisible();
  await expect(page.getByRole("button", { name: "By Mira, menu" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("By Mira");
});

test("outsiders and removed teammates get the same answer as a missing workspace", async ({
  browser,
  team: { mira, ana, workspace },
}) => {
  const outsider = await newPerson(browser, "Sam Stone");
  await signUp(outsider);
  await outsider.page.goto(workspace + "/inbox");
  await expect(heading(outsider.page, "This item is unavailable")).toBeVisible();
  const foreign = await outsider.page.getByRole("main").innerText();
  await outsider.page.goto("/w/00000000-0000-4000-8000-000000000000/inbox");
  await expect(heading(outsider.page, "This item is unavailable")).toBeVisible();
  await expect(outsider.page.getByRole("main")).toHaveText(foreign, { useInnerText: true });
  expect(foreign).not.toContain("Forma Studio");

  await ana.goto(workspace + "/inbox");
  await expect(heading(ana, "Inbox")).toBeVisible();
  await actOn(mira, workspace, "Ana Rivera", "Remove");
  await confirm(mira, "Remove member");
  await expect(mira.getByText("Ana Rivera was removed.")).toBeVisible();
  await expect(mira.getByRole("row", { name: "Ana Rivera" })).toHaveCount(0);

  await ana.getByRole("link", { name: "Settings" }).click();
  await expect(heading(ana, "This item is unavailable")).toBeVisible();
  await expect(ana.getByText("Forma Studio")).toHaveCount(0);
});

test("an unconfirmed account cannot sign in, and can ask for a new link", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const { page, email } = mira;
  await register(mira);

  await page.goto("/sign-in");
  await signIn(mira);
  await expect(page.getByText("Confirm your email address first.")).toBeVisible();
  await page.getByRole("button", { name: "Send a new link" }).click();
  await expect(page.getByText(/We sent a new link/u)).toBeVisible();
  await page.goto(await linkFor(email, 2));
  await page.getByRole("link", { name: "Sign in" }).click();
  await signIn(mira);
  await expect(heading(page, "Create workspace")).toBeVisible();

  await page.goto("/verify-email?token=broken");
  await expect(heading(page, "This link does not work")).toBeVisible();
});

test("the keyboard alone creates an account and a workspace", async ({ page }) => {
  const { keyboard } = page;
  await page.goto("/sign-up");
  await page.getByLabel("Name").focus();
  await keyboard.type("Mira Klein");
  await keyboard.press("Tab");
  const email = "mira." + crypto.randomUUID() + "@forma.example";
  await keyboard.type(email);
  await keyboard.press("Tab");
  await keyboard.type("a long enough password");
  await keyboard.press("Enter");
  await expect(heading(page, "Confirm your email")).toBeVisible();
  await page.goto(await linkFor(email));
  await page.getByRole("link", { name: "Sign in" }).focus();
  await keyboard.press("Enter");
  await page.getByLabel("Email").focus();
  await keyboard.type(email);
  await keyboard.press("Tab");
  await keyboard.type("a long enough password");
  await keyboard.press("Enter");
  await expect(heading(page, "Create workspace")).toBeVisible();

  await page.getByLabel("Name").focus();
  await keyboard.type("Forma Studio");
  await keyboard.press("Tab");
  await expect(page.getByLabel("Time zone")).toBeFocused();
  await page.getByRole("button", { name: "Create workspace" }).focus();
  await keyboard.press("Enter");
  await expect(heading(page, "Welcome to Forma Studio")).toBeVisible();
});
