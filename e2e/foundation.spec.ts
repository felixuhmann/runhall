import { expect } from "@playwright/test";
import type { Browser } from "@playwright/test";
import { linkFor } from "./mail.ts";
import {
  actOn,
  confirm,
  createWorkspace,
  heading,
  invite,
  joinAsNewAccount,
  newPerson,
  register,
  signIn,
  signUp,
  test,
} from "./person.ts";

/** Mira owns a workspace that Ana joined as a member through the emailed link. */
async function teamOfTwo(browser: Browser) {
  const mira = await newPerson(browser, "Mira Klein");
  const ana = await newPerson(browser, "Ana Rivera");
  await signUp(mira);
  const workspace = await createWorkspace(mira.page, "Forma Studio");
  await invite(mira.page, workspace, ana.email);
  const link = await linkFor(ana.email);
  await joinAsNewAccount(ana, link);
  return { mira, ana, workspace, link };
}

test("an invited person joins and sees only what a member may do", async ({ browser }) => {
  const { mira, ana, workspace, link } = await teamOfTwo(browser);

  await ana.page.goto(workspace + "/settings/members");
  await expect(ana.page.getByRole("row", { name: /Mira Klein.*Owner/u })).toBeVisible();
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

test("two tabs keep separate workspaces", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  await signUp(mira);
  const forma = await createWorkspace(mira.page, "Forma Studio");
  const secondTab = await mira.page.context().newPage();
  const juniper = await createWorkspace(secondTab, "Juniper");

  await mira.page.goto(forma + "/settings");
  await secondTab.goto(juniper + "/settings");
  await secondTab.getByLabel("Name").fill("My desk");
  await secondTab.getByRole("button", { name: "Save changes" }).click();
  await expect(secondTab.getByText("Changes saved.")).toBeVisible();
  await secondTab.reload();
  await expect(secondTab.getByLabel("Name")).toHaveValue("My desk");
  await mira.page.reload();
  await expect(mira.page.getByLabel("Name")).toHaveValue("Forma Studio");
});

test("outsiders and removed teammates get the same answer as a missing workspace", async ({
  browser,
}) => {
  const { mira, ana, workspace } = await teamOfTwo(browser);
  const outsider = await newPerson(browser, "Sam Stone");
  await signUp(outsider);
  await outsider.page.goto(workspace + "/inbox");
  await expect(heading(outsider.page, "This item is unavailable")).toBeVisible();
  const foreign = await outsider.page.getByRole("main").innerText();
  await outsider.page.goto("/w/00000000-0000-4000-8000-000000000000/inbox");
  await expect(heading(outsider.page, "This item is unavailable")).toBeVisible();
  await expect(outsider.page.getByRole("main")).toHaveText(foreign, { useInnerText: true });
  expect(foreign).not.toContain("Forma Studio");

  await actOn(mira.page, workspace, ana.name, "Remove");
  await confirm(mira.page, "Remove member");
  await expect(mira.page.getByText("Ana Rivera was removed.")).toBeVisible();
  await expect(mira.page.getByRole("row", { name: ana.name })).toHaveCount(0);

  await ana.page.getByRole("link", { name: "Settings" }).click();
  await expect(heading(ana.page, "This item is unavailable")).toBeVisible();
  await expect(ana.page.getByText("Forma Studio")).toHaveCount(0);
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
