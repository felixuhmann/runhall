import { randomUUID } from "node:crypto";
import { expect, test as base } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";
import { linkFor } from "./mail.ts";

export interface Person {
  name: string;
  email: string;
  password: string;
  page: Page;
}

/** Closes the windows of a test when it ends. They would go on working and slow down the next ones. */
export const test = base.extend<{ closesWindows: undefined }>({
  closesWindows: [
    async ({ browser }, use) => {
      await use(undefined);
      await Promise.all(browser.contexts().map((context) => context.close()));
    },
    { auto: true },
  ],
});

/** A person with their own browser profile and an address no other test uses. */
export async function newPerson(browser: Browser, name: string): Promise<Person> {
  const context = await browser.newContext();
  const [first = name] = name.toLowerCase().split(" ");
  return {
    name,
    email: first + "." + randomUUID() + "@forma.example",
    password: "a long enough password",
    page: await context.newPage(),
  };
}

export const heading = (page: Page, name: string) =>
  page.getByRole("heading", { level: 1, name, exact: true });

async function confirmEmail(person: Person) {
  const { page, email } = person;
  await page.goto(await linkFor(email));
  await expect(heading(page, "Email confirmed")).toBeVisible();
  await page.getByRole("link", { name: "Sign in" }).click();
  await signIn(person);
}

/** Fills in the sign-up form and stops at the emailed link. */
export async function register({ page, name, email, password }: Person) {
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(heading(page, "Confirm your email")).toBeVisible();
}

export async function signUp(person: Person) {
  await register(person);
  await confirmEmail(person);
  await expect(heading(person.page, "Create workspace")).toBeVisible();
}

export async function signIn({ page, email, password }: Person) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Returns the path of the new workspace, such as /w/<id>. */
export async function createWorkspace(page: Page, name: string) {
  await page.goto("/workspaces/new");
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(/\/w\/[^/]+\/welcome$/u);
  return new URL(page.url()).pathname.replace(/\/[^/]+$/u, "");
}

export async function invite(page: Page, workspace: string, email: string) {
  await page.goto(workspace + "/settings/members");
  await page.getByRole("button", { name: "Invite" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText(`Invitation sent to ${email}.`)).toBeVisible();
}

/** Opens the emailed invitation, creates the invited account and joins. */
export async function joinAsNewAccount({ page, name, password }: Person, link: string) {
  await page.goto(link);
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account and join" }).click();
  await expect(heading(page, "Inbox")).toBeVisible();
}

/** Lets the next request to this address reach the server and drops the answer. */
export const loseAnswer = (page: Page, url: string) =>
  page.route(
    url,
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );

/** Adds a page at the top level, or below another one, and returns its address. */
export async function addPage(page: Page, title: string, text: string, parent?: string) {
  await page
    .getByRole("button", { name: parent ? `Add a page below ${parent}` : "New page", exact: true })
    .click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Untitled");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("textbox", { name: "Text", exact: true }).fill(text);
  await page.keyboard.press("ControlOrMeta+s");
  await expect(heading(page, title)).toBeVisible();
  await expect(page.getByTitle("Saved", { exact: true })).toBeVisible();
  return new URL(page.url()).pathname;
}

/** Opens a menu and chooses from it. */
export async function choose(page: Page, menu: string, item: string) {
  await page.getByRole("button", { name: menu, exact: true }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

/** Chooses from the menu of one person in Teammates. */
export async function actOn(page: Page, workspace: string, name: string, item: string) {
  await page.goto(workspace + "/settings/members");
  await choose(page, `Actions for ${name}`, item);
}

/** Goes ahead with what a dialog asks about. */
export const confirm = (page: Page, action: string) =>
  page.getByRole("alertdialog").getByRole("button", { name: action, exact: true }).click();

/** Saves a monthly budget in US dollars on the Models screen. An empty one removes the limit. */
export async function setBudget(page: Page, amount: string) {
  await page.getByRole("button", { name: "Set budget" }).click();
  await page.getByLabel("Monthly budget in US dollars").fill(amount);
  await page.getByRole("button", { name: "Save budget" }).click();
}
