import { expect, test } from "@playwright/test";
import type { Browser } from "@playwright/test";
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
  register,
  signIn,
  signUp,
} from "./person.ts";

/** Mira owns a team workspace that Ana joined as a member through the emailed link. */
async function teamOfTwo(browser: Browser) {
  const mira = await newPerson(browser, "Mira Klein");
  const ana = await newPerson(browser, "Ana Rivera");
  await signUp(mira);
  const workspace = await createWorkspace(mira.page, "Team", "Forma Studio");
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

test("two tabs keep separate workspaces, and a private one has no people", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  await signUp(mira);
  const team = await createWorkspace(mira.page, "Team", "Forma Studio");
  const secondTab = await mira.page.context().newPage();
  const personal = await createWorkspace(secondTab, "Private", "Personal");

  await mira.page.goto(team + "/settings");
  await secondTab.goto(personal + "/settings");
  await secondTab.getByLabel("Name").fill("My desk");
  await secondTab.getByRole("button", { name: "Save changes" }).click();
  await expect(secondTab.getByText("Changes saved.")).toBeVisible();
  await secondTab.reload();
  await expect(secondTab.getByLabel("Name")).toHaveValue("My desk");
  await mira.page.reload();
  await expect(mira.page.getByLabel("Name")).toHaveValue("Forma Studio");

  await expect(secondTab.getByRole("link", { name: "Teammates" })).toHaveCount(0);
  await secondTab.goto(personal + "/settings/members");
  await expect(heading(secondTab, "This item is unavailable")).toBeVisible();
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

test("ownership moves to one teammate and the former owner stays as an admin", async ({
  browser,
}) => {
  const { mira, ana, workspace } = await teamOfTwo(browser);
  await actOn(mira.page, workspace, ana.name, "Transfer ownership");
  await confirm(mira.page, "Transfer ownership");
  await expect(
    mira.page.getByText("Ana Rivera now owns Forma Studio. You are an admin."),
  ).toBeVisible();

  await ana.page.goto(workspace + "/settings/members");
  await expect(ana.page.getByRole("row", { name: /Mira Klein.*Admin/u })).toBeVisible();
  await expect(ana.page.getByRole("row", { name: /Ana Rivera.*Owner/u })).toBeVisible();
  await ana.page.getByRole("link", { name: "General" }).click();
  await expect(ana.page.getByText(/Transfer ownership to someone in Teammates/u)).toBeVisible();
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

test("a password reset works once and ends every other session", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  await signUp(mira);
  const elsewhere = { ...mira, page: await (await browser.newContext()).newPage() };
  await elsewhere.page.goto("/forgot-password");
  await elsewhere.page.getByLabel("Email").fill(mira.email);
  await elsewhere.page.getByRole("button", { name: "Send link" }).click();
  await expect(elsewhere.page.getByText(/we sent a link/u)).toBeVisible();

  const link = await linkFor(mira.email, 2);
  await elsewhere.page.goto(link);
  await elsewhere.page.getByLabel("New password").fill("another long password");
  await elsewhere.page.getByRole("button", { name: "Save password" }).click();
  await expect(elsewhere.page.getByText(/Your password is changed/u)).toBeVisible();
  await signIn(elsewhere);
  await expect(elsewhere.page.getByText("The email or password is wrong.")).toBeVisible();
  await signIn({ ...elsewhere, password: "another long password" });
  await expect(heading(elsewhere.page, "Create workspace")).toBeVisible();

  await mira.page.reload();
  await expect(heading(mira.page, "Sign in")).toBeVisible();
  await mira.page.goto(link);
  await mira.page.getByLabel("New password").fill("a third long password");
  await mira.page.getByRole("button", { name: "Save password" }).click();
  await expect(heading(mira.page, "This link does not work")).toBeVisible();
});

test("signing out in one tab signs out the others", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  await signUp(mira);
  const workspace = await createWorkspace(mira.page, "Team", "Forma Studio");
  const secondTab = await mira.page.context().newPage();
  await secondTab.goto(workspace + "/settings");
  await expect(heading(secondTab, "General")).toBeVisible();
  await choose(mira.page, mira.name, "Sign out");
  await expect(heading(mira.page, "Sign in")).toBeVisible();
  await expect(heading(secondTab, "Sign in")).toBeVisible();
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
  await keyboard.type("Personal");
  await keyboard.press("Tab");
  await expect(page.getByRole("radio", { name: "Team" })).toBeFocused();
  await keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: "Private" })).toBeChecked();
  await keyboard.press("Tab");
  await expect(page.getByLabel("Time zone")).toBeFocused();
  await page.getByRole("button", { name: "Create workspace" }).focus();
  await keyboard.press("Enter");
  await expect(heading(page, "Inbox")).toBeVisible();
});
