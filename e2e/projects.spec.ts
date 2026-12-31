import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import type { ChangeProjectInput } from "../packages/shared/src/index.ts";
import { api } from "../packages/shared/src/index.ts";
import { say, withDesk } from "./desk.ts";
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

const dialog = (page: Page) => page.getByRole("dialog");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const progress = (page: Page) => page.getByRole("region", { name: "Progress" });
const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });
const homePage = (page: Page) => page.getByRole("region", { name: "Home page" });
const numbers = (page: Page) => page.locator("[data-issue]");

async function pick(page: Page, menu: string, item: string) {
  await button(page, menu).click();
  await page.getByRole("menuitemradio", { name: item, exact: true }).click();
}

for (const width of [1280, 390]) {
  test(`a project has one home, also when an answer gets lost, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    await mira.setViewportSize({ width, height: 820 });
    await mira.goto(`${workspace}/projects`);
    await button(mira, "New project").first().click();
    await dialog(mira).getByLabel("Name").fill("Never mind");
    await button(mira, "Cancel").click();
    await mira
      .getByRole("alertdialog")
      .getByRole("button", { name: /leave|discard/iu })
      .click();
    await expect(dialog(mira)).toHaveCount(0);
    await expect(mira.getByText("No projects yet")).toBeVisible();

    await button(mira, "New project").first().click();
    await expect(dialog(mira)).toContainText("Everyone can see the project and its new home page.");
    await dialog(mira).getByLabel("Name").fill("Mobile launch");
    await dialog(mira).getByLabel("Summary").fill("The app is in both stores.");
    await expect(button(mira, "Lead: Mira Klein")).toBeVisible();
    await loseAnswer(mira, "**/projects");
    await button(mira, "Create project").click();
    await expect(dialog(mira).getByRole("alert")).toBeVisible();
    await button(mira, "Create project").click();
    await expect(heading(mira, "Mobile launch")).toBeVisible();
    await expect(homePage(mira)).toContainText("This page is empty.");
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    // Ana finds one project and one page, and what she writes there stands in the project.
    await ana.goto(`${workspace}/projects`);
    await expect(ana.getByRole("row")).toHaveCount(2);
    await ana.getByRole("link", { name: "Company brain" }).click();
    const page = ana.getByRole("link", { name: "Mobile launch", exact: true });
    await expect(page).toHaveCount(1);
    await page.click();
    await expect(ana.getByRole("complementary", { name: "Relations" })).toContainText(
      "Mobile launch",
    );
    const text = ana.getByRole("textbox", { name: "Text", exact: true });
    await text.fill("Sixty teams wait for it.");
    await ana.getByLabel("Title", { exact: true }).fill("Why we do this");
    await expect(ana.getByTitle("Saved", { exact: true })).toBeVisible();
    await expect(homePage(mira)).toContainText("Sixty teams wait for it.");
    await expect(heading(mira, "Mobile launch")).toBeVisible();

    // The page goes on alone while the project is in Trash.
    await choose(mira, "More actions", "Move to Trash");
    await confirm(mira, "Move to Trash");
    await expect(mira.getByText("No projects yet")).toBeVisible();
    await ana.reload();
    await expect(ana.getByLabel("Title", { exact: true })).toHaveValue("Why we do this");
    await expect(ana.getByRole("complementary", { name: "Relations" })).toHaveCount(0);
    await mira.goto(`${workspace}/projects?view=trash`);
    await button(mira, "Restore Mobile launch").click();
    await expect(mira.getByText("Trash is empty")).toBeVisible();
    await mira.goto(`${workspace}/projects`);
    await mira.getByRole("link", { name: "Mobile launch" }).click();
    await expect(homePage(mira)).toContainText("Sixty teams wait for it.");
  });

  test(`every teammate sees how far a project is at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    const { id } = await addProject(mira, workspace);
    const target = { workspaceId: workspaceIn(workspace), projectId: id };
    const milestones: Array<string> = [];
    for (const [index, name] of ["Beta", "Stores", "Press"].entries()) {
      const milestoneId = randomUUID();
      milestones.push(milestoneId);
      const to = { name, dueOn: `2027-01-0${index + 1}` };
      const input = { property: "milestone", id: milestoneId, from: null, to } as const;
      await callApi(mira, api.projects.change, target, input);
    }
    const [beta = "", stores = ""] = milestones;
    const within = (milestoneId: string) => ({ assignment: { projectId: id, milestoneId } });
    await addIssue(mira, workspace, { ...within(beta), title: "Sign in" });
    await addIssue(mira, workspace, { ...within(beta), title: "Dark mode", status: "canceled" });
    await addIssue(mira, workspace, { ...within(stores), title: "Pictures" });

    await ana.setViewportSize({ width, height: 820 });
    // The project says how far it is without the list of all issues.
    const issues = await delayAnswer(ana, "POST", "**/issues/list");
    await ana.goto(`${workspace}/projects/${id}`);
    await expect(progress(ana)).toContainText("0 of 2 issues · 0 of 3 milestones");
    issues.release();
    await mira.goto(`${workspace}/issues/1?fromProject=${id}`);
    await pick(mira, "Status: To do", "Done");
    await expect(progress(ana)).toContainText("1 of 2 issues · 1 of 3 milestones");
    await expect(progress(ana).getByRole("progressbar", { name: "Beta" })).toHaveAttribute(
      "aria-valuetext",
      "1 of 1 issue",
    );
    await expect(button(ana, "Status: Backlog")).toBeVisible();
    await ana.goto(`${workspace}/projects`);
    await expect(row(ana, "Mobile launch")).toContainText("50 %");
    await expect(row(ana, "Mobile launch")).toContainText("1 of 3 milestones");
    expect(await ana.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test("a home page that someone may not open is not in their project", async ({
  team: { mira, ana, workspace },
}) => {
  const { id, home } = await addProject(mira, workspace);
  const secret = "What it may cost";
  const closed = {
    kind: "selected",
    readerIds: new Array<string>(),
    roleIds: new Array<string>(),
  } as const;
  const target = { workspaceId: workspaceIn(workspace), projectId: id };
  await ana.goto(`${workspace}/projects/${id}`);
  await expect(homePage(ana)).toBeVisible();
  const { id: pageId } = await callApi(
    mira,
    api.pages.create,
    { workspaceId: target.workspaceId },
    { title: secret, body: secret, parentId: null, access: closed },
  );
  const link = { property: "link", to: { kind: "page", pageId } } as const;
  await callApi(mira, api.projects.change, target, link);
  await callApi(
    mira,
    api.pages.setAccess,
    { workspaceId: target.workspaceId, pageId: home?.id ?? "" },
    { access: closed, base: { kind: "everyone" } },
  );
  await expect(homePage(ana)).toHaveCount(0);
  await expect(ana.getByRole("region", { name: "Links" })).toBeVisible();
  await expect(ana.getByText(secret)).toHaveCount(0);
  await expect(heading(ana, "Mobile launch")).toBeVisible();

  await mira.goto(`${workspace}/projects/${id}`);
  await expect(homePage(mira)).toBeVisible();
  await expect(mira.getByRole("link", { name: secret })).toBeVisible();
});

test("a project is planned with the keyboard", async ({ team: { mira, ana, workspace } }) => {
  const { id } = await addProject(mira, workspace, { name: "Mobile" });
  const { id: pageId } = await callApi(
    mira,
    api.pages.create,
    { workspaceId: workspaceIn(workspace) },
    { title: "Test plan", body: "", parentId: null, access: { kind: "everyone" } },
  );
  await mira.goto(`${workspace}/projects/${id}`);
  await button(mira, "Edit name").press("Enter");
  await expect(dialog(mira).getByLabel("Name")).toBeFocused();
  await dialog(mira).getByLabel("Name").fill("Mobile launch");
  await mira.keyboard.press("Enter");
  await expect(heading(mira, "Mobile launch")).toBeVisible();
  await expect(button(mira, "Edit name")).toBeFocused();
  await button(mira, "Add summary").press("Enter");
  await expect(mira.getByRole("textbox", { name: "Summary" })).toBeFocused();
  await mira.keyboard.type("The app is in both stores.");
  await mira.keyboard.press("Enter");
  await expect(button(mira, "Edit summary")).toBeFocused();
  const summary = mira.getByText("The app is in both stores.", { exact: true });
  await expect(summary).toBeVisible();
  await mira.keyboard.press("Enter");
  await dialog(mira).getByLabel("Summary").fill("");
  await mira.keyboard.press("Enter");
  await expect(button(mira, "Add summary")).toBeFocused();
  await expect(summary).toHaveCount(0);
  await pick(mira, "Status: Backlog", "In progress");
  await expect(button(mira, "Status: In progress")).toBeVisible();
  await pick(mira, "Lead: No lead", "Ana Rivera");
  await expect(button(mira, "Lead: Ana Rivera")).toBeVisible();

  await button(mira, "Add milestone").press("Enter");
  await expect(dialog(mira).getByLabel("Name")).toBeFocused();
  await mira.keyboard.press("Enter");
  await expect(dialog(mira).getByText("Enter a name.")).toBeVisible();
  await expect(dialog(mira).getByText("Choose a day.")).toBeVisible();
  await dialog(mira).getByLabel("Name").fill("Beta");
  await dialog(mira).getByLabel("Day").fill("2027-01-05");
  await mira.keyboard.press("Enter");
  const milestones = mira.getByRole("list", { name: "Milestones" });
  await expect(milestones).toContainText("Beta");
  await choose(mira, "Actions for Beta", "Edit");
  // Ana is faster, and Mira sees that before she saves over it.
  const target = { workspaceId: workspaceIn(workspace), projectId: id };
  const { milestoneDetails } = await callApi(ana, api.projects.read, target, null);
  const [beta] = milestoneDetails;
  await callApi(ana, api.projects.change, target, {
    property: "milestone",
    id: beta?.id ?? "",
    from: { name: "Beta", dueOn: "2027-01-05" },
    to: { name: "First users", dueOn: "2027-01-05" },
  });
  await dialog(mira).getByLabel("Name").fill("Open beta");
  await mira.keyboard.press("Enter");
  await expect(dialog(mira).getByRole("alert")).toContainText(
    /This changed elsewhere.*It is now “First users”, 5 Jan/u,
  );
  await expect(dialog(mira).getByLabel("Name")).toHaveValue("Open beta");
  await button(mira, "Save").click();
  await expect(dialog(mira)).toHaveCount(0);
  await expect(milestones).toContainText("Open beta");
  await choose(mira, "Actions for Open beta", "Delete");
  await confirm(mira, "Delete milestone");
  await expect(milestones).toHaveCount(0);

  const links = mira.getByRole("region", { name: "Links" });
  await button(mira, "Add link").press("Enter");
  await expect(mira.getByRole("combobox", { name: "Add link" })).toBeFocused();
  await mira.keyboard.type(new URL(`${workspace}/brain/${pageId}`, mira.url()).href);
  await expect(mira.getByRole("option")).toHaveText(["Test plan"]);
  await mira.keyboard.press("Enter");
  await expect(links.getByRole("link", { name: "Test plan" })).toHaveAttribute(
    "href",
    `${workspace}/brain/${pageId}`,
  );
  // The link is there a moment before its button takes a press, and `press` does not wait for that.
  await expect(button(mira, "Add link")).toBeEnabled();
  await button(mira, "Add link").press("Enter");
  await expect(mira.getByRole("combobox", { name: "Add link" })).toBeFocused();
  await mira.keyboard.type("example.com/retries");
  await mira.keyboard.press("Enter");
  await expect(dialog(mira).getByLabel("Title")).toHaveValue("example.com");
  await dialog(mira).getByLabel("Title").fill("Retries");
  await mira.keyboard.press("Enter");
  await expect(links.getByRole("link", { name: "Retries" })).toHaveAttribute(
    "href",
    "https://example.com/retries",
  );
  await button(mira, "Remove the link Retries").press("Enter");
  await mira.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).press("Enter");
  await expect(button(mira, "Remove the link Retries")).toBeFocused();
  await mira.keyboard.press("Enter");
  await expect(mira.getByRole("alertdialog")).toContainText("Remove the link Retries?");
  await mira.getByRole("alertdialog").getByRole("button", { name: "Remove link" }).press("Enter");
  await expect(links.getByRole("link")).toHaveText(["Test plan"]);
  await expect(button(mira, "Add link")).toBeFocused();

  // Ana leads it now, and the last lines of what happened come first.
  await ana.goto(`${workspace}/projects?view=mine`);
  await ana.getByRole("link", { name: "Mobile launch" }).click();
  const activity = ana.getByRole("region", { name: "Activity" });
  await expect(activity.getByRole("listitem")).toHaveCount(5);
  await expect(activity).toContainText("Mira Klein made Ana Rivera the lead");
  await mira.goto(`${workspace}/projects?view=mine`);
  await expect(mira.getByText("You lead no project")).toBeVisible();
});

test("a new issue keeps its words when its project goes to Trash", async ({
  team: { mira, ana, workspace },
}) => {
  const workspaceId = workspaceIn(workspace);
  const web = await addProject(mira, workspace, { name: "Web" });
  const chooseWeb = async () => {
    await pick(mira, "Project: No project", "Web");
    await expect(dialog(mira).getByRole("alert")).toHaveCount(0);
  };
  for (const { title, goOn } of [
    { title: "Sign in", goOn: () => Promise.resolve() },
    { title: "Dark mode", goOn: chooseWeb },
  ]) {
    const { id } = await addProject(mira, workspace, { name: "Mobile launch" });
    await mira.goto(`${workspace}/projects/${id}/issues`);
    await button(mira, "New issue").first().click();
    await dialog(mira).getByLabel("Title").fill(title);
    await expect(button(mira, "Project: Mobile launch")).toBeVisible();
    await callApi(ana, api.projects.trash, { workspaceId, projectId: id }, null);
    await expect(dialog(mira).getByRole("alert")).toContainText(
      "Someone moved the project to Trash.",
    );
    await expect(button(mira, "Project: No project")).toBeVisible();
    await expect(dialog(mira).getByLabel("Title")).toHaveValue(title);
    await goOn();
    await button(mira, "Create issue").click();
    await expect(heading(mira, "Mobile launch is in Trash")).toBeVisible();
  }
  const { issues } = await callApi(mira, api.issues.list, { workspaceId }, { since: null });
  const places = issues.map(({ title, assignment }) => [title, assignment?.projectId ?? null]);
  expect(Object.fromEntries(places)).toEqual({ "Sign in": null, "Dark mode": web.id });
});

test("nobody saves over a change of a project that they have not seen", async ({
  team: { mira, ana, workspace },
}) => {
  const { id } = await addProject(mira, workspace, { summary: "One" });
  const target = { workspaceId: workspaceIn(workspace), projectId: id };
  const change = (input: ChangeProjectInput) => callApi(ana, api.projects.change, target, input);
  const alert = dialog(mira).getByRole("alert");
  await mira.goto(`${workspace}/projects/${id}`);
  await button(mira, "Edit summary").click();
  await dialog(mira).getByLabel("Summary").fill("Mine");
  await change({ property: "summary", from: "One", to: "Two" });
  await button(mira, "Save").click();
  await expect(alert).toContainText("It is now “Two”.");
  // It is on the screen behind the dialog, but the dialog has said nothing of it.
  await change({ property: "summary", from: "Two", to: "Three" });
  await expect(mira.getByText("Three", { exact: true })).toBeAttached();
  await expect(alert).toContainText("It is now “Two”.");
  await button(mira, "Save").click();
  await expect(alert).toContainText("It is now “Three”.");
  await expect(dialog(mira).getByLabel("Summary")).toHaveValue("Mine");
  await button(mira, "Save").click();
  await expect(dialog(mira)).toHaveCount(0);
  await expect(mira.getByText("Mine", { exact: true })).toBeVisible();

  const milestoneId = randomUUID();
  const beta = { name: "Beta", dueOn: "2027-01-05" };
  const later = { name: "First users", dueOn: "2027-01-08" };
  const milestone = { property: "milestone", id: milestoneId } as const;
  await change({ ...milestone, from: null, to: beta });
  // Only the name is hers, so the day of Ana stays.
  await choose(mira, "Actions for Beta", "Edit");
  await dialog(mira).getByLabel("Name").fill("Open beta");
  await change({ ...milestone, from: beta, to: later });
  await button(mira, "Save").click();
  await expect(alert).toContainText("It is now “First users”, 8 Jan");
  await expect(dialog(mira).getByLabel("Day")).toHaveValue(later.dueOn);
  await button(mira, "Save").click();
  await expect(dialog(mira)).toHaveCount(0);
  const mine = { ...later, name: "Open beta" };

  await choose(mira, "Actions for Open beta", "Delete");
  await change({ ...milestone, from: mine, to: beta });
  await confirm(mira, "Delete milestone");
  const question = mira.getByRole("alertdialog");
  await expect(question).toContainText("Delete the milestone Beta?");
  await expect(question.getByRole("alert")).toBeVisible();
  await question.getByRole("button", { name: "Cancel" }).click();

  await choose(mira, "Actions for Beta", "Edit");
  await dialog(mira).getByLabel("Name").fill("Open beta");
  await change({ ...milestone, from: beta, to: null });
  await button(mira, "Save").click();
  await expect(alert).toContainText("Someone deleted this milestone.");
  await expect(dialog(mira).getByLabel("Name")).toHaveValue("Open beta");
  await expect(button(mira, "Save")).toHaveCount(0);
  await dialog(mira).getByLabel("Name").press("Enter");
  await expect(dialog(mira)).toBeVisible();
  const { milestoneDetails } = await callApi(ana, api.projects.read, target, null);
  expect(milestoneDetails).toEqual([]);
  await button(mira, "Cancel").click();
  await button(mira, "Leave without saving").click();

  // The address has a title already, and the dialog says which.
  await button(mira, "Add link").click();
  await mira.getByRole("combobox", { name: "Add link" }).fill("https://example.com/doc");
  await mira.getByRole("option").click();
  await dialog(mira).getByLabel("Title").fill("Manual");
  const link = { kind: "web", url: "https://example.com/doc", title: "User guide" } as const;
  await change({ property: "link", to: link });
  await button(mira, "Add link").click();
  await expect(alert).toHaveText("This address is already linked as “User guide”.");
  await expect(dialog(mira).getByLabel("Title")).toHaveValue("Manual");
  const { links } = await callApi(ana, api.projects.read, target, null);
  expect(links).toMatchObject([link]);
});

test("the dialogs of a project ask before words are lost", async ({
  solo: { page, workspace },
}) => {
  const { id } = await addProject(page, workspace, { summary: "One" });
  await page.goto(`${workspace}/projects`);
  await page.getByRole("link", { name: "Mobile launch" }).click();
  await expect(heading(page, "Mobile launch")).toBeVisible();
  const asked = page.getByRole("alertdialog");
  const leaving = [
    () => page.keyboard.press("Escape"),
    () => button(page, "Cancel").click(),
    () => page.mouse.click(5, 5),
    () => page.goBack(),
  ];
  const cases = [
    { open: () => button(page, "Edit summary").click(), label: "Summary" },
    { open: () => button(page, "Add milestone").click(), label: "Name" },
    {
      open: async () => {
        await button(page, "Add link").click();
        await page.getByRole("combobox", { name: "Add link" }).fill("example.com/retries");
        await page.getByRole("option").click();
      },
      label: "Title",
    },
  ];
  for (const { open, label } of cases) {
    const words = dialog(page).getByLabel(label);
    // Nothing is lost yet.
    await open();
    await expect(words).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await open();
    await words.fill("Words that nobody saved");
    for (const leave of leaving) {
      await leave();
      await expect(asked).toContainText("Leave without saving?");
      await button(page, "Keep editing").click();
      await expect(asked).toHaveCount(0);
      await expect(words).toHaveValue("Words that nobody saved");
    }
    expect(page.url()).toContain(id);
    await page.keyboard.press("Escape");
    await button(page, "Leave without saving").click();
    await expect(dialog(page)).toHaveCount(0);
  }
  await expect(page.getByText("One", { exact: true })).toBeVisible();
});

test("every dialog of a project can be used on a small phone", async ({
  solo: { page, workspace },
}) => {
  const { id } = await addProject(page, workspace);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${workspace}/projects/${id}`);
  /** Scrolls the dialog with a finger or a wheel, and presses what stands at its end. */
  const finish = async (name: string) => {
    const action = dialog(page).getByRole("button", { name, exact: true });
    await dialog(page).hover();
    await page.mouse.wheel(0, 3000);
    await expect(action).toBeInViewport({ ratio: 1 });
    await action.click();
    await expect(dialog(page)).toHaveCount(0);
  };
  const long = `https://example.org/report?query=${"Abcdefg123456789".repeat(110)}`;
  await button(page, "Add link").click();
  await page.getByRole("combobox", { name: "Add link" }).fill(long);
  await page.getByRole("option").click();
  await dialog(page).getByLabel("Title").fill("Report");
  await finish("Add link");
  await expect(page.getByRole("link", { name: "Report" })).toHaveAttribute("href", long);

  // As low as with the keyboard of the phone open.
  await page.setViewportSize({ width: 390, height: 220 });
  await button(page, "Add milestone").click();
  await dialog(page).getByLabel("Name").fill("Beta");
  await dialog(page).getByLabel("Day").fill("2027-01-05");
  await finish("Add milestone");
  await expect(page.getByRole("list", { name: "Milestones" })).toContainText("Beta");
});

test("a dialog of a project stays until it is saved, so it closes no other one", async ({
  solo: { page, workspace },
}) => {
  const { id } = await addProject(page, workspace, { summary: "One" });
  await page.goto(`${workspace}/projects/${id}`);
  const cases = [
    { open: "Edit summary", label: "Summary", save: "Save" },
    { open: "Add milestone", label: "Name", save: "Add milestone" },
  ];
  for (const { open, label, save } of cases) {
    await button(page, open).click();
    const words = dialog(page).getByLabel(label);
    await words.fill("Two");
    // Only the milestone has a day.
    for (const day of await dialog(page).getByLabel("Day").all()) {
      await day.fill("2027-01-05");
    }
    const saving = await delayAnswer(page, "PATCH", `**/projects/${id}`);
    await dialog(page).getByRole("button", { name: save, exact: true }).click();
    await saving.arrived;
    // The request can arrive before the screen shows that it saves.
    await expect(dialog(page).getByRole("button", { name: "Cancel" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await page.mouse.click(5, 5);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(words).toHaveValue("Two");
    saving.release();
    await expect(dialog(page)).toHaveCount(0);
  }
  await button(page, "Edit name").click();
  await expect(dialog(page).getByLabel("Name")).toHaveValue("Mobile launch");
});

test("an issue leads to the other issues once its project is in Trash", async ({
  team: { mira, ana, workspace },
}) => {
  const { id } = await addProject(mira, workspace);
  const assignment = { projectId: id, milestoneId: null };
  await addIssue(mira, workspace, { title: "Sign in", assignment });
  await mira.goto(`${workspace}/projects/${id}/issues?group=priority&layout=board`);
  await mira.getByRole("link", { name: /Sign in/u }).click();
  const trail = mira.getByRole("navigation", { name: "breadcrumb" });
  await expect(trail).toContainText("Mobile launch");
  const target = { workspaceId: workspaceIn(workspace), projectId: id };
  await callApi(ana, api.projects.trash, target, null);
  await expect(trail).toContainText("All");
  // A new issue made here does not go into the project in Trash either.
  await mira.keyboard.press("c");
  await expect(dialog(mira).getByRole("button", { name: "Project: No project" })).toBeVisible();
  await expect(dialog(mira).getByRole("alert")).toHaveCount(0);
  await mira.keyboard.press("Escape");
  await expect(dialog(mira)).toHaveCount(0);
  await trail.getByRole("link", { name: "All" }).click();
  await expect(heading(mira, "All")).toBeVisible();
  await expect(numbers(mira)).toHaveCount(1);
  await expect(button(mira, "Group: Priority")).toBeVisible();
  await expect(button(mira, "Board")).toHaveAttribute("aria-pressed", "true");
});

test("work inside a project stays in it", async ({ team: { mira, workspace } }) => {
  const { id } = await addProject(mira, workspace);
  const web = await addProject(mira, workspace, { name: "Web" });
  const assignment = { projectId: id, milestoneId: null };
  await addIssue(mira, workspace, { title: "Sign in", assignment, priority: "high" });
  await addIssue(mira, workspace, { title: "Not in it" });
  await addIssue(mira, workspace, { title: "Pictures", assignment, status: "backlog" });
  await mira.goto(`${workspace}/projects/${id}`);
  await mira.getByRole("tab", { name: "Issues" }).click();
  await expect(numbers(mira)).toHaveCount(2);
  await mira.keyboard.press("f");
  await expect(mira.getByRole("menuitem", { name: "Project" })).toHaveCount(0);
  await mira.getByRole("menuitem", { name: "Priority" }).click();
  await mira.getByRole("menuitemcheckbox", { name: "High" }).click();
  await mira.keyboard.press("Escape");
  await mira.keyboard.press("Escape");
  await expect(numbers(mira)).toHaveCount(1);
  // The address follows a moment after the list.
  await expect(mira).toHaveURL(/priority=high/u);
  await mira.reload();
  await expect(numbers(mira)).toHaveCount(1);
  await button(mira, "Clear filters").click();
  await expect(numbers(mira)).toHaveCount(2);

  // What someone adds there, or on an issue that they opened there, is in it too.
  await mira.getByRole("link", { name: /Sign in/u }).click();
  await expect(heading(mira, "FOR-1")).toBeVisible();
  await expect(mira.getByText("1 of 2", { exact: true })).toBeVisible();
  await mira.keyboard.press("j");
  await expect(heading(mira, "FOR-3")).toBeVisible();
  await mira.keyboard.press("c");
  await dialog(mira).getByRole("switch", { name: "Create another" }).click();
  for (const title of ["First", "Second"]) {
    await dialog(mira).getByLabel("Title").fill(title);
    await expect(button(mira, "Project: Mobile launch")).toBeVisible();
    await mira.keyboard.press("Enter");
    await expect(dialog(mira).getByLabel("Title")).toHaveValue("");
  }
  await mira.keyboard.press("Escape");
  await mira.getByRole("navigation", { name: "breadcrumb" }).getByText("Mobile launch").click();
  await expect(numbers(mira)).toHaveCount(4);

  // It leaves the list with the project that it leaves.
  await mira.getByRole("link", { name: /First/u }).focus();
  await mira.keyboard.press("Shift+P");
  await expect(dialog(mira).getByRole("combobox")).toBeFocused();
  await mira.keyboard.type("Web");
  await expect(dialog(mira).getByRole("option")).toHaveCount(1);
  await mira.keyboard.press("Enter");
  await expect(numbers(mira)).toHaveCount(3);
  await mira.goto(`${workspace}/projects/${web.id}/issues`);
  await expect(numbers(mira)).toHaveCount(1);
  await mira.getByRole("link", { name: /First/u }).click();
  await mira.getByRole("link", { name: "Open Web" }).click();
  await expect(heading(mira, "Web")).toBeVisible();
  await expect(progress(mira)).toContainText("0 of 1 issue");
});

test("a new issue waits for the list, so it keeps the project it was started in", async ({
  solo: { page, workspace },
}) => {
  const { id } = await addProject(page, workspace);
  const list = await delayAnswer(page, "POST", "**/issues/list");
  await page.goto(`${workspace}/projects/${id}/issues`);
  await list.arrived;
  await button(page, "New issue").click();
  await expect(dialog(page)).toHaveCount(0);
  list.release();
  await expect(button(page, "Project: Mobile launch")).toBeVisible();
  await dialog(page).getByLabel("Title").fill("Sign in");
  await page.keyboard.press("Enter");
  await expect(numbers(page)).toHaveCount(1);
});

test("an agent creates a project for everyone, and the thread and the search lead to it", async ({
  team: { mira, ana, workspace },
}) => {
  const { path } = await withDesk(mira, workspace);
  await mira.goto(path);
  await button(mira, "Who sees this thread: Shared").click();
  await mira.getByRole("menuitemradio", { name: /^Only me/u }).click();
  await say(
    mira,
    [{ name: "find_projects", input: { kind: "project", words: "billing" } }],
    [
      {
        name: "create_project",
        input: {
          kind: "project",
          name: "Billing v2",
          summary: "Customers pay by invoice",
          lead: "ana",
        },
      },
    ],
    [{ name: "create_project", input: { kind: "project", name: "Web", lead: "Nobody Known" } }],
  );
  await mira.getByRole("button", { name: /^Searched once and created 1 project/u }).press("Enter");
  const lines = mira.getByRole("list", { name: "Steps" });
  await expect(lines).toContainText("Searched projects for “billing” · no projects");
  await expect(lines).toContainText("There is no member called “Nobody Known”");
  await mira.getByRole("button", { name: "Created the project “Billing v2”." }).press("Enter");
  await lines.getByRole("link", { name: "Open Billing v2" }).click();
  await expect(heading(mira, "Billing v2")).toBeVisible();

  await ana.goto(`${workspace}/projects`);
  await expect(row(ana, "Billing v2")).toBeVisible();
  await ana.keyboard.press("ControlOrMeta+k");
  await ana
    .getByPlaceholder("Search pages, issues, projects, sales, routines and threads, or go to…")
    .fill("pay");
  await ana.getByRole("option", { name: "Billing v2 Customers pay by invoice" }).click();
  await expect(heading(ana, "Billing v2")).toBeVisible();
  await expect(ana.getByText("Desk created this project")).toBeVisible();
});
