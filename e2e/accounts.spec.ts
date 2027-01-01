import { expect } from "@playwright/test";
import { linkFor } from "./mail.ts";
import {
  choose,
  createWorkspace,
  delayAnswer,
  heading,
  invite,
  joinAsNewAccount,
  newPerson,
  register,
  signIn,
  signUp,
  test,
} from "./person.ts";

test("every window follows the account that signs in", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const ana = await newPerson(browser, "Ana Rivera");
  await signUp(mira);
  await signUp(ana);
  await createWorkspace(mira.page, "Forma Studio");
  const secondWindow = await mira.page.context().newPage();
  await secondWindow.goto("/workspaces");
  await expect(secondWindow.getByRole("link", { name: /Forma Studio/u })).toBeVisible();

  const loaded = secondWindow.waitForEvent("load");
  await choose(secondWindow, mira.name, "Sign out");
  await loaded;
  await expect(heading(mira.page, "Sign in")).toBeVisible();
  await signIn({ ...ana, page: secondWindow });
  await expect(heading(secondWindow, "Create workspace")).toBeVisible();
  await expect(mira.page.getByRole("banner").getByText("Ana Rivera")).toBeVisible();
  await expect(mira.page.getByText("Forma Studio")).toHaveCount(0);
});

test("a link for one account says who is signed in and never acts as them", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const ana = await newPerson(browser, "Ana Rivera");
  await signUp(mira);
  await register(ana);

  await mira.page.goto(await linkFor(ana.email));
  await expect(heading(mira.page, "Email confirmed")).toBeVisible();
  await expect(mira.page.getByText("You are signed in as " + mira.email)).toBeVisible();

  await ana.page.goto("/forgot-password");
  await ana.page.getByLabel("Email").fill(ana.email);
  await ana.page.getByRole("button", { name: "Send link" }).click();
  const link = await linkFor(ana.email, 2);
  await mira.page.goto(link);
  await mira.page.getByLabel("New password").fill("another long password");
  await mira.page.getByRole("button", { name: "Save password" }).click();
  await expect(heading(mira.page, "The password is changed")).toBeVisible();
  await expect(mira.page.getByText("You are signed in as " + mira.email)).toBeVisible();
  await mira.page.getByRole("main").getByRole("button", { name: "Sign out" }).click();
  await expect(mira.page.getByText(/Your password is changed/u)).toBeVisible();
  await signIn({ ...ana, page: mira.page });
  await expect(mira.page.getByText("The email or password is wrong.")).toBeVisible();
  await signIn({ ...ana, page: mira.page, password: "another long password" });
  await expect(mira.page.getByRole("banner").getByText("Ana Rivera")).toBeVisible();

  await ana.page.goto(link);
  await ana.page.getByLabel("New password").fill("a third long password");
  await ana.page.getByRole("button", { name: "Save password" }).click();
  await expect(heading(ana.page, "This link does not work")).toBeVisible();
});

test("a new password leads to signing in, but not for someone who left meanwhile", async ({
  browser,
}) => {
  const { page, ...mira } = await newPerson(browser, "Mira Klein");
  await register({ ...mira, page });
  const replace = async (password: string, count: number) => {
    await page.goto("/forgot-password");
    await page.getByLabel("Email").fill(mira.email);
    await page.getByRole("button", { name: "Send link" }).click();
    await page.goto(await linkFor(mira.email, count));
    await page.getByLabel("New password").fill(password);
    await page.getByRole("button", { name: "Save password" }).click();
  };
  await replace("another long password", 2);
  await expect(page.getByText(/Your password is changed/u)).toBeVisible();

  const { arrived, release, delivered } = await delayAnswer(page, "POST", "**/reset-password");
  await replace("a third long password", 3);
  await arrived;
  await page.getByRole("banner").getByRole("link").click();
  await expect(heading(page, "Sign in")).toBeVisible();
  release();
  await delivered;
  await expect(page.waitForURL(/reset=done/u, { timeout: 1000 })).rejects.toThrow("Timeout");
});

test("a member who opens someone else's invitation learns whose it is", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const ana = await newPerson(browser, "Ana Rivera");
  await signUp(mira);
  const workspace = await createWorkspace(mira.page, "Forma Studio");
  await invite(mira.page, workspace, ana.email);
  const link = await linkFor(ana.email);
  await mira.page.goto(link);
  await expect(mira.page.getByText("This invitation is for " + ana.email)).toBeVisible();
  // The form shows up shortly before the page loads anew.
  const loaded = mira.page.waitForEvent("load");
  await mira.page.getByRole("main").getByRole("button", { name: "Sign out" }).click();
  await loaded;
  await expect(mira.page.getByLabel("Name")).toBeVisible();
  await joinAsNewAccount({ ...ana, page: mira.page }, link);

  // The used link still leads Ana to the workspace.
  await mira.page.goto(link);
  await expect(heading(mira.page, "Inbox")).toBeVisible();
});
