import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import {
  addIssue,
  addObjective,
  addPage,
  addProject,
  choose,
  confirm,
  delayAnswer,
  heading,
  test,
} from "./person.ts";

const pages = (page: Page) => page.getByRole("navigation", { name: "Pages" });

test("who leaves while a page goes to Trash stays where they went", async ({
  solo: { page, workspace },
}) => {
  await page.goto(workspace + "/brain");
  await expect(heading(page, "Home")).toBeVisible();
  await addPage(page, "Launch", "Soon.");
  const trashing = await delayAnswer(page, "DELETE", "**/api/workspaces/*/pages/*");
  await choose(page, "More actions", "Move to Trash");
  await confirm(page, "Move to Trash");
  await trashing.arrived;
  await page.goBack();
  await expect(heading(page, "Home")).toBeVisible();
  const home = page.url();
  trashing.release();
  await expect(page.getByText("Launch is in Trash.")).toBeVisible();
  await expect(page).toHaveURL(home);
});

test("who leaves while an issue goes to Trash stays where they went", async ({
  solo: { page, workspace },
}) => {
  const parent = await addIssue(page, workspace, { title: "Invoice" });
  await addIssue(page, workspace, { title: "Find the error", parent: 1 });
  await page.goto(parent);
  await page
    .getByRole("region", { name: "Sub-issues" })
    .getByRole("link", { name: "Find the error" })
    .click();
  await expect(heading(page, "FOR-2")).toBeVisible();
  const trashing = await delayAnswer(page, "DELETE", "**/api/workspaces/*/issues/2");
  await choose(page, "More actions", "Move to Trash");
  await confirm(page, "Move to Trash");
  await trashing.arrived;
  await page.goBack();
  await expect(heading(page, "FOR-1")).toBeVisible();
  trashing.release();
  await expect(page.getByText("FOR-2 is in Trash.")).toBeVisible();
  await expect(heading(page, "FOR-1")).toBeVisible();
});

test("who leaves while a project goes to Trash stays where they went", async ({
  solo: { page, workspace },
}) => {
  const project = await addProject(page, workspace);
  const objective = await addObjective(page, workspace, [project.id]);
  await page.goto(`${workspace}/projects/objectives/${objective.id}`);
  await page.getByRole("main").getByRole("link", { name: project.name }).click();
  await expect(heading(page, project.name)).toBeVisible();
  const trashing = await delayAnswer(page, "DELETE", `**/projects/${project.id}`);
  await choose(page, "More actions", "Move to Trash");
  await confirm(page, "Move to Trash");
  await trashing.arrived;
  await page.goBack();
  await expect(heading(page, objective.name)).toBeVisible();
  trashing.release();
  await expect(page.getByText(`${project.name} is in Trash.`)).toBeVisible();
  await expect(heading(page, objective.name)).toBeVisible();
});

const waysToMake = {
  "the list of pages": (page: Page) =>
    page.getByRole("button", { name: "New page", exact: true }).click(),
  "the search": async (page: Page) => {
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("option", { name: "New page", exact: true }).click();
  },
};

for (const [from, makePage] of Object.entries(waysToMake)) {
  test(`who opens a page while a new one from ${from} is made stays on it`, async ({
    solo: { page, workspace },
  }) => {
    await page.goto(workspace + "/brain");
    const launch = await addPage(page, "Launch", "Soon.");
    await page.getByRole("link", { name: "Home", exact: true }).first().click();
    await expect(heading(page, "Home")).toBeVisible();
    const making = await delayAnswer(page, "POST", "**/api/workspaces/*/pages");
    await makePage(page);
    await making.arrived;
    await pages(page).getByRole("link", { name: "Launch", exact: true }).click();
    await expect(heading(page, "Launch")).toBeVisible();
    making.release();
    // By the time a change is saved, the new page has long been made.
    await page.getByLabel("Title", { exact: true }).fill("Launch day");
    await expect(pages(page).getByRole("link", { name: "Launch day", exact: true })).toBeVisible();
    await expect(pages(page).getByRole("link", { name: "Untitled", exact: true })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(launch + "$", "u"));
  });
}
