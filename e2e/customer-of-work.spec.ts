import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import {
  addCompany,
  addContact,
  addIssue,
  addProject,
  callApi,
  choose,
  confirm,
  delayAnswer,
  heading,
  test,
  workspaceIn,
} from "./person.ts";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const link = (page: Page, name: string) => page.getByRole("link", { name, exact: true });
const main = (page: Page) => page.getByRole("main");
const region = (page: Page, name: string) => main(page).getByRole("region", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog");
const activity = (page: Page) => region(page, "Activity");
const issuesIn = (page: Page, group: string) => region(page, group).getByText(/^FOR-\d+$/u);
const item = (page: Page, key: string) =>
  main(page)
    .getByRole("listitem")
    .filter({ has: page.getByText(key, { exact: true }) });

async function set(page: Page, field: string, value: string) {
  await button(page, field).click();
  await page.getByRole("combobox").fill(value === "No customer" ? "" : value);
  await page.getByRole("option", { name: value, exact: true }).click();
}
async function pick(page: Page, menu: RegExp, name: string) {
  await page.getByRole("button", { name: menu }).click();
  await page.getByRole("menuitemradio", { name, exact: true }).click();
}

/** Northstar and Halden Studio, and a project that has no customer yet. */
async function setUp(page: Page, workspace: string) {
  const northstar = await addCompany(page, workspace, { relationship: "customer" });
  const halden = await addCompany(page, workspace, { name: "Halden Studio" });
  const pilot = await addProject(page, workspace, { name: "Northstar pilot" });
  return { northstar, halden, pilot, within: { projectId: pilot.id, milestoneId: null } };
}

test("the customer of a project is that of all its issues at once, in every window", async ({
  team: { mira, ana, workspace },
}) => {
  const { halden, pilot, within } = await setUp(mira, workspace);
  await Promise.all(
    Array.from({ length: 24 }, (_, index) =>
      addIssue(mira, workspace, { title: `Step ${index + 1}`, assignment: within }),
    ),
  );
  await addIssue(mira, workspace, { title: "Alone", companyId: halden.id });
  await ana.goto(`${workspace}/issues?group=customer`);
  await expect(issuesIn(ana, "No customer")).toHaveCount(24);
  await expect(issuesIn(ana, "Halden Studio")).toHaveText(["FOR-25"]);

  await mira.goto(`${workspace}/projects/${pilot.id}`);
  await set(mira, "Customer: No customer", "Northstar");
  await expect(button(mira, "Customer: Northstar")).toBeVisible();
  await expect(issuesIn(ana, "Northstar")).toHaveCount(24);
  await expect(region(ana, "No customer")).toHaveCount(0);
  await mira.goto(`${workspace}/issues?group=customer`);
  await expect(issuesIn(mira, "Northstar")).toHaveCount(24);

  // Another customer moves them too, and the issue without a project keeps its own.
  await mira.goto(`${workspace}/projects/${pilot.id}`);
  await set(mira, "Customer: Northstar", "Halden Studio");
  await expect(issuesIn(ana, "Halden Studio")).toHaveCount(25);
  await set(mira, "Customer: Halden Studio", "Northstar");
  await expect(issuesIn(ana, "Northstar")).toHaveCount(24);
  await expect(issuesIn(ana, "Halden Studio")).toHaveText(["FOR-25"]);
  await expect(activity(mira)).toContainText("Mira Klein changed the customer");

  // The issue shows it and says nothing about it in its activity.
  await item(ana, "FOR-1").getByRole("link").click();
  await expect(main(ana).getByTitle("The customer of its project")).toHaveText("Northstar");
  await expect(activity(ana)).toContainText("created");
  await expect(activity(ana)).not.toContainText("customer");
});

test("an issue has a customer of its own until it goes into a project", async ({
  team: { mira, ana, workspace },
}) => {
  const { northstar, halden, pilot, within } = await setUp(mira, workspace);
  await callApi(
    mira,
    endpoints.changeProject,
    { workspaceId: workspaceIn(workspace), projectId: pilot.id },
    { property: "customer", from: null, to: northstar.id },
  );
  await addIssue(mira, workspace, { title: "Alone" });
  await addIssue(mira, workspace, { title: "Placed", assignment: within });
  await addIssue(mira, workspace, { title: "Hers", companyId: halden.id });
  await ana.goto(`${workspace}/issues?group=customer&layout=board`);
  await expect(issuesIn(ana, "Northstar")).toHaveText(["FOR-2"]);
  await mira.goto(`${workspace}/issues?group=customer&layout=board`);
  await item(mira, "FOR-1").dragTo(region(mira, "Halden Studio"));
  await expect(issuesIn(ana, "Halden Studio")).toHaveText(["FOR-3", "FOR-1"]);
  // An issue in a project stays with the customer of that project.
  await item(mira, "FOR-2").dragTo(region(mira, "Halden Studio"));
  await expect(issuesIn(mira, "Northstar")).toHaveText(["FOR-2"]);
  await item(mira, "FOR-2").getByRole("link").focus();
  await mira.keyboard.press("Shift+C");
  await expect(dialog(mira)).toContainText("has the customer of that project");
  await button(mira, "Close").first().click();

  // Whoever moves an issue into a project hears that its own customer went.
  await item(mira, "FOR-1").getByRole("link").click();
  await expect(button(mira, "Customer: Halden Studio")).toBeVisible();
  await pick(mira, /^Project: /u, "Northstar pilot");
  await expect(main(mira).getByTitle("The customer of its project")).toHaveText("Northstar");
  await expect(activity(mira)).toContainText("from Halden Studio to Northstar");
  await expect(issuesIn(ana, "Northstar")).toHaveCount(2);

  // Out of the project it keeps that customer, and anybody can choose another one.
  await pick(mira, /^Project: /u, "No project");
  await expect(button(mira, "Customer: Northstar")).toBeVisible();
  await set(mira, "Customer: Northstar", "No customer");
  await expect(issuesIn(ana, "No customer")).toHaveText(["FOR-1"]);
});

test("a board of many customers draws the cards of those that come near", async ({
  solo: { page, workspace },
}) => {
  for (let index = 11; index < 25; index += 1) {
    const { id } = await addCompany(page, workspace, { name: `Company ${index}` });
    await addIssue(page, workspace, { title: `For ${index}`, companyId: id });
  }
  await page.goto(`${workspace}/issues?group=customer&layout=board`);
  await expect(issuesIn(page, "Company 18")).toHaveCount(1);
  await expect(region(page, "Company 24").getByRole("heading")).toBeVisible();
  await expect(issuesIn(page, "Company 24")).toHaveCount(0);
  await region(page, "Company 24").scrollIntoViewIfNeeded();
  for (const index of [22, 23, 24]) {
    await expect(issuesIn(page, `Company ${index}`)).toHaveCount(1);
  }

  // The keys go there too.
  await page.reload();
  await expect(issuesIn(page, "Company 11")).toHaveCount(1);
  for (let index = 11; index < 25; index += 1) {
    await page.keyboard.press("j");
    await expect(region(page, `Company ${index}`).getByRole("link")).toBeFocused();
  }
});

test("a company in Trash is nobody's customer until it is back", async ({
  team: { mira, ana, workspace },
}) => {
  const { northstar } = await setUp(mira, workspace);
  const project = await addProject(mira, workspace, { name: "Rollout", companyId: northstar.id });
  await addIssue(mira, workspace, {
    title: "Placed",
    assignment: { projectId: project.id, milestoneId: null },
  });
  await addIssue(mira, workspace, { title: "Alone", companyId: northstar.id });
  await ana.goto(`${workspace}/issues?group=customer`);
  await expect(issuesIn(ana, "Northstar")).toHaveCount(2);
  await mira.goto(`${workspace}/sales/companies/${northstar.id}`);
  await choose(mira, "More actions", "Move to Trash");
  await expect(mira.getByRole("alertdialog")).toContainText(
    "Its projects and issues stay, without a customer until it is restored.",
  );
  await confirm(mira, "Move to Trash");
  await expect(issuesIn(ana, "No customer")).toHaveCount(2);
  await expect(region(ana, "Northstar")).toHaveCount(0);
  await mira.goto(`${workspace}/projects/${project.id}`);
  await expect(button(mira, "Customer: No customer")).toBeVisible();

  await callApi(
    mira,
    endpoints.restoreCompany,
    { workspaceId: workspaceIn(workspace), companyId: northstar.id },
    null,
  );
  await expect(issuesIn(ana, "Northstar")).toHaveCount(2);
  await expect(button(mira, "Customer: Northstar")).toBeVisible();
});

test("a name typed before the companies are there makes no second one", async ({
  solo: { page, workspace },
}) => {
  const { pilot } = await setUp(page, workspace);
  const companies = await delayAnswer(page, "GET", "**/companies");
  await page.goto(`${workspace}/projects/${pilot.id}`);
  await button(page, "Customer: No customer").click();
  await page.getByRole("combobox").fill("Northstar");
  await expect(page.getByText("Loading companies…")).toBeVisible();
  await page.keyboard.press("Enter");
  companies.release();
  await expect(page.getByRole("option")).toHaveText(["Northstar"]);
  await page.keyboard.press("Enter");
  await expect(button(page, "Customer: Northstar")).toBeVisible();
  await page.goto(`${workspace}/sales/companies`);
  await expect(page.getByRole("row", { name: /^Northstar/u })).toHaveCount(1);
});

test("a view groups by customer for everyone", async ({ team: { mira, ana, workspace } }) => {
  const { northstar, halden } = await setUp(mira, workspace);
  await addIssue(mira, workspace, { title: "One", companyId: northstar.id });
  await addIssue(mira, workspace, { title: "Two", companyId: halden.id });
  await addIssue(mira, workspace, { title: "Three" });
  await ana.goto(`${workspace}/issues`);
  await mira.goto(`${workspace}/issues`);
  await button(mira, "Filter").click();
  await mira.getByRole("menuitem", { name: "Customer", exact: true }).click();
  for (const name of ["Northstar", "No customer"]) {
    await mira.getByRole("menuitemcheckbox", { name, exact: true }).click();
  }
  await mira.keyboard.press("Escape");
  await mira.keyboard.press("Escape");
  await pick(mira, /^Group: /u, "Customer");
  await main(mira).getByRole("button", { name: "Save view" }).click();
  await dialog(mira).getByLabel("Name").fill("By customer");
  await button(mira, "Save view").last().click();
  await expect(heading(mira, "By customer")).toBeVisible();

  await ana.getByRole("list", { name: "Views" }).getByRole("link").click();
  await expect(issuesIn(ana, "Northstar")).toHaveText(["FOR-1"]);
  await expect(issuesIn(ana, "No customer")).toHaveText(["FOR-3"]);
  await expect(region(ana, "Halden Studio")).toHaveCount(0);
});

for (const width of [1280, 390]) {
  test(`the page of a company has its projects and issues, at ${width}px`, async ({
    solo: { page, workspace },
  }) => {
    await page.setViewportSize({ width, height: 820 });
    const { northstar, pilot, within } = await setUp(page, workspace);
    const ren = await addContact(page, workspace, { company: { kind: "known", id: northstar.id } });
    await callApi(
      page,
      endpoints.changeCompany,
      { workspaceId: workspaceIn(workspace), companyId: northstar.id },
      { property: "mainContact", from: null, to: ren.id },
    );
    for (const title of ["One", "Two"]) {
      await addIssue(page, workspace, { id: randomUUID(), title, assignment: within });
    }
    await addIssue(page, workspace, { title: "Elsewhere" });
    const path = `${workspace}/sales/companies/${northstar.id}`;
    await page.goto(path);
    await expect(region(page, "Projects")).toContainText("No project has this company");

    await button(page, "New project").click();
    await dialog(page).getByLabel("Name").fill("Rollout");
    await expect(dialog(page).getByRole("button", { name: "Customer: Northstar" })).toBeVisible();
    await button(page, "Create project").click();
    await expect(heading(page, "Rollout")).toBeVisible();
    await expect(button(page, "Customer: Northstar")).toBeVisible();
    await expect(link(page, "Ren Ito")).toBeVisible();

    await page.goto(`${workspace}/projects/${pilot.id}`);
    await set(page, "Customer: No customer", "Northstar");
    await expect(button(page, "Customer: Northstar")).toBeVisible();
    await link(page, "Open Northstar").click();
    await expect(heading(page, "Northstar")).toBeVisible();
    await expect(region(page, "Projects").getByRole("listitem")).toHaveCount(2);
    await expect(region(page, "Open issues").getByRole("listitem")).toHaveCount(2);

    await page.getByRole("tab", { name: "Issues" }).click();
    await expect(page).toHaveURL(new RegExp(`${path}/issues$`, "u"));
    await expect(main(page).getByText(/^FOR-\d+$/u)).toHaveCount(2);
    await button(page, "New issue").first().click();
    await expect(dialog(page).getByRole("button", { name: "Customer: Northstar" })).toBeVisible();
    await page.keyboard.type("Three");
    await page.keyboard.press("Enter");
    await expect(main(page).getByText(/^FOR-\d+$/u)).toHaveCount(3);

    await page.getByRole("tab", { name: "Projects" }).click();
    await expect(main(page).getByRole("row")).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}
