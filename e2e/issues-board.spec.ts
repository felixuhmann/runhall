import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import type { ChangeIssueInput } from "../packages/shared/src/index.ts";
import {
  addAgent,
  addIssue,
  addPage,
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
const group = (page: Page, name: string) => main(page).getByRole("region", { name, exact: true });
const item = (page: Page, key: string) =>
  main(page)
    .getByRole("listitem")
    .filter({ has: page.getByText(key, { exact: true }) });
/** The numbers in a group, from top to bottom. */
const numbersIn = (page: Page, name: string) => group(page, name).getByText(/^FOR-\d+$/u);
const dialog = (page: Page) => page.getByRole("dialog");
const selection = (page: Page) => page.getByRole("group", { name: "Selection" });

const edgesOf = async (target: Locator) => {
  const { y = 0, height = 0 } = (await target.boundingBox()) ?? {};
  return { top: y, bottom: y + height };
};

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
/** Chooses from the dialog that a key or a menu opened. */
async function answer(page: Page, value: string) {
  await dialog(page).getByRole("combobox").fill(value);
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toHaveCount(0);
}

const idOf = async (page: Page) => (await callApi(page, api.accounts.me, {}, null)).user.id;
const addLabel = async (page: Page, workspace: string, name: string) =>
  (
    await callApi(
      page,
      api.labels.create,
      { workspaceId: workspaceIn(workspace) },
      { id: randomUUID(), name },
    )
  ).id;
const change = (page: Page, workspace: string, number: number, input: ChangeIssueInput) =>
  callApi(
    page,
    api.issues.change,
    { workspaceId: workspaceIn(workspace), number: String(number) },
    input,
  );

test("a filter survives the board and a reload", async ({ team: { mira, ana, workspace } }) => {
  const [me, other] = [await idOf(mira), await idOf(ana)];
  const bug = await addLabel(mira, workspace, "Bug");
  await addIssue(mira, workspace, { title: "One", priority: "high", assigneeId: me });
  await addIssue(mira, workspace, {
    title: "Two",
    priority: "urgent",
    assigneeId: me,
    status: "done",
    labelIds: [bug],
    assignment: null,
    companyId: null,
  });
  await addIssue(mira, workspace, { title: "Three", priority: "high", assigneeId: other });
  await addIssue(mira, workspace, { title: "Four", priority: "low", assigneeId: me });
  await addIssue(mira, workspace, { title: "Five", priority: "high" });
  await mira.goto(`${workspace}/issues?view=all`);
  await filterBy(mira, "Priority", "High", "Urgent");
  await filterBy(mira, "Assignee", "Me", "Ana Rivera");
  const expectShown = async () => {
    await expect(mira.getByText("Priority: High, Urgent")).toBeVisible();
    await expect(mira.getByText("Assignee: Me, Ana Rivera")).toBeVisible();
    await expect(numbersIn(mira, "Mira Klein")).toHaveText(["FOR-2", "FOR-1"]);
    await expect(numbersIn(mira, "Ana Rivera")).toHaveText(["FOR-3"]);
    await expect(main(mira).getByRole("region")).toHaveCount(2);
  };
  await pick(mira, /^Group: /u, "Assignee");
  await expectShown();
  await button(mira, "Board").click();
  await expectShown();
  await expect(button(mira, "Board")).toHaveAttribute("aria-pressed", "true");
  // The address follows a moment after the list.
  await expect(mira).toHaveURL(/layout=board/u);
  await mira.reload();
  await expectShown();
  await expect(button(mira, "Board")).toHaveAttribute("aria-pressed", "true");

  // An issue and the way back from it keep all of that.
  await item(mira, "FOR-1").getByRole("link").click();
  await expect(mira.getByText("3 of 3")).toBeVisible();
  await mira.getByRole("link", { name: "All", exact: true }).last().click();
  await expectShown();
  // Another view keeps how it is shown. Its filters are its own.
  await mira.getByRole("link", { name: "Active", exact: true }).click();
  await expect(numbersIn(mira, "Mira Klein")).toHaveText(["FOR-1", "FOR-4"]);
  await expect(numbersIn(mira, "No assignee")).toHaveText(["FOR-5"]);
  await expect(button(mira, "Clear filters")).toHaveCount(0);

  await filterBy(mira, "Label", "Bug");
  await expect(mira.getByText("No issues match these filters")).toBeVisible();
  await button(mira, "Remove filter Label").click();
  await expect(numbersIn(mira, "No assignee")).toHaveText(["FOR-5"]);
  await filterBy(mira, "Due", "Overdue");
  await main(mira).getByRole("button", { name: "Clear filters" }).last().click();
  await expect(numbersIn(mira, "No assignee")).toHaveText(["FOR-5"]);
});

test("issues move between projects, also when two have one name", async ({
  team: { mira, ana, workspace },
}) => {
  const first = await addProject(mira, workspace, { name: "Mobile" });
  const second = await addProject(mira, workspace, { name: "Mobile", status: "planned" });
  await addProject(mira, workspace, { name: "Web" });
  await addProject(mira, workspace, { name: "Old site", status: "completed" });
  const assignment = { projectId: first.id, milestoneId: null };
  await addIssue(mira, workspace, { title: "One", assignment });
  await addIssue(mira, workspace, { title: "Two", assignment });
  await addIssue(mira, workspace, { title: "Three" });
  await mira.goto(`${workspace}/issues?group=project&layout=board`);
  const mobile = group(mira, "Mobile");
  await expect(mobile).toHaveCount(2);
  await expect(main(mira).getByRole("region")).toHaveCount(4);
  await expect(numbersIn(mira, "No project")).toHaveText(["FOR-3"]);
  await expect(numbersIn(mira, "Web")).toHaveCount(0);

  // Two at once, while one of them is somewhere else by then.
  await item(mira, "FOR-1").getByRole("link").focus();
  await mira.keyboard.press("x");
  await item(mira, "FOR-2").getByRole("link").focus();
  await mira.keyboard.press("x");
  await mira.keyboard.press("Shift+P");
  await expect(dialog(mira)).toBeVisible();
  await change(ana, workspace, 2, {
    property: "project",
    from: assignment,
    to: { projectId: second.id, milestoneId: null },
  });
  await answer(mira, "Web");
  await expect(numbersIn(mira, "Web")).toHaveText(["FOR-1"]);
  await expect(mira.getByText(/Ana Rivera moved it to the project Mobile/u)).toBeVisible();
  await expect(selection(mira)).toContainText("1 selected");
  await mira.keyboard.press("Escape");

  await item(mira, "FOR-3").dragTo(group(mira, "Web"));
  await expect(numbersIn(mira, "Web")).toHaveText(["FOR-3", "FOR-1"]);
  await mira.goto(`${workspace}/issues`);
  await filterBy(mira, "Project", "Web");
  await expect(main(mira).getByText(/^FOR-\d+$/u)).toHaveText(["FOR-3", "FOR-1"]);
  await expect(mira.getByText("Project: Web")).toBeVisible();
});

test("an issue from new to done without a mouse", async ({ team: { mira, workspace } }) => {
  const press = (key: string) => mira.keyboard.press(key);
  await addIssue(mira, workspace, { title: "Another one", priority: "urgent" });
  await mira.goto(`${workspace}/issues?view=all`);
  await expect(item(mira, "FOR-1")).toBeVisible();
  await press("c");
  await expect(dialog(mira).getByLabel("Title")).toBeFocused();
  await mira.keyboard.type("Fix the cash box");
  await press("Enter");
  await expect(item(mira, "FOR-2")).toBeVisible();
  await expect(dialog(mira)).toHaveCount(0);

  const link = item(mira, "FOR-2").getByRole("link");
  await press("j");
  await expect(item(mira, "FOR-1").getByRole("link")).toBeFocused();
  await press("j");
  await expect(link).toBeFocused();
  await press("a");
  await answer(mira, "ana");
  await expect(link).toHaveAccessibleName(/Ana Rivera$/u);
  await press("s");
  await answer(mira, "in prog");
  // The keyboard goes with the issue into its new group, and into the other layout.
  await expect(numbersIn(mira, "In progress")).toHaveText(["FOR-2"]);
  await expect(link).toBeFocused();
  await press("v");
  await expect(group(mira, "Canceled")).toBeVisible();
  await expect(link).toBeFocused();
  await press("s");
  await answer(mira, "done");
  await expect(numbersIn(mira, "Done")).toHaveText(["FOR-2"]);
  await expect(link).toBeFocused();
  await press("i");
  await expect(link).toHaveAccessibleName(/Mira Klein/u);
  await press("k");
  await expect(item(mira, "FOR-1").getByRole("link")).toBeFocused();
  await press("x");
  await expect(selection(mira)).toContainText("1 selected");
  await selection(mira).getByRole("button", { name: "Move to Trash" }).press("Enter");
  await expect(mira.getByRole("alertdialog")).toBeVisible();
  await press("v");
  await press("Escape");
  await expect(mira.getByRole("alertdialog")).toHaveCount(0);
  await expect(group(mira, "Canceled")).toBeVisible();
  await press("Escape");
  await expect(selection(mira)).toHaveCount(0);
  await press("f");
  await expect(mira.getByRole("menu")).toBeFocused();
  await press("Escape");
  await expect(mira.getByRole("menu")).toHaveCount(0);

  // The same keys on an issue, whose neighbours are those of the list.
  await link.focus();
  await press("Enter");
  await expect(heading(mira, "FOR-2")).toBeVisible();
  await press("p");
  await answer(mira, "high");
  await expect(button(mira, "Priority: High")).toBeVisible();
  await press("k");
  await expect(heading(mira, "FOR-1")).toBeVisible();
  await press("j");
  await expect(heading(mira, "FOR-2")).toBeVisible();
});

test("a letter is a letter wherever someone writes", async ({ solo: { page, workspace } }) => {
  await addIssue(page, workspace, { body: "The total is wrong." });
  await addIssue(page, workspace, { title: "Another one" });
  const expectNoDialog = () => expect(dialog(page)).toHaveCount(0);

  await page.goto(`${workspace}/issues/1`);
  const title = page.getByLabel("Title", { exact: true });
  await expect(title).toHaveValue("Fix the invoice");
  await title.press("End");
  await page.keyboard.type(" csc");
  await expect(title).toHaveValue("Fix the invoice csc");
  const text = page.getByRole("textbox", { name: "Text", exact: true });
  await text.focus();
  await page.keyboard.type("csc ");
  await expect(text).toHaveText("csc The total is wrong.");
  await expectNoDialog();
  await expect(page.getByTitle("Saved", { exact: true })).toBeVisible();
  const comment = page.getByRole("textbox", { name: "Comment", exact: true });
  await comment.focus();
  await page.keyboard.type("cxjk CX");
  await expect(comment).toHaveValue("cxjk CX");
  await expectNoDialog();
  await expect(heading(page, "FOR-1")).toBeVisible();
  await comment.fill("");

  await page.goto(`${workspace}/issues`);
  await item(page, "FOR-1").getByRole("link").focus();
  await page.keyboard.press("s");
  const choice = dialog(page).getByRole("combobox");
  await expect(choice).toBeFocused();
  await page.keyboard.type("csc");
  await expect(choice).toHaveValue("csc");
  await expect(dialog(page)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expectNoDialog();

  await page.goto(await addAgent(page, workspace, "Scout", null));
  const words = page.getByRole("textbox", { name: "Message" });
  await expect(words).toBeFocused();
  await page.keyboard.type("csc");
  await expectNoDialog();
  await page.goto(`${workspace}/brain`);
  await addPage(page, "Rules", "Be kind.");
  await text.focus();
  await page.keyboard.type("csc ");
  await expect(text).toContainText("csc ");
  await expectNoDialog();
});

test("a card dropped on In review changes its status, and stays where it was put", async ({
  team: { mira, ana, workspace },
}) => {
  for (const title of ["One", "Two", "Three"]) {
    await addIssue(mira, workspace, { title });
  }
  await addIssue(mira, workspace, { title: "Four", status: "in_review" });
  await addIssue(mira, workspace, { title: "Five", status: "in_review" });
  await mira.goto(`${workspace}/issues?layout=board`);
  await item(mira, "FOR-1").dragTo(group(mira, "In review"));
  await expect(numbersIn(mira, "In review")).toHaveText(["FOR-5", "FOR-4", "FOR-1"]);
  await expect(numbersIn(mira, "To do")).toHaveText(["FOR-3", "FOR-2"]);
  // Without the order by hand there is no place to choose.
  await item(mira, "FOR-3").dragTo(item(mira, "FOR-2"), { targetPosition: { x: 100, y: 90 } });
  await expect(numbersIn(mira, "To do")).toHaveText(["FOR-3", "FOR-2"]);

  await ana.goto(`${workspace}/issues?layout=board&order=manual`);
  await expect(numbersIn(ana, "In review")).toHaveText(["FOR-5", "FOR-4", "FOR-1"]);
  await pick(mira, /^Order: /u, "By hand");
  await item(mira, "FOR-3").dragTo(item(mira, "FOR-4"), { targetPosition: { x: 100, y: 5 } });
  for (const page of [mira, ana]) {
    await expect(numbersIn(page, "In review")).toHaveText(["FOR-5", "FOR-3", "FOR-4", "FOR-1"]);
  }
  await item(mira, "FOR-5").dragTo(item(mira, "FOR-4"), { targetPosition: { x: 100, y: 90 } });
  for (const page of [mira, ana]) {
    await expect(numbersIn(page, "In review")).toHaveText(["FOR-3", "FOR-4", "FOR-5", "FOR-1"]);
  }
  await choose(ana, "Actions for FOR-1", "Move up");
  for (const page of [ana, mira]) {
    await expect(numbersIn(page, "In review")).toHaveText(["FOR-3", "FOR-4", "FOR-1", "FOR-5"]);
  }
  await choose(ana, "Actions for FOR-5", "Move to top");
  await expect(numbersIn(mira, "In review")).toHaveText(["FOR-5", "FOR-3", "FOR-4", "FOR-1"]);
});

test("a card dropped on someone is news for them", async ({ team: { mira, ana, workspace } }) => {
  await addIssue(mira, workspace, { title: "One" });
  await addIssue(mira, workspace, { title: "Two" });
  // The board has a column for whoever has an issue, and this one is no news for her.
  await addIssue(ana, workspace, { title: "Three", assigneeId: await idOf(ana) });
  await ana.goto(`${workspace}/inbox`);
  await expect(ana.getByText("You are all caught up")).toBeVisible();
  const news = ana.getByRole("list", { name: "News", exact: true }).getByRole("link");
  await mira.goto(`${workspace}/issues?layout=board&group=assignee`);
  await item(mira, "FOR-1").dragTo(group(mira, "Ana Rivera"));
  await expect(numbersIn(mira, "Ana Rivera")).toHaveText(["FOR-3", "FOR-1"]);
  await expect(news).toContainText(["Mira Klein assigned it to you"]);
  // With an order by hand the place and the person are sent together.
  await pick(mira, /^Order: /u, "By hand");
  await item(mira, "FOR-2").dragTo(item(mira, "FOR-1"), { targetPosition: { x: 100, y: 5 } });
  await expect(numbersIn(mira, "Ana Rivera")).toHaveText(["FOR-3", "FOR-2", "FOR-1"]);
  await expect(news).toHaveCount(2);
  await expect(news.first()).toContainText("Two");
});

test("a drop that someone else was faster than goes back and says so", async ({
  team: { mira, ana, workspace },
}) => {
  await addIssue(mira, workspace, {});
  await ana.goto(`${workspace}/issues?layout=board&view=all`);
  await expect(item(ana, "FOR-1")).toBeVisible();
  const list = await delayAnswer(ana, "POST", "**/issues/list");
  await change(mira, workspace, 1, { property: "status", from: "todo", to: "done" });
  const drop = await delayAnswer(ana, "PATCH", "**/issues/1");
  await item(ana, "FOR-1").dragTo(group(ana, "In progress"));
  await drop.arrived;
  // It stands where it was until the server has answered.
  await expect(numbersIn(ana, "To do")).toHaveText(["FOR-1"]);
  await expect(item(ana, "FOR-1")).toHaveAttribute("aria-busy", "true");
  list.release();
  drop.release();
  await expect(
    ana.getByText("FOR-1: Mira Klein moved it to Done. Your change was not saved."),
  ).toBeVisible();
  await expect(numbersIn(ana, "Done")).toHaveText(["FOR-1"]);
  await expect(item(ana, "FOR-1")).toHaveAttribute("aria-busy", "false");
});

test("a change whose answer is lost is saved, and one that is refused is sent once", async ({
  team: { mira, ana, workspace },
}) => {
  for (const title of ["One", "Two", "Three"]) {
    await addIssue(mira, workspace, { title });
  }
  await ana.goto(`${workspace}/issues`);
  const sent: Array<string> = [];
  ana.on("request", (request) => {
    if (request.method() === "PATCH") {
      sent.push(new URL(request.url()).pathname.split("/").at(-1) ?? "");
    }
  });
  for (const key of ["FOR-1", "FOR-2"]) {
    await item(ana, key).hover();
    await ana.getByRole("checkbox", { name: `Select ${key}` }).click();
  }
  await loseAnswer(ana, "**/issues/2");
  await selection(ana).getByRole("button", { name: "Status" }).click();
  await answer(ana, "in prog");
  await expect(numbersIn(ana, "In progress")).toHaveText(["FOR-2", "FOR-1"]);
  await expect(selection(ana)).toHaveCount(0);
  await expect(ana.getByRole("listitem").filter({ hasText: "saved" })).toHaveCount(0);
  expect(sent.toSorted()).toEqual(["1", "2", "2"]);

  // Its answer comes late, so the list still shows what Mira changed meanwhile.
  const list = await delayAnswer(ana, "POST", "**/issues/list");
  await list.arrived;
  await change(mira, workspace, 3, { property: "status", from: "todo", to: "in_review" });
  await choose(ana, "Actions for FOR-3", "Status…");
  await answer(ana, "in prog");
  await expect.poll(() => sent.filter((number) => number === "3")).toHaveLength(1);
  list.release();
  await expect(
    ana.getByText("FOR-3: Mira Klein moved it to In review. Your change was not saved."),
  ).toBeVisible();
  expect(sent.filter((number) => number === "3")).toHaveLength(1);

  // When no answer ever comes, it says so.
  await ana.route("**/issues/3", (route) =>
    route.request().method() === "PATCH" ? route.abort() : route.fallback(),
  );
  await ana.goto(`${workspace}/issues/3`);
  await ana.getByRole("button", { name: /^Priority: /u }).click();
  await ana.getByRole("menuitemradio", { name: "High", exact: true }).click();
  await expect(ana.getByRole("alert")).toBeVisible();
  expect(sent.filter((number) => number === "3")).toHaveLength(3);
});

test("a dropped card leaves the selection, as after its menu", async ({
  solo: { page, workspace },
}) => {
  for (const title of ["One", "Two", "Three"]) {
    await addIssue(page, workspace, { title });
  }
  await page.goto(`${workspace}/issues?layout=board`);
  for (const key of ["FOR-1", "FOR-2"]) {
    await item(page, key).hover();
    await page.getByRole("checkbox", { name: `Select ${key}` }).click();
  }
  await expect(selection(page)).toContainText("2 selected");
  await item(page, "FOR-1").dragTo(group(page, "In review"));
  await expect(numbersIn(page, "In review")).toHaveText(["FOR-1"]);
  await expect(selection(page)).toContainText("1 selected");
  await expect(page.getByRole("checkbox", { name: "Select FOR-2" })).toBeChecked();
});

test("three at once, and one of them changed elsewhere", async ({
  team: { mira, ana, workspace },
}) => {
  for (const title of ["One", "Two", "Three", "Four"]) {
    await addIssue(mira, workspace, { title });
  }
  const bug = await addLabel(mira, workspace, "Bug");
  await ana.goto(`${workspace}/issues?view=all`);
  for (const key of ["FOR-1", "FOR-2", "FOR-3"]) {
    await item(ana, key).hover();
    await ana.getByRole("checkbox", { name: `Select ${key}` }).click();
  }
  await expect(selection(ana)).toContainText("3 selected");
  await selection(ana).getByRole("button", { name: "Priority" }).click();
  await change(mira, workspace, 2, { property: "priority", from: "none", to: "low" });
  // Seen behind the dialog, which still stands for what it was opened with.
  await expect(ana.locator("main").getByText("Low", { exact: true })).toHaveCount(1);
  await answer(ana, "high");
  await expect(ana.getByText("2 of 3 saved")).toBeVisible();
  await expect(
    ana.getByText("FOR-2: Mira Klein set priority to Low. Your change was not saved."),
  ).toBeVisible();
  await expect(item(ana, "FOR-1")).toContainText("High");
  await expect(item(ana, "FOR-2")).toContainText("Low");
  await expect(item(ana, "FOR-3")).toContainText("High");
  await expect(selection(ana)).toContainText("1 selected");
  await expect(ana.getByRole("checkbox", { name: "Select FOR-2" })).toBeChecked();

  // Labels go on one after another while all of them stay chosen.
  await ana.getByRole("checkbox", { name: "Select FOR-1" }).click();
  await selection(ana).getByRole("button", { name: "Labels" }).click();
  const option = dialog(ana).getByRole("option", { name: "Bug" });
  await option.click();
  await expect(option).toHaveAttribute("aria-checked", "true");
  await ana.keyboard.press("Escape");
  await expect(item(ana, "FOR-1")).toContainText("Bug");
  await expect(item(ana, "FOR-2")).toContainText("Bug");
  await expect(selection(ana)).toContainText("2 selected");
  await change(mira, workspace, 1, { property: "label", from: bug, to: null });
  await expect(item(ana, "FOR-1")).not.toContainText("Bug");

  await selection(ana).getByRole("button", { name: "Move to Trash" }).click();
  await expect(ana.getByRole("alertdialog")).toContainText("Move 2 issues to Trash?");
  await confirm(ana, "Move to Trash");
  await expect(ana.getByText("2 issues are in Trash.")).toBeVisible();
  await expect(numbersIn(ana, "To do")).toHaveText(["FOR-3", "FOR-4"]);
  await expect(selection(ana)).toHaveCount(0);
});

test("a label is made, put on, renamed and deleted for everyone", async ({
  team: { mira, ana, workspace },
}) => {
  await addIssue(mira, workspace, {});
  await addIssue(mira, workspace, { title: "Ask the bank" });
  await ana.goto(`${workspace}/issues?group=label`);
  // The issue brings all it needs, with nothing else to load it from.
  await mira.route("**/issues/list", (route) => route.abort());
  await mira.goto(`${workspace}/issues/1`);
  await button(mira, "Labels: No label").click();
  const search = mira.getByPlaceholder("Find or create a label…");
  await search.fill("Bug");
  await mira.getByRole("option", { name: "Create label “Bug”" }).click();
  await expect(button(mira, "Labels: Bug")).toBeVisible();
  await expect(mira.getByText("Mira Klein added the label Bug")).toBeVisible();
  await expect(numbersIn(ana, "Bug")).toHaveText(["FOR-1"]);
  await expect(numbersIn(ana, "No label")).toHaveText(["FOR-2"]);
  await search.fill("bUG");
  await expect(mira.getByRole("option", { name: /^Create label/u })).toHaveCount(0);
  await mira.keyboard.press("Escape");
  await mira.unroute("**/issues/list");

  await choose(ana, "Actions for FOR-2", "Labels…");
  await dialog(ana).getByRole("option", { name: "Edit labels" }).click();
  const labels = ana.getByRole("dialog", { name: "Labels", exact: true });
  await labels.getByLabel("New label").fill("Idea");
  await labels.getByRole("button", { name: "Add" }).click();
  await expect(labels.getByLabel("Name of Idea")).toBeVisible();
  await labels.getByLabel("Name of Idea").fill("bug");
  await ana.keyboard.press("Enter");
  await expect(labels.getByRole("alert")).toBeVisible();
  await labels.getByLabel("Name of Bug").fill("Defect");
  await ana.keyboard.press("Enter");
  await expect(labels.getByLabel("Name of Defect")).toBeVisible();
  await expect(button(mira, "Labels: Defect")).toBeVisible();
  await expect(mira.getByText("Mira Klein added the label Bug")).toBeVisible();
  await labels.getByRole("button", { name: "Delete Defect" }).click();
  await expect(ana.getByRole("alertdialog")).toContainText("1 issue loses it.");
  await confirm(ana, "Delete label");
  await expect(labels.getByLabel("Name of Defect")).toHaveCount(0);
  await expect(button(mira, "Labels: No label")).toBeVisible();
  await expect(mira.getByText("Ana Rivera removed the label Defect")).toBeVisible();
});

test("a card dropped between two others lands there, also at the edges and in a list", async ({
  solo: { page, workspace },
}) => {
  for (const title of ["One", "Two", "Three", "Four"]) {
    await addIssue(page, workspace, { title });
  }
  await page.goto(`${workspace}/issues?layout=board&order=manual`);
  const numbers = numbersIn(page, "To do");
  const drop = async (key: string, y: number) => {
    const { top } = await edgesOf(group(page, "To do"));
    const targetPosition = { x: 100, y: y - top };
    await item(page, key).dragTo(group(page, "To do"), { targetPosition });
  };
  await expect(numbers).toHaveText(["FOR-4", "FOR-3", "FOR-2", "FOR-1"]);
  const [above, below] = [await edgesOf(item(page, "FOR-4")), await edgesOf(item(page, "FOR-3"))];
  expect(below.top - above.bottom).toBeGreaterThan(4);
  await drop("FOR-1", (above.bottom + below.top) / 2);
  await expect(numbers).toHaveText(["FOR-4", "FOR-1", "FOR-3", "FOR-2"]);
  await drop("FOR-2", (await edgesOf(item(page, "FOR-4"))).top - 2);
  await expect(numbers).toHaveText(["FOR-2", "FOR-4", "FOR-1", "FOR-3"]);
  await drop("FOR-4", (await edgesOf(item(page, "FOR-3"))).bottom + 40);
  await expect(numbers).toHaveText(["FOR-2", "FOR-1", "FOR-3", "FOR-4"]);

  await button(page, "List").click();
  await drop("FOR-4", (await edgesOf(item(page, "FOR-1"))).top + 1);
  await expect(numbers).toHaveText(["FOR-2", "FOR-4", "FOR-1", "FOR-3"]);
  await drop("FOR-1", (await edgesOf(item(page, "FOR-2"))).top - 10);
  await expect(numbers).toHaveText(["FOR-1", "FOR-2", "FOR-4", "FOR-3"]);
});

test("a card dropped on the header of a scrolled column goes to its top", async ({
  solo: { page, workspace },
}) => {
  await page.setViewportSize({ width: 1280, height: 480 });
  for (let made = 0; made < 9; made += 1) {
    await addIssue(page, workspace, {});
  }
  await addIssue(page, workspace, { status: "in_progress" });
  await page.goto(`${workspace}/issues?layout=board&order=manual`);
  await expect(numbersIn(page, "To do")).toHaveCount(9);
  const onHeader = { targetPosition: { x: 100, y: 20 } };
  const scroll = async () => {
    await item(page, "FOR-1").scrollIntoViewIfNeeded();
    await expect(item(page, "FOR-9")).not.toBeInViewport();
  };
  await scroll();
  await item(page, "FOR-10").dragTo(group(page, "To do"), onHeader);
  await expect(numbersIn(page, "To do")).toHaveText([
    /^FOR-10$/u,
    /^FOR-9$/u,
    ...Array.from({ length: 8 }, () => /./u),
  ]);
  await scroll();
  await item(page, "FOR-1").dragTo(group(page, "To do"), onHeader);
  await expect(numbersIn(page, "To do").first()).toHaveText("FOR-1");
});

test("only what was refused stays selected, and nothing that left the list comes back", async ({
  team: { mira, ana, workspace },
}) => {
  await addIssue(mira, workspace, { priority: "high", assigneeId: await idOf(ana) });
  await addIssue(mira, workspace, {});
  await addIssue(mira, workspace, { priority: "low" });
  const choice = (key: string) => ana.getByRole("checkbox", { name: `Select ${key}` });
  const select = async (...keys: Array<string>) => {
    for (const key of keys) {
      await item(ana, key).hover();
      await choice(key).click();
    }
    await expect(selection(ana)).toContainText(`${keys.length} selected`);
  };
  await ana.goto(`${workspace}/issues`);
  await select("FOR-2");
  await filterBy(ana, "Priority", "Low");
  await expect(numbersIn(ana, "To do")).toHaveText(["FOR-3"]);
  await button(ana, "Clear filters").click();
  await expect(item(ana, "FOR-2")).toBeVisible();
  await expect(choice("FOR-2")).not.toBeChecked();
  await expect(selection(ana)).toHaveCount(0);

  // FOR-1 is High already, so nothing is sent for it.
  await select("FOR-1", "FOR-2", "FOR-3");
  await ana.keyboard.press("p");
  await change(mira, workspace, 2, { property: "priority", from: "none", to: "urgent" });
  await expect(ana.locator("main").getByText("Urgent", { exact: true })).toHaveCount(1);
  await answer(ana, "high");
  await expect(ana.getByText("1 of 2 saved")).toBeVisible();
  await expect(selection(ana)).toContainText("1 selected");
  await expect(choice("FOR-2")).toBeChecked();
  await ana.keyboard.press("Escape");

  await select("FOR-1", "FOR-3");
  await ana.keyboard.press("i");
  await expect(item(ana, "FOR-3")).toContainText("Ana Rivera");
  await expect(selection(ana)).toHaveCount(0);
});

test("a label that is removed or deleted is let go of", async ({
  team: { mira, ana, workspace },
}) => {
  const bug = await addLabel(mira, workspace, "Bug");
  await addIssue(mira, workspace, { labelIds: [bug] });
  await ana.goto(`${workspace}/issues?label=${bug}`);
  await item(ana, "FOR-1").getByRole("link").focus();
  await ana.keyboard.press("l");
  const option = dialog(ana).getByRole("option", { name: "Bug" });
  await expect(option).toHaveAttribute("aria-checked", "true");
  await option.click();
  // It left the list, and can still get the label back.
  await expect(ana.getByText("No issues match these filters")).toBeAttached();
  await expect(option).toHaveAttribute("aria-checked", "false");
  await option.click();
  await expect(option).toHaveAttribute("aria-checked", "true");
  await ana.keyboard.press("Escape");
  await expect(item(ana, "FOR-1")).toContainText("Bug");

  await ana.goto(`${workspace}/issues`);
  await button(ana, "New issue").click();
  await dialog(ana).getByLabel("Title").fill("Pay the bill");
  await dialog(ana).getByRole("button", { name: "Labels: No label" }).click();
  await ana.getByRole("option", { name: "Bug" }).click();
  await ana.keyboard.press("Escape");
  const chosen = dialog(ana).getByRole("button", { name: /^Labels: /u });
  await expect(chosen).toHaveAccessibleName("Labels: Bug");
  await callApi(
    mira,
    api.labels.delete,
    { workspaceId: workspaceIn(workspace), labelId: bug },
    null,
  );
  await expect(chosen).toHaveAccessibleName("Labels: No label");
  await dialog(ana).getByRole("button", { name: "Create issue" }).click();
  await expect(dialog(ana)).toHaveCount(0);
  await expect(item(ana, "FOR-2")).toBeVisible();
});

test("a long column draws more for the mouse and for the keyboard", async ({
  solo: { page, workspace },
}) => {
  for (let made = 0; made < 120; made += 20) {
    await Promise.all(Array.from({ length: 20 }, () => addIssue(page, workspace, {})));
  }
  await page.goto(`${workspace}/issues?layout=board&order=newest`);
  const cards = numbersIn(page, "To do");
  await expect(cards).toHaveCount(50);
  await expect(group(page, "To do")).toContainText("120");
  await item(page, "FOR-71").getByRole("link").focus();
  await page.keyboard.press("j");
  await expect(item(page, "FOR-70").getByRole("link")).toBeFocused();
  await cards.last().scrollIntoViewIfNeeded();
  await expect(cards).toHaveCount(120);
  await expect(button(page, "Show more")).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("filters, the board and the menu of a card work", async ({ solo: { page, workspace } }) => {
    await addIssue(page, workspace, { title: "One", priority: "high" });
    await addIssue(page, workspace, { title: "Two" });
    await page.goto(`${workspace}/issues`);
    await filterBy(page, "Priority", "High");
    await expect(numbersIn(page, "To do")).toHaveText(["FOR-1"]);
    await button(page, "Board").click();
    await item(page, "FOR-1").hover();
    await choose(page, "Actions for FOR-1", "Status…");
    await answer(page, "In review");
    await expect(numbersIn(page, "In review")).toHaveText(["FOR-1"]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });

  test("a card shows a whole label and how many more there are", async ({
    solo: { page, workspace },
  }) => {
    const names = [
      "Amber",
      "Blocked by a decision of the whole team",
      "Customer asked for it in a call",
    ];
    const labelIds = await Promise.all(names.map((name) => addLabel(page, workspace, name)));
    await addIssue(page, workspace, { labelIds, dueOn: "2030-10-20" });
    await page.goto(`${workspace}/issues?layout=board`);
    const label = item(page, "FOR-1").getByText("Amber", { exact: true });
    await expect(label).toBeVisible();
    expect(await label.evaluate((text) => text.scrollWidth - text.clientWidth)).toBe(0);
    await expect(item(page, "FOR-1").getByText("+1")).toBeVisible();
  });
});
