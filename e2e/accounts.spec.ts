import { expect, test } from "@playwright/test";
import { linkFor } from "./mail.ts";
import {
  createWorkspace,
  heading,
  invite,
  joinAsNewAccount,
  newPerson,
  register,
  signIn,
  signUp,
} from "./person.ts";

test("every window follows the account that signs in", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const ana = await newPerson(browser, "Ana Rivera");
  await signUp(mira);
  await signUp(ana);
  await createWorkspace(mira.page, "Team", "Forma Studio");
  const secondWindow = await mira.page.context().newPage();
  await secondWindow.goto("/workspaces");
  await expect(secondWindow.getByRole("link", { name: /Forma Studio/u })).toBeVisible();

  await secondWindow.getByRole("button", { name: "Sign out" }).click();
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
  await mira.page.goto(await linkFor(ana.email, 2));
  await mira.page.getByLabel("New password").fill("another long password");
  await mira.page.getByRole("button", { name: "Save password" }).click();
  await expect(heading(mira.page, "The password is changed")).toBeVisible();
  await expect(mira.page.getByText("You are signed in as " + mira.email)).toBeVisible();
  await mira.page.getByRole("main").getByRole("button", { name: "Sign out" }).click();
  await expect(mira.page.getByText(/Your password is changed/u)).toBeVisible();
  await signIn({ ...ana, page: mira.page, password: "another long password" });
  await expect(mira.page.getByRole("banner").getByText("Ana Rivera")).toBeVisible();
});

test("a member who opens someone else's invitation learns whose it is", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const ana = await newPerson(browser, "Ana Rivera");
  await signUp(mira);
  const workspace = await createWorkspace(mira.page, "Team", "Forma Studio");
  await invite(mira.page, workspace, ana.email);
  const link = await linkFor(ana.email);
  await mira.page.goto(link);
  await expect(mira.page.getByText("This invitation is for " + ana.email)).toBeVisible();
  await mira.page.getByRole("main").getByRole("button", { name: "Sign out" }).click();
  await expect(mira.page.getByLabel("Name")).toBeVisible();
  await joinAsNewAccount({ ...ana, page: mira.page }, link);

  // The used link still leads Ana to the workspace.
  await mira.page.goto(link);
  await expect(heading(mira.page, "Inbox")).toBeVisible();
});

test("signing up twice ends with the password chosen in the inbox", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  await register(mira);
  await register({ ...mira, password: "another long password" });
  await mira.page.goto(await linkFor(mira.email, 2));
  await mira.page.getByLabel("New password").fill("a third long password");
  await mira.page.getByRole("button", { name: "Save password" }).click();
  await expect(mira.page.getByText(/Your password is changed/u)).toBeVisible();
  await signIn({ ...mira, password: "a third long password" });
  await expect(heading(mira.page, "Create workspace")).toBeVisible();
});
