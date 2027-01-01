import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page, Route } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import {
  actOn,
  addIssue as seed,
  callApi,
  choose,
  confirm,
  delayAnswer,
  heading,
  holdRequest,
  test,
  workspaceIn,
} from "./person.ts";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const textOf = (page: Page) => page.getByRole("textbox", { name: "Text", exact: true });
const titleOf = (page: Page) => page.getByLabel("Title", { exact: true });
const group = (page: Page, status: string) =>
  page.getByRole("main").getByRole("region", { name: status, exact: true });
const row = (page: Page, title: string) =>
  page.getByRole("main").getByRole("link", { name: title });
const activity = (page: Page) => page.getByRole("region", { name: "Activity" });
const properties = (page: Page) => page.getByRole("region", { name: "Properties" });
const view = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("link", { name, exact: true }) });
const saved = (page: Page) => page.getByTitle("Saved", { exact: true });

const idOf = async (page: Page) => (await callApi(page, api.accounts.me, {}, null)).user.id;

/** Opens the menu of a property, whatever its value is. */
const open = (page: Page, property: string) =>
  page.getByRole("button", { name: new RegExp(`^${property}: `, "u") }).click();
const pick = (page: Page, item: string) =>
  page.getByRole("menuitemradio", { name: item, exact: true }).click();

async function set(page: Page, property: string, item: string) {
  await open(page, property);
  await pick(page, item);
  await expect(button(page, `${property}: ${item}`)).toBeVisible();
}

test("a person adds an issue and changes what is known about it", async ({
  team: { mira, ana, workspace },
}) => {
  await mira.goto(workspace + "/inbox");
  await mira.getByRole("link", { name: "Issues", exact: true }).click();
  await expect(heading(mira, "Active")).toBeVisible();
  await expect(mira.getByText("No issues here")).toBeVisible();
  await button(mira, "New issue").click();
  const dialog = mira.getByRole("dialog", { name: "New issue" });
  await dialog.getByRole("button", { name: "Create issue" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await dialog.getByLabel("Title").fill("Fix the invoice");
  await dialog.getByLabel("Description").fill("The total is **wrong**.");
  await set(mira, "Priority", "Urgent");
  await open(mira, "Due");
  await mira.getByLabel("Due day", { exact: true }).fill("2031-03-05");
  await button(mira, "Set day").click();
  await dialog.getByRole("button", { name: "Create issue" }).click();
  await expect(mira.getByText("FOR-1 created")).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(group(mira, "To do").getByRole("link")).toHaveAccessibleName(
    "Urgent FOR-1 To do Fix the invoice Due 5 Mar 2031 No assignee",
  );

  await ana.goto(workspace + "/issues");
  await row(ana, "Fix the invoice").click();
  await expect(heading(ana, "FOR-1")).toBeVisible();
  await expect(textOf(ana).locator("strong")).toHaveText("wrong");

  await row(mira, "Fix the invoice").click();
  await set(mira, "Status", "In review");
  await set(mira, "Priority", "Low");
  await set(mira, "Assignee", "Ana Rivera");
  await open(mira, "Due");
  await button(mira, "Clear").click();
  await expect(button(mira, "Due: No due day")).toBeVisible();
  await expect(activity(mira).getByRole("listitem")).toContainText([
    "Mira Klein created this issue",
    "Mira Klein moved it from To do to In review",
    "Mira Klein changed priority from Urgent to Low",
    "Mira Klein assigned it to Ana Rivera",
    "Mira Klein removed the due day",
  ]);

  // The other window follows without a reload, also the numbers in the sidebar.
  await expect(button(ana, "Status: In review")).toBeVisible();
  await expect(activity(ana).getByRole("listitem")).toHaveCount(5);
  await ana.getByRole("link", { name: "My issues", exact: true }).click();
  await expect(group(ana, "In review").getByRole("link")).toHaveCount(1);
  await expect(view(ana, "My issues")).toContainText("1");
  await expect(view(ana, "Backlog")).toContainText("0");
});

test("two people who change the same property at once both learn what happened", async ({
  team: { mira, ana, workspace },
}) => {
  const issue = await seed(mira, workspace, {});
  await mira.goto(issue);
  await ana.goto(issue);
  await open(ana, "Priority");
  await set(mira, "Priority", "High");
  await set(mira, "Status", "In progress");
  // What Ana chooses from is still open when the news arrives.
  await expect(activity(ana).getByRole("listitem")).toHaveCount(3);
  await pick(ana, "Low");
  await expect(properties(ana).getByRole("alert")).toHaveText(
    "Mira Klein set priority to High. Your change was not saved.",
  );
  await expect(button(ana, "Priority: High")).toBeVisible();

  await set(ana, "Priority", "Low");
  await expect(properties(ana).getByRole("alert")).toHaveCount(0);
  await expect(button(mira, "Priority: Low")).toBeVisible();
  await expect(button(mira, "Status: In progress")).toBeVisible();
});

test("an answer that comes late never hides what someone else did since", async ({
  team: { mira, ana, workspace },
}) => {
  const address = await seed(mira, workspace, { body: "We launch on May 4." });
  const url = "**/issues/1";
  await mira.goto(address);
  await ana.goto(address);
  await expect(textOf(ana)).toHaveText("We launch on May 4.");

  const change = await delayAnswer(ana, "PATCH", url);
  await open(ana, "Priority");
  await pick(ana, "High");
  await change.arrived;
  await set(mira, "Status", "In review");
  await expect(button(ana, "Status: In review")).toBeVisible();
  // Nothing repairs what the late answer does to the screen.
  const later = await delayAnswer(ana, "GET", url);
  change.release();
  await later.arrived;
  await expect(button(ana, "Status: In review")).toBeVisible();
  later.release();
  await expect(button(ana, "Priority: High")).toBeVisible();
  await ana.unroute(url);

  const save = await delayAnswer(ana, "PUT", "**/issues/1/text");
  await textOf(ana).fill("We launch in June.");
  await ana.keyboard.press("ControlOrMeta+s");
  await save.arrived;
  await expect(textOf(mira)).toHaveText("We launch in June.");
  await textOf(mira).fill("We launch in July.");
  await expect(saved(mira)).toBeVisible();
  const line = activity(ana).getByText("Mira Klein changed the text");
  await expect(line).toBeVisible();
  const last = await delayAnswer(ana, "GET", url);
  save.release();
  await last.arrived;
  await expect(line).toBeVisible();
  last.release();
  await expect(textOf(ana)).toHaveText("We launch in July.");
});

test("an answer that comes late brings no issue back from Trash", async ({
  team: { mira, ana, workspace },
}) => {
  const address = await seed(mira, workspace, {});
  await ana.goto(address);
  const change = await delayAnswer(ana, "PATCH", "**/issues/1");
  await open(ana, "Priority");
  await pick(ana, "High");
  await change.arrived;
  await callApi(mira, api.issues.trash, { workspaceId: workspaceIn(workspace), number: "1" }, null);
  const inTrash = heading(ana, "FOR-1 is in Trash");
  await expect(inTrash).toBeVisible();
  // Nothing repairs what the late answer does to the screen.
  const later = await delayAnswer(ana, "GET", "**/issues/1");
  change.release();
  await later.arrived;
  await expect(inTrash).toBeVisible();
  later.release();
  await button(ana, "Restore FOR-1").click();
  await expect(button(ana, "Priority: High")).toBeVisible();
});

test("a change that is refused says so, wherever its author is by then", async ({
  team: { mira, ana, workspace },
}) => {
  const address = await seed(mira, workspace, {});
  await seed(mira, workspace, { title: "Second" });
  await mira.goto(address);
  await ana.goto(`${workspace}/issues/1`);
  await open(ana, "Priority");
  await set(mira, "Priority", "High");
  await expect(activity(ana).getByRole("listitem")).toHaveCount(2);
  const change = await delayAnswer(ana, "PATCH", "**/issues/1");
  await pick(ana, "Low");
  await change.arrived;
  const menu = ana.getByRole("menu");
  await expect(menu).toHaveCount(0);
  await open(ana, "Priority");
  await expect(menu).toBeFocused();
  await ana.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  change.release();
  const refusal = "Mira Klein set priority to High. Your change was not saved.";
  await expect(properties(ana).getByRole("alert")).toHaveText(refusal);

  await open(ana, "Priority");
  await set(mira, "Priority", "Urgent");
  await expect(activity(ana).getByRole("listitem")).toHaveCount(3);
  const next = await delayAnswer(ana, "PATCH", "**/issues/1");
  await pick(ana, "Low");
  await next.arrived;
  await ana.getByRole("link", { name: "Next issue" }).click();
  await expect(titleOf(ana)).toHaveValue("Second");
  next.release();
  await expect(
    ana.getByText("FOR-1: Mira Klein set priority to Urgent. Your change was not saved."),
  ).toBeVisible();
});

test("a text that is not saved survives what others do", async ({
  team: { mira, ana, workspace },
}) => {
  const issue = await seed(mira, workspace, { body: "We launch on May 4." });
  await mira.goto(issue);
  await ana.goto(issue);
  await expect(textOf(ana)).toHaveText("We launch on May 4.");
  await textOf(mira).fill("We launch in June.");
  await expect(saved(mira)).toBeVisible();
  await expect(textOf(ana)).toHaveText("We launch in June.");

  await ana.route("**/issues/1/text", (route) => route.abort());
  await textOf(ana).fill("We launch on May 11.");
  await expect(ana.getByRole("alert").first()).toBeVisible();
  await set(mira, "Priority", "High");
  await expect(button(ana, "Priority: High")).toBeVisible();
  await expect(textOf(ana)).toHaveText("We launch on May 11.");
  await textOf(mira).fill("We launch in July.");
  await expect(saved(mira)).toBeVisible();
  await expect(activity(ana).getByText("Mira Klein changed the text")).toBeVisible();
  await expect(textOf(ana)).toHaveText("We launch on May 11.");
  await ana.unroute("**/issues/1/text");
  await ana.keyboard.press("ControlOrMeta+s");
  const alert = ana.getByRole("alert");
  await expect(alert).toContainText("Someone saved a newer version");
  await alert.getByRole("button", { name: /^Save over version/u }).click();
  await expect(alert).toHaveCount(0);
  await expect(saved(ana)).toBeVisible();
  await expect(textOf(mira)).toHaveText("We launch on May 11.");

  // Someone else moves it to Trash while Ana has words that are not saved.
  await ana.route("**/issues/1/text", (route) => route.abort());
  await textOf(ana).fill("We never launch.");
  await expect(alert).toBeVisible();
  await choose(mira, "More actions", "Move to Trash");
  // The list is right at once, before anything has loaded again.
  const reads = /\/issues\/(?:list|1)$/u;
  const held: Array<Route> = [];
  await mira.route(reads, async (route) => {
    if (route.request().method() === "DELETE") {
      await route.continue();
    } else {
      held.push(route);
    }
  });
  await confirm(mira, "Move to Trash");
  await expect(heading(mira, "Active")).toBeVisible();
  await expect(mira.getByText("No issues here")).toBeVisible();
  await mira.unroute(reads);
  await Promise.allSettled(held.map((route) => route.continue()));
  await ana.unroute("**/issues/1/text");
  await ana.keyboard.press("ControlOrMeta+s");
  await expect(alert).toContainText("Someone moved this issue to Trash.");
  await expect(textOf(ana)).toHaveText("We never launch.");
  await mira.getByRole("link", { name: "Trash", exact: true }).click();
  await expect(mira.getByRole("cell", { name: "30 days left" })).toBeVisible();
  await button(mira, "Restore FOR-1").click();
  await expect(mira.getByText("Trash is empty")).toBeVisible();
  await textOf(ana).press("ControlOrMeta+s");
  await expect(saved(ana)).toBeVisible();
  await expect(ana.getByRole("alert")).toHaveCount(0);
  await expect(activity(ana).getByText("Mira Klein restored it from Trash")).toBeVisible();
});

test("moving an issue to Trash saves its text first, or leaves it where it is", async ({
  team: { mira, ana, workspace },
}) => {
  const address = await seed(mira, workspace, { body: "1,000 euros" });
  const url = "**/issues/1/text";
  await ana.goto(address);
  await textOf(ana).fill("1,500 euros");
  await choose(ana, "More actions", "Move to Trash");
  await confirm(ana, "Move to Trash");
  await expect(heading(ana, "Active")).toBeVisible();
  await expect(ana.getByRole("alertdialog")).toHaveCount(0);
  await ana.goto(address);
  await button(ana, "Restore FOR-1").click();
  await expect(textOf(ana)).toHaveText("1,500 euros");

  await ana.route(url, (route) => route.abort());
  await textOf(ana).fill("2,000 euros");
  await choose(ana, "More actions", "Move to Trash");
  await expect(ana.getByText("FOR-1 stays here, because its text is not saved.")).toBeVisible();
  await expect(ana.getByRole("alertdialog")).toHaveCount(0);
  await expect(ana.getByRole("alert")).toContainText("That did not work.");

  await callApi(mira, api.issues.trash, { workspaceId: workspaceIn(workspace), number: "1" }, null);
  await ana.unroute(url);
  await textOf(ana).press("ControlOrMeta+s");
  await expect(ana.getByRole("alert")).toContainText("Someone moved this issue to Trash.");
  await button(ana, "Restore FOR-1").click();
  await expect(saved(ana)).toBeVisible();
  await expect(ana.getByRole("alert")).toHaveCount(0);
  await mira.goto(address);
  await expect(textOf(mira)).toHaveText("2,000 euros");
});

test("an issue goes to Trash with what someone just chose for it", async ({
  solo: { page, workspace },
}) => {
  const address = await seed(page, workspace, {});
  await page.goto(address);
  const change = await holdRequest(page, "PATCH", "**/issues/1");
  await open(page, "Status");
  await pick(page, "Done");
  await change.sent;
  await choose(page, "More actions", "Move to Trash");
  await confirm(page, "Move to Trash");
  await expect(button(page, "Cancel")).toBeDisabled();
  change.release();
  await expect(heading(page, "Active")).toBeVisible();
  await expect(page.getByText("FOR-1 is in Trash.")).toBeVisible();
  await page.goto(address);
  await button(page, "Restore FOR-1").click();
  await expect(button(page, "Status: Done")).toBeVisible();
});

test("a text in conflict can bring its issue back from Trash", async ({
  team: { mira, ana, workspace },
}) => {
  const address = await seed(mira, workspace, { body: "We launch on May 4." });
  const target = { workspaceId: workspaceIn(workspace), number: "1" };
  const url = "**/issues/1/text";
  await ana.goto(address);
  await ana.route(url, (route) => route.abort());
  await textOf(ana).fill("We launch on May 11.");
  const alert = ana.getByRole("alert");
  await expect(alert).toContainText("That did not work.");
  await callApi(mira, api.issues.saveText, target, {
    title: "Fix the invoice",
    body: "We launch in June.",
    baseRevision: 1,
  });
  await ana.unroute(url);
  await textOf(ana).press("ControlOrMeta+s");
  await expect(alert).toContainText("Someone saved a newer version");

  await callApi(mira, api.issues.trash, target, null);
  await expect(alert).toContainText("Someone moved this issue to Trash.");
  await button(ana, "Restore FOR-1").click();
  await expect(alert).toContainText("Someone saved a newer version");
  await expect(textOf(ana)).toHaveText("We launch on May 11.");
  await button(ana, "Save over version 2").click();
  await expect(saved(ana)).toBeVisible();
  await mira.goto(address);
  await expect(textOf(mira)).toHaveText("We launch on May 11.");
});

test("a link to an issue works alone, from Trash and not from another workspace", async ({
  team: { mira, ana, workspace },
}) => {
  const issue = await seed(mira, workspace, { title: "Ask the bank" });
  const { id: workspaceId } = await callApi(
    ana,
    api.workspaces.create,
    { workspaceId: randomUUID() },
    { name: "Forma Berlin", timeZone: "UTC" },
  );
  const secret = await seed(ana, `/w/${workspaceId}`, { title: "Sell the company" });

  // Nothing but the issue is there to load it from.
  await ana.route("**/issues/list", (route) => route.abort());
  await ana.goto(issue);
  await expect(titleOf(ana)).toHaveValue("Ask the bank");
  await ana.unroute("**/issues/list");

  await mira.goto(secret);
  await expect(heading(mira, "This item is unavailable")).toBeVisible();
  await mira.goto(`${workspace}/issues/2`);
  await expect(heading(mira, "This item is unavailable")).toBeVisible();
  await mira.goto(`${workspace}/issues?view=all`);
  await expect(row(mira, "Ask the bank")).toBeVisible();
  await expect(view(mira, "All")).toContainText("1");
  await expect(mira.getByText("Sell the company")).toHaveCount(0);

  await callApi(mira, api.issues.trash, { workspaceId: workspaceIn(workspace), number: "1" }, null);
  await mira.goto(issue);
  await expect(heading(mira, "FOR-1 is in Trash")).toBeVisible();
  await button(mira, "Restore FOR-1").click();
  await expect(titleOf(mira)).toHaveValue("Ask the bank");
  await expect(heading(mira, "FOR-1")).toBeVisible();
});

test("an issue leads to its neighbours, and its link opens with any prefix", async ({
  browser,
  solo: { page, workspace },
}) => {
  await seed(page, workspace, { title: "First" });
  await seed(page, workspace, { title: "Second", status: "in_progress" });
  await seed(page, workspace, { title: "Third" });
  await seed(page, workspace, { title: "Later", status: "backlog" });
  await page.goto(workspace + "/issues");
  await expect(page.getByRole("main").getByRole("listitem").getByRole("link")).toContainText([
    "Second",
    "Third",
    "First",
  ]);
  await row(page, "Second").click();
  await expect(page.getByText("1 of 3")).toBeVisible();
  await expect(button(page, "Previous issue")).toBeDisabled();
  await page.getByRole("link", { name: "Next issue" }).click();
  await expect(titleOf(page)).toHaveValue("Third");
  await page.getByRole("link", { name: "Next issue" }).click();
  await expect(titleOf(page)).toHaveValue("First");
  await expect(button(page, "Next issue")).toBeDisabled();
  await page.getByRole("link", { name: "Previous issue" }).click();
  await expect(titleOf(page)).toHaveValue("Third");
  await set(page, "Status", "Backlog");
  await expect(page.getByText(/^\d of \d$/u)).toHaveCount(0);

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await button(page, "Copy link").click();
  await expect(page.getByText("Link copied.")).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(new URL(link).pathname + new URL(link).search).toBe(`${workspace}/issues/3`);

  await page.goto(workspace + "/settings");
  await page.getByLabel("Issue prefix").fill("frm");
  await button(page, "Save changes").click();
  await expect(page.getByText("Changes saved.")).toBeVisible();
  const other = await browser.newContext({ storageState: await page.context().storageState() });
  const window = await other.newPage();
  await window.goto(link);
  await expect(heading(window, "FRM-3")).toBeVisible();
  await expect(titleOf(window)).toHaveValue("Third");
});

test("someone writes several issues with only the keyboard", async ({
  solo: { page, workspace },
}) => {
  await page.goto(workspace + "/issues");
  await button(page, "New issue").focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "New issue" });
  await expect(dialog.getByLabel("Title")).toBeFocused();
  await page.keyboard.type("First");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(button(page, "Status: To do")).toBeFocused();
  await page.keyboard.press("Enter");
  // Letters reach the menu only once one of its items has the focus.
  await expect(page.getByRole("menuitemradio").and(page.locator(":focus"))).toHaveCount(1);
  await page.keyboard.type("Back");
  await expect(page.getByRole("menuitemradio", { name: "Backlog" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(button(page, "Status: Backlog")).toBeFocused();
  await dialog.getByRole("switch", { name: "Create another" }).focus();
  await page.keyboard.press("Space");
  await dialog.getByLabel("Title").press("Enter");
  await expect(page.getByText("FOR-1 created")).toBeVisible();
  await expect(dialog.getByLabel("Title")).toBeFocused();
  await expect(dialog.getByLabel("Title")).toHaveValue("");
  await expect(button(page, "Status: Backlog")).toBeVisible();

  await page.keyboard.type("Second");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(dialog.getByLabel("Title")).toHaveValue("Second");
  await dialog.getByLabel("Title").press("Enter");
  await expect(page.getByText("FOR-2 created")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await page.getByRole("link", { name: "Backlog", exact: true }).press("Enter");
  await expect(heading(page, "Backlog")).toBeVisible();
  await row(page, "Second").press("Enter");
  await titleOf(page).focus();
  await page.keyboard.press("End");
  await page.keyboard.type(" try");
  await page.keyboard.press("Enter");
  await expect(textOf(page)).toBeFocused();
  await page.keyboard.type("/bullet");
  await page.keyboard.press("Enter");
  await page.keyboard.type("One");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(saved(page)).toBeVisible();
  await expect(textOf(page).getByRole("listitem")).toHaveText("One");
  await expect(activity(page).getByRole("listitem")).toContainText([
    "Mira Klein created this issue",
    "Mira Klein renamed it from “Second” to “Second try”",
    "Mira Klein changed the text",
  ]);
});

test("nothing in the dialog changes while it creates, and Open keeps the list", async ({
  solo: { page, workspace },
}) => {
  await page.goto(workspace + "/issues?view=backlog");
  await button(page, "New issue").click();
  const dialog = page.getByRole("dialog", { name: "New issue" });
  await dialog.getByLabel("Title").fill("First");
  const create = await delayAnswer(page, "POST", "**/issues");
  await dialog.getByRole("button", { name: "Create issue" }).click();
  await create.arrived;
  for (const name of ["Status: Backlog", "Priority: No priority", "Due: No due day"]) {
    await expect(button(page, name)).toBeDisabled();
  }
  await expect(button(page, "Assignee: No assignee")).toBeDisabled();
  await expect(dialog.getByRole("switch", { name: "Create another" })).toBeDisabled();
  create.release();
  await button(page, "Open").click();
  await expect(page).toHaveURL(`${workspace}/issues/1?view=backlog`);
  await expect(page.getByText("1 of 1")).toBeVisible();

  // One that is not in that list has no place there.
  await page.goto(workspace + "/issues?view=backlog");
  await button(page, "New issue").click();
  await dialog.getByLabel("Title").fill("Second");
  await set(page, "Status", "To do");
  await dialog.getByRole("button", { name: "Create issue" }).click();
  await button(page, "Open").click();
  await expect(page).toHaveURL(`${workspace}/issues/2`);
});

test("the list calls an assignee by the name they have now", async ({
  team: { mira, ana, workspace },
}) => {
  await seed(mira, workspace, { assigneeId: await idOf(ana) });
  const rename = async (name: string) => {
    const { origin } = new URL(ana.url());
    const answer = await ana.request.post("/api/auth/update-user", {
      headers: { origin },
      data: { name },
    });
    expect(answer.status()).toBe(200);
  };
  await ana.goto(workspace + "/issues");
  await mira.goto(workspace + "/issues");
  await expect(row(mira, "Fix the invoice")).toHaveAccessibleName(/Ana Rivera$/u);
  await rename("Ana Moreno");
  try {
    await row(mira, "Fix the invoice").click();
    await expect(button(mira, "Assignee: Ana Moreno")).toBeVisible();
    await mira.goBack();
    await expect(row(mira, "Fix the invoice")).toHaveAccessibleName(/Ana Moreno$/u);
  } finally {
    // Other tests share this account.
    await rename("Ana Rivera");
  }
});

test("whoever leaves is told about their open issues, which keep no assignee", async ({
  team: { mira, ana, workspace },
}) => {
  const assigneeId = await idOf(ana);
  const owned = await seed(mira, workspace, { title: "Open", assigneeId });
  const done = await seed(mira, workspace, { title: "Closed", status: "done", assigneeId });

  await ana.goto(workspace + "/settings");
  await button(ana, "Leave workspace").click();
  await expect(ana.getByRole("alertdialog")).toContainText(
    "You are assigned 1 open issue. It will have no assignee.",
  );
  await ana.keyboard.press("Escape");

  await actOn(mira, workspace, "Ana Rivera", "Remove");
  await expect(mira.getByRole("alertdialog")).toContainText(
    "Ana Rivera is assigned 1 open issue. It will have no assignee.",
  );
  await confirm(mira, "Remove member");
  await expect(mira.getByRole("alertdialog")).toHaveCount(0);
  await mira.goto(owned);
  await expect(button(mira, "Assignee: No assignee")).toBeVisible();
  await expect(activity(mira)).toContainText(
    "Ana Rivera left the workspace, so this issue has no assignee",
  );
  await mira.goto(done);
  await expect(button(mira, "Assignee: Ana Rivera")).toBeVisible();
  await set(mira, "Status", "To do");
  await expect(button(mira, "Assignee: No assignee")).toBeVisible();
});

test("nobody leaves before it is known how many issues they have", async ({
  team: { mira, ana, workspace },
}) => {
  const assigneeId = await idOf(ana);
  await seed(mira, workspace, { title: "One", assigneeId });
  await seed(mira, workspace, { title: "Two", assigneeId });
  const url = "**/issues/list";
  for (const { page, address, ask, action, count } of [
    {
      page: ana,
      address: "/settings",
      ask: () => button(ana, "Leave workspace").click(),
      action: "Leave workspace",
      count: "You are assigned 2 open issues. They will have no assignee.",
    },
    {
      page: mira,
      address: "/settings/members",
      ask: () => choose(mira, "Actions for Ana Rivera", "Remove"),
      action: "Remove member",
      count: "Ana Rivera is assigned 2 open issues. They will have no assignee.",
    },
  ]) {
    let asked = 0;
    await page.route(url, async (route) => {
      asked += 1;
      await route.abort();
    });
    await page.clock.install();
    await page.goto(workspace + address);
    await expect(
      page.getByRole("button", { name: /^(?:Leave|Actions for)/u }).last(),
    ).toBeVisible();
    await page.clock.runFor(20_000);
    expect(asked).toBe(0);
    await page.clock.resume();

    await ask();
    const dialog = page.getByRole("alertdialog");
    const go = dialog.getByRole("button", { name: action, exact: true });
    await expect(dialog.getByText("Counting open work…")).toBeVisible();
    await expect(go).toBeDisabled();
    await expect(dialog.getByRole("alert")).toBeVisible();
    await expect(go).toBeDisabled();
    await page.unroute(url);
    await dialog.getByRole("button", { name: "Try again" }).click();
    await expect(dialog).toContainText(count);
    await expect(go).toBeEnabled();
  }
});

test("a long number is never cut off", async ({ solo: { page, workspace } }) => {
  await callApi(
    page,
    api.workspaces.edit,
    { workspaceId: workspaceIn(workspace) },
    { name: "Forma Studio", timeZone: "UTC", issuePrefix: "WWWWW" },
  );
  await seed(page, workspace, { title: "A title that is far too long for one line on a phone" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(workspace + "/issues");
  const number = row(page, "A title that is").getByText("WWWWW-1", { exact: true });
  await expect(number).toBeVisible();
  expect(await number.evaluate((part) => part.scrollWidth - part.clientWidth)).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("on a phone the properties stand between the text and the activity", async ({
  solo: { page, workspace },
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const issue = await seed(page, workspace, {
    title: "A title that is far too long for one line on a phone, and then some",
    body: "Short.",
  });
  await page.goto(workspace + "/issues");
  await button(page, "Toggle Sidebar").first().click();
  await page.getByRole("link", { name: "All", exact: true }).click();
  await expect(heading(page, "All")).toBeVisible();
  await expect(page.getByRole("link", { name: "All", exact: true })).toHaveCount(0);
  await row(page, "A title that is").click();
  await expect(page).toHaveURL(issue + "?view=all");
  await expect(textOf(page)).toBeVisible();
  const tops = await Promise.all(
    [textOf(page), properties(page), activity(page)].map(
      async (part) => (await part.boundingBox())?.y ?? 0,
    ),
  );
  expect(tops).toEqual(tops.toSorted((one, other) => one - other));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await set(page, "Status", "Done");
});
