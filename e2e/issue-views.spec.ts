import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import type { IssueViewSettings } from "../packages/shared/src/index.ts";
import {
  addIssue,
  addProject,
  callApi,
  choose,
  confirm,
  delayAnswer,
  heading,
  loseAnswer,
  test,
  workspaceIn,
} from "./person.ts";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const main = (page: Page) => page.getByRole("main");
const dialog = (page: Page) => page.getByRole("dialog");
/** Every number on the screen, from top to bottom and from left to right. */
const numbers = (page: Page) => main(page).getByText(/^FOR-\d+$/u);
const saved = (page: Page, name: string) =>
  page.getByRole("list", { name: "Views" }).getByRole("listitem").filter({ hasText: name });
const link = (page: Page, name: string) => saved(page, name).getByRole("link");
const pathOf = (page: Page) => page.url().slice(new URL(page.url()).origin.length);
/** The address follows a moment after the screen. */
const expectPath = (page: Page, path: string) =>
  expect(page).toHaveURL(new RegExp(`${path.replace("?", String.raw`\?`)}$`, "u"));

async function filterBy(page: Page, field: string, ...values: Array<string>) {
  await button(page, "Filter").click();
  await page.getByRole("menuitem", { name: field, exact: true }).click();
  for (const name of values) {
    await page.getByRole("menuitemcheckbox", { name, exact: true }).click();
  }
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
}
async function pick(page: Page, menu: RegExp, name: string) {
  await page.getByRole("button", { name: menu }).click();
  await page.getByRole("menuitemradio", { name, exact: true }).click();
}
async function saveAs(page: Page, name: string) {
  await dialog(page).getByLabel("Name").fill(name);
  await dialog(page).getByRole("button", { name: "Save view" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(heading(page, name)).toBeVisible();
}
/** Saves settings without the screen, for what a test needs and does not prove. */
const addView = (
  page: Page,
  workspace: string,
  name: string,
  settings: Partial<IssueViewSettings> = {},
) =>
  callApi(
    page,
    api.views.create,
    { workspaceId: workspaceIn(workspace) },
    {
      id: randomUUID(),
      kind: "issue",
      name,
      settings: {
        view: "active",
        status: [],
        priority: ["high"],
        assignee: [],
        agent: [],
        label: [],
        project: [],
        deal: [],
        customer: [],
        due: [],
        group: "status",
        order: "priority",
        layout: "list",
        ...settings,
      },
    },
  );

/** Of five issues only 1 and 4 are active and high. */
async function addFive(page: Page, workspace: string) {
  const labels = await Promise.all(
    ["Bug", "Design"].map((name) =>
      callApi(
        page,
        api.labels.create,
        { workspaceId: workspaceIn(workspace) },
        { id: randomUUID(), name },
      ),
    ),
  );
  const [bug = "", design = ""] = labels.map(({ id }) => id);
  await addIssue(page, workspace, { title: "One", priority: "high", labelIds: [bug] });
  await addIssue(page, workspace, { title: "Two", priority: "high", status: "done" });
  await addIssue(page, workspace, { title: "Three", priority: "low" });
  await addIssue(page, workspace, { title: "Four", priority: "high", labelIds: [bug, design] });
  await addIssue(page, workspace, { title: "Five", priority: "high", status: "backlog" });
}

test("a view shows the same to everyone, and only Update view changes it", async ({
  team: { mira, ana, workspace },
}) => {
  await addFive(mira, workspace);
  await ana.goto(`${workspace}/issues`);
  await expect(numbers(ana)).toHaveCount(3);

  await mira.goto(`${workspace}/issues`);
  await filterBy(mira, "Priority", "High");
  await pick(mira, /^Group: /u, "Label");
  await pick(mira, /^Order: /u, "Newest");
  await button(mira, "Board").click();
  await main(mira).getByRole("button", { name: "Save view" }).click();
  await saveAs(mira, "Urgent work");
  const both = ["FOR-4", "FOR-1", "FOR-4"];
  await expect(numbers(mira)).toHaveText(both);
  await expect(mira).toHaveURL(/\/issues\?saved=[0-9a-f-]{36}$/u);
  const short = pathOf(mira);

  // Without a reload. The count is that of the issues, not of the cards.
  await link(ana, "Urgent work").click();
  await expect(numbers(ana)).toHaveText(both);
  await expect(button(ana, "Board")).toHaveAttribute("aria-pressed", "true");
  await expect(saved(ana, "Urgent work")).toContainText("2");
  await expect(main(ana).getByText("In Active")).toBeVisible();
  await expect(link(ana, "Urgent work")).toHaveAttribute("aria-current", "page");
  await expect(ana.getByRole("link", { name: "Active", exact: true })).not.toHaveAttribute(
    "aria-current",
  );
  await expectPath(ana, short);

  // Ana looks at more. That stays hers, also on an issue, after a reload and in a copied address.
  await button(ana, "Remove filter Priority").click();
  await button(ana, "List").click();
  await expect(numbers(ana)).toHaveText(["FOR-4", "FOR-1", "FOR-4", "FOR-3"]);
  await main(ana).getByRole("link", { name: "Four" }).first().click();
  await expect(ana.getByText("1 of 3")).toBeVisible();
  await ana.keyboard.press("j");
  await expect(ana.getByText("2 of 3")).toBeVisible();
  await expect(link(ana, "Urgent work")).toHaveAttribute("aria-current", "page");
  await ana.getByRole("navigation").getByRole("link", { name: "Urgent work" }).click();
  const hers = ["FOR-4", "FOR-1", "FOR-4", "FOR-3"];
  await expect(numbers(ana)).toHaveText(hers);
  await ana.reload();
  await expect(numbers(ana)).toHaveText(hers);
  await expect(ana).toHaveURL(/&edit=1$/u);
  const copied = pathOf(ana);
  await expect(saved(ana, "Urgent work")).toContainText("2");
  await expect(numbers(mira)).toHaveText(both);
  await mira.reload();
  await expect(numbers(mira)).toHaveText(both);

  // Without the filter and without Active everyone sees all five.
  await button(ana, "Remove In Active").click();
  await expect(button(ana, "Clear filters")).toHaveCount(0);
  await button(ana, "Update view").click();
  await expect(button(ana, "Update view")).toHaveCount(0);
  await expectPath(ana, short);
  await expect(saved(mira, "Urgent work")).toContainText("5");
  await expect(numbers(mira)).toHaveCount(6);
  await expect(main(mira).getByText("In Active")).toHaveCount(0);

  // The address with the changes still shows them, and Reset shows the view.
  await mira.goto(copied);
  await expect(numbers(mira)).toHaveText(hers);
  await button(mira, "Reset").click();
  await expect(numbers(mira)).toHaveCount(6);
  await expectPath(mira, short);
});

test("of two different changes one is refused, and its author keeps it", async ({
  team: { mira, ana, workspace },
}) => {
  await addFive(mira, workspace);
  const { id } = await addView(mira, workspace, "Urgent work");
  for (const page of [mira, ana]) {
    await page.goto(`${workspace}/issues?saved=${id}`);
    await expect(numbers(page)).toHaveText(["FOR-4", "FOR-1"]);
  }
  await filterBy(ana, "Label", "Design");
  await expect(numbers(ana)).toHaveText(["FOR-4"]);
  await button(mira, "Remove filter Priority").click();
  await button(mira, "Update view").click();
  await expect(button(mira, "Update view")).toHaveCount(0);
  // Ana has heard of it, and sees what she chose.
  await expect(saved(ana, "Urgent work")).toContainText("3");
  await button(ana, "Update view").click();
  await expect(ana.getByText("Someone else changed this view since.")).toBeVisible();
  await expect(numbers(ana)).toHaveText(["FOR-4"]);
  await expect(numbers(mira)).toHaveCount(3);
  await button(ana, "Reset").click();
  await expect(numbers(ana)).toHaveCount(3);
  await expect(ana.getByText("Someone else changed this view since.")).toHaveCount(0);
  await filterBy(ana, "Label", "Design");
  await choose(ana, "View actions", "Save as new view");
  await saveAs(ana, "Design work");
  await expect(numbers(ana)).toHaveText(["FOR-4"]);
  await expect(saved(mira, "Design work")).toContainText("1");
  await link(ana, "Urgent work").click();
  await expect(numbers(ana)).toHaveCount(3);
  await expect(ana.getByText("Someone else changed this view since.")).toHaveCount(0);

  // What someone chooses while an update is on its way is not lost.
  await filterBy(ana, "Priority", "High");
  const held = await delayAnswer(ana, "PUT", "**/settings");
  await button(ana, "Update view").click();
  await held.arrived;
  await button(ana, "Board").click();
  held.release();
  await expect(ana.getByText("Everyone sees the view like this now.")).toBeVisible();
  await expect(button(ana, "Board")).toHaveAttribute("aria-pressed", "true");
  // The message covers no button of the view. It would stay as long as the mouse rests on it.
  const bottom = await button(ana, "Update view").evaluate(
    (it) => it.getBoundingClientRect().bottom,
  );
  const message = ana.locator("[data-sonner-toast]").first();
  await expect
    .poll(() => message.evaluate((it) => it.getBoundingClientRect().top))
    .toBeGreaterThan(bottom);
  await button(ana, "Update view").click();
  await expect(button(ana, "Update view")).toHaveCount(0);
  await expect(button(mira, "Board")).toHaveAttribute("aria-pressed", "true");
});

test("a view is renamed and deleted for everyone", async ({ team: { mira, ana, workspace } }) => {
  await addFive(mira, workspace);
  const { id } = await addView(mira, workspace, "Urgent work");
  await ana.goto(`${workspace}/issues?saved=${id}`);
  await button(ana, "Board").click();
  await mira.goto(`${workspace}/issues?saved=${id}`);
  await choose(mira, "View actions", "Rename view");
  await dialog(mira).getByLabel("Name").fill("  Fires ");
  await mira.keyboard.press("Enter");
  await expect(heading(mira, "Fires")).toBeVisible();
  // It takes none of the changes of Ana away.
  await expect(heading(ana, "Fires")).toBeVisible();
  await expect(button(ana, "Board")).toHaveAttribute("aria-pressed", "true");

  await choose(mira, "View actions", "Delete view");
  await confirm(mira, "Delete view");
  await expect(heading(mira, "Active")).toBeVisible();
  await expect(link(mira, "Fires")).toHaveCount(0);
  await expect(ana.getByText("Someone deleted this view.")).toBeVisible();
  await expect(numbers(ana)).toHaveText(["FOR-4", "FOR-1"]);
  await expect(button(ana, "Update view")).toHaveCount(0);

  // A new issue that someone writes stays when the view goes.
  await ana.goto(`${workspace}/issues?saved=${id}`);
  await expect(ana.getByText("This view is unavailable")).toBeVisible();
  await ana.keyboard.press("v");
  await expectPath(ana, `${workspace}/issues?saved=${id}`);
  await expect(button(ana, "Save view")).toHaveCount(0);
  await ana.getByRole("link", { name: "Open Active" }).click();
  await expect(numbers(ana)).toHaveCount(3);
  await ana.goto(`${workspace}/issues/1?saved=${id}`);
  await expect(ana.getByRole("heading", { name: "FOR-1" })).toBeVisible();
  await expect(link(ana, "Fires")).toHaveCount(0);
  await expect(ana.getByText(/^\d+ of \d+$/u)).toHaveCount(0);
  await ana.goto(`${workspace}/issues`);
  const other = await addView(mira, workspace, "Short-lived");
  await link(ana, "Short-lived").click();
  await button(ana, "New issue").click();
  await dialog(ana).getByLabel("Title").fill("Kept words");
  await callApi(
    mira,
    api.views.delete,
    { workspaceId: workspaceIn(workspace), viewId: other.id },
    null,
  );
  await expect(ana.getByText("This view is unavailable")).toBeAttached();
  await expect(dialog(ana).getByLabel("Title")).toHaveValue("Kept words");
});

test("a lost answer makes no second view", async ({ solo: { page, workspace } }) => {
  await page.goto(`${workspace}/issues?view=all&layout=board`);
  await main(page).getByRole("button", { name: "Save view" }).click();
  const save = dialog(page).getByRole("button", { name: "Save view" });
  await save.click();
  await expect(dialog(page).getByText("Enter a name.")).toBeVisible();
  await dialog(page).getByLabel("Name").fill("Everything");
  await loseAnswer(page, "**/views");
  await save.click();
  await expect(dialog(page).getByText("Check your connection and try again.")).toBeVisible();
  await dialog(page).getByLabel("Name").fill("Every issue");
  await save.click();
  await expect(dialog(page).getByText("An earlier try already saved “Everything”")).toBeVisible();
  await dialog(page).getByLabel("Name").fill("Everything");
  await page.keyboard.press("Escape");
  await page.getByRole("alertdialog").getByRole("button").last().click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Views" }).getByRole("listitem")).toHaveCount(1);
  await link(page, "Everything").click();
  await expect(button(page, "Board")).toHaveAttribute("aria-pressed", "true");
});

test("an issue added in a view belongs there, and what is gone can be removed", async ({
  team: { mira, ana, workspace },
}) => {
  const [workspaceId, project] = [
    workspaceIn(workspace),
    await addProject(mira, workspace, { name: "Mobile" }),
  ];
  const bug = await callApi(
    mira,
    api.labels.create,
    { workspaceId },
    { id: randomUUID(), name: "Bug" },
  );
  const { id } = await addView(mira, workspace, "My mobile bugs", {
    view: "mine",
    label: [bug.id],
    project: [project.id],
  });
  for (const [page, name] of [
    [mira, "Mira Klein"],
    [ana, "Ana Rivera"],
  ] as const) {
    await page.goto(`${workspace}/issues?saved=${id}`);
    await expect(page.getByText("No issues match these filters")).toBeVisible();
    await page.keyboard.press("c");
    await expect(dialog(page).getByRole("button", { name: `Assignee: ${name}` })).toBeVisible();
    await expect(dialog(page).getByRole("button", { name: "Project: Mobile" })).toBeVisible();
    await expect(dialog(page).getByRole("button", { name: "Labels: Bug" })).toBeVisible();
    await dialog(page).getByLabel("Title").fill(`Of ${name}`);
    await button(page, "Create issue").click();
    await expect(dialog(page)).toHaveCount(0);
    // Each sees only their own.
    await expect(numbers(page)).toHaveCount(1);
    await expect(main(page).getByRole("link", { name: `Of ${name}` })).toBeVisible();
    await expect(saved(page, "My mobile bugs")).toContainText("1");
  }

  const target = { workspaceId, projectId: project.id };
  await callApi(mira, api.projects.trash, target, null);
  await expect(numbers(mira)).toHaveCount(0);
  await expect(mira.getByText("Project: Unavailable project")).toBeVisible();
  await callApi(mira, api.projects.restore, target, null);
  await expect(numbers(mira)).toHaveCount(1);

  // A deleted label leaves the view, and stays in an address that is no view.
  await ana.goto(`${workspace}/issues?view=all&label=${bug.id}`);
  await expect(numbers(ana)).toHaveCount(2);
  await callApi(mira, api.labels.delete, { workspaceId, labelId: bug.id }, null);
  await expect(button(mira, "Remove filter Label")).toHaveCount(0);
  await expect(button(mira, "Remove filter Project")).toBeVisible();
  await expect(button(mira, "Update view")).toHaveCount(0);
  await expect(numbers(mira)).toHaveCount(1);
  await expect(ana.getByText("Label: Deleted label")).toBeVisible();
  await expect(numbers(ana)).toHaveCount(0);
  await button(ana, "Remove filter Label").click();
  await expect(numbers(ana)).toHaveCount(2);
});

test("a new issue keeps its words when someone changes or deletes the view behind it", async ({
  team: { mira, ana, workspace },
}) => {
  await addFive(mira, workspace);
  const { id } = await addView(mira, workspace, "Bugs");
  for (const page of [mira, ana]) {
    await page.goto(`${workspace}/issues?saved=${id}`);
  }
  await button(mira, "New issue in To do").click();
  await dialog(mira).getByLabel("Title").fill("Six");
  await pick(ana, /^Group/u, "Priority");
  await button(ana, "Update view").click();
  await expect(mira.getByText("Group: Priority")).toBeVisible();
  await expect(dialog(mira).getByLabel("Title")).toHaveValue("Six");
  await button(ana, "View actions").click();
  await ana.getByRole("menuitem", { name: "Delete view" }).click();
  await confirm(ana, "Delete view");
  await expect(mira.getByText("This view is unavailable")).toBeVisible();
  await button(mira, "Create issue").click();
  await expect(mira.getByText("FOR-6 created")).toBeVisible();
});

test("a new issue is for nobody who has left", async ({ team: { mira, ana, workspace } }) => {
  const workspaceId = workspaceIn(workspace);
  const { user } = await callApi(ana, api.accounts.me, {}, null);
  await addFive(mira, workspace);
  const { id } = await addView(mira, workspace, "Of Ana", {
    view: "all",
    priority: [],
    assignee: [user.id],
  });
  // What a view asks for comes with the list, so the dialog waits for it.
  for (const [path, title] of [
    ["issues/1", "FOR-1"],
    ["issues", "Saved view"],
  ] as const) {
    const list = await delayAnswer(mira, "POST", "**/issues/list");
    await mira.goto(`${workspace}/${path}?saved=${id}`);
    await list.arrived;
    await expect(heading(mira, title)).toBeVisible();
    await mira.keyboard.press("c");
    await expect(dialog(mira)).toHaveCount(0);
    list.release();
    await expect(dialog(mira).getByRole("button", { name: "Assignee: Ana Rivera" })).toBeVisible();
  }
  await dialog(mira).getByLabel("Title").fill("Incoming invoices");
  await callApi(mira, api.people.remove, { workspaceId, userId: user.id }, null);
  await expect(dialog(mira).getByRole("alert")).toContainText("The assignee has left");
  await expect(dialog(mira).getByRole("button", { name: "Assignee: No assignee" })).toBeVisible();
  await button(mira, "Create issue").click();
  await expect(dialog(mira)).toHaveCount(0);
  const { issues } = await callApi(mira, api.issues.list, { workspaceId }, { since: null });
  expect(issues.find(({ title }) => title === "Incoming invoices")?.assignee).toBeNull();
});

test("on a phone and by keyboard a view is saved, changed and deleted", async ({
  solo: { page, workspace },
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await addFive(page, workspace);
  await page.goto(`${workspace}/issues?priority=high`);
  await expect(numbers(page)).toHaveCount(2);
  const name = "Everything that is urgent and that somebody has to look at before Friday noon";
  await main(page).getByRole("button", { name: "Save view" }).focus();
  await page.keyboard.press("Enter");
  await expect(dialog(page).getByLabel("Name")).toBeFocused();
  await page.keyboard.type(name);
  await page.keyboard.press("Enter");
  await expect(heading(page, name)).toBeVisible();
  await button(page, "Remove filter Priority").focus();
  await page.keyboard.press("Enter");
  await expect(numbers(page)).toHaveCount(3);
  for (const each of ["Update view", "Reset", "View actions", "Filter", "Board"]) {
    await expect(button(page, each)).toBeInViewport({ ratio: 1 });
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await button(page, "Update view").focus();
  await page.keyboard.press("Enter");
  await expect(button(page, "Update view")).toHaveCount(0);
  await button(page, "View actions").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.getByRole("menuitem", { name: "Delete view" })).toBeFocused();
  await page.keyboard.press("Enter");
  await confirm(page, "Delete view");
  await expect(heading(page, "Active")).toBeVisible();

  // The panel has the same button. The dialog stands above it.
  await page.getByRole("button", { name: "Toggle Sidebar" }).first().click();
  await dialog(page).getByRole("button", { name: "Save view" }).click();
  await page.getByLabel("Name").fill("Active again");
  // As low as with the keyboard of the phone open. It stays there until the answer comes.
  await page.setViewportSize({ width: 390, height: 220 });
  const saving = await delayAnswer(page, "POST", "**/views");
  await page.getByLabel("Name").hover();
  await page.mouse.wheel(0, 3000);
  const cancel = page.getByRole("button", { name: "Cancel" });
  await expect(cancel).toBeInViewport({ ratio: 1 });
  await page.getByLabel("Name").press("Enter");
  await saving.arrived;
  await page.keyboard.press("Escape");
  await expect(cancel).toBeDisabled();
  await expect(page.getByLabel("Name")).toHaveValue("Active again");
  saving.release();
  await expect(heading(page, "Active again")).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
});
