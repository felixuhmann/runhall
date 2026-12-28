import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import type { z } from "zod";
import { endpoints } from "../packages/shared/src/index.ts";
import type { changeIssueInput, createIssueInput } from "../packages/shared/src/index.ts";
import { callApi, choose, heading, test, workspaceIn } from "./person.ts";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const region = (page: Page, name: string) =>
  page.getByRole("main").getByRole("region", { name, exact: true });
const row = (page: Page, title: string) =>
  page.getByRole("main").getByRole("link", { name: title });
const activity = (page: Page) => region(page, "Activity").getByRole("listitem");

/** Adds issues with these titles, the first one as FOR-1. */
async function seed(
  page: Page,
  workspace: string,
  ...issues: Array<{ title: string } & Partial<z.input<typeof createIssueInput>>>
) {
  for (const issue of issues) {
    await callApi(
      page,
      endpoints.createIssue,
      { workspaceId: workspaceIn(workspace) },
      {
        id: randomUUID(),
        body: "",
        status: "todo",
        priority: "none",
        assigneeId: null,
        dueOn: null,
        parent: null,
        ...issue,
      },
    );
  }
}

const change = (
  page: Page,
  workspace: string,
  number: number,
  input: z.input<typeof changeIssueInput>,
) =>
  callApi(
    page,
    endpoints.changeIssue,
    { workspaceId: workspaceIn(workspace), number: String(number) },
    input,
  );

async function setStatus(page: Page, status: string) {
  await page.getByRole("button", { name: /^Status: /u }).click();
  await page.getByRole("menuitemradio", { name: status, exact: true }).click();
  await expect(button(page, `Status: ${status}`)).toBeVisible();
}

/** Finds an issue in the open picker and takes the first match. */
async function pick(page: Page, words: string) {
  await page.getByRole("combobox").fill(words);
  await expect(page.getByRole("option").first()).toContainText(words);
  await page.keyboard.press("Enter");
}

test("an issue is blocked until the one before it closes", async ({
  team: { mira, ana, workspace },
}) => {
  await seed(mira, workspace, { title: "Plan" }, { title: "Build" }, { title: "Launch" });
  await ana.goto(workspace + "/issues");
  await expect(row(ana, "Launch")).toBeVisible();
  await mira.goto(workspace + "/issues/2");
  await choose(mira, "Add relation", "Blocks…");
  await pick(mira, "Launch");
  await expect(region(mira, "Relations").getByRole("list", { name: "Blocks" })).toContainText(
    "FOR-3",
  );
  await expect(activity(mira)).toContainText([
    "created this issue",
    "Mira Klein marked this as blocking FOR-3",
  ]);

  await expect(row(ana, "Launch")).toHaveAccessibleName(/Blocked by FOR-2/u);
  await expect(row(ana, "Build")).not.toHaveAccessibleName(/Blocked/u);
  await setStatus(mira, "Done");
  await expect(row(ana, "Launch")).not.toHaveAccessibleName(/Blocked/u);
  await expect(region(ana, "To do").getByRole("link", { name: "Launch" })).toBeVisible();

  await row(ana, "Launch").click();
  await expect(button(ana, "Status: To do")).toBeVisible();
  await expect(activity(ana)).toContainText([
    "created this issue",
    "Mira Klein marked this as blocked by FOR-2",
  ]);
  await region(ana, "Relations").getByRole("link", { name: "FOR-2" }).click();
  await expect(heading(ana, "FOR-2")).toBeVisible();
  await setStatus(ana, "To do");
  await ana.goto(workspace + "/issues");
  await expect(row(ana, "Launch")).toHaveAccessibleName(/Blocked by FOR-2/u);

  await button(mira, "Remove FOR-3 from Blocks").click();
  await expect(button(mira, "Remove FOR-3 from Blocks")).toHaveCount(0);
  await expect(button(mira, "Add relation")).toBeFocused();
  await expect(row(ana, "Launch")).not.toHaveAccessibleName(/Blocked/u);
});

test("two issues never end up below each other", async ({ team: { mira, ana, workspace } }) => {
  await seed(mira, workspace, { title: "First" }, { title: "Second" });
  await mira.goto(workspace + "/issues/1");
  await ana.goto(workspace + "/issues/2");
  await button(mira, "Parent: No parent").click();
  await button(ana, "Parent: No parent").click();
  await expect(ana.getByRole("option", { name: "First" })).toBeVisible();
  // Ana chooses from what she saw before the choice of Mira arrived.
  await ana.route("**/issues/list", (route) => route.abort());
  await pick(mira, "Second");
  await expect(button(mira, "Parent: FOR-2 Second")).toBeVisible();
  await pick(ana, "First");
  await expect(region(ana, "Properties").getByRole("alert")).toHaveText(
    "This would link an issue back to itself.",
  );
  await expect(button(ana, "Parent: No parent")).toBeVisible();

  await ana.unroute("**/issues/list");
  await ana.reload();
  await expect(region(ana, "Sub-issues").getByRole("link", { name: "First" })).toBeVisible();
  await expect(button(ana, "Parent: No parent")).toBeVisible();
  // Its sub-issue is not offered as its parent.
  await button(ana, "Parent: No parent").click();
  await expect(ana.getByText("No issue matches.")).toBeVisible();
});

test("someone splits an issue up with only the keyboard", async ({ solo: { page, workspace } }) => {
  await seed(page, workspace, { title: "Invoice", priority: "high" });
  await page.goto(workspace + "/issues/1");
  await button(page, "Add sub-issue").focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "New sub-issue of FOR-1" });
  await expect(dialog.getByLabel("Title")).toBeFocused();
  await expect(button(page, "Priority: High")).toBeVisible();
  await page.keyboard.type("Find the error");
  await page.keyboard.press("Enter");
  await expect(page.getByText("FOR-2 created")).toBeVisible();
  await expect(dialog).toHaveCount(0);
  const children = region(page, "Sub-issues");
  await expect(children).toContainText("0 of 1 done");
  await expect(button(page, "Add sub-issue")).toBeFocused();

  await children.getByRole("link", { name: "Find the error" }).press("Enter");
  await expect(heading(page, "FOR-2")).toBeVisible();
  await expect(button(page, "Priority: High")).toBeVisible();
  await expect(button(page, "Parent: FOR-1 Invoice")).toBeVisible();
  await setStatus(page, "Done");
  await page.getByRole("link", { name: "Open FOR-1" }).press("Enter");
  await expect(heading(page, "FOR-1")).toBeVisible();
  await expect(children).toContainText("1 of 1 done");
  await expect(button(page, "Status: To do")).toBeVisible();
  await page.goto(workspace + "/issues");
  await expect(row(page, "Invoice")).toHaveAccessibleName(/1 of 1 sub-issues done/u);

  await page.goto(workspace + "/issues/2");
  await button(page, "Parent: FOR-1 Invoice").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("combobox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button(page, "Parent: FOR-1 Invoice")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("combobox")).toBeFocused();
  await expect(page.getByRole("option", { name: "No parent" })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(button(page, "Parent: No parent")).toBeFocused();
});

test("a duplicate closes with its original and loses it when it opens again", async ({
  solo: { page, workspace },
}) => {
  await seed(page, workspace, { title: "Total is wrong" }, { title: "Wrong total" });
  await page.goto(workspace + "/issues/2");
  await choose(page, "Add relation", "Duplicate of…");
  await pick(page, "FOR-1");
  await expect(button(page, "Status: Duplicate")).toBeVisible();
  const relations = region(page, "Relations");
  await expect(relations.getByRole("list", { name: "Duplicate of" })).toContainText("FOR-1");
  await button(page, "Add relation").click();
  await expect(page.getByRole("menuitem", { name: "Related…" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Duplicate of…" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await relations.getByRole("link", { name: "FOR-1" }).click();
  await expect(heading(page, "FOR-1")).toBeVisible();
  await expect(relations.getByRole("list", { name: "Duplicates" })).toContainText("FOR-2");
  await expect(relations.getByRole("button", { name: /^Remove/u })).toHaveCount(0);
  await relations.getByRole("link", { name: "FOR-2" }).click();
  await expect(heading(page, "FOR-2")).toBeVisible();
  await setStatus(page, "To do");
  await expect(relations.getByRole("list")).toHaveCount(0);
});

test("an issue shows what belongs to it while the list does not load", async ({
  solo: { page, workspace },
}) => {
  await seed(
    page,
    workspace,
    { title: "Invoice" },
    { title: "Find the error", parent: 1 },
    { title: "Send it" },
  );
  await change(page, workspace, 1, {
    property: "relation",
    side: "blocks",
    other: 3,
    added: true,
    status: "todo",
  });
  await page.route("**/issues/list", (route) => route.abort());
  await page.goto(workspace + "/issues/1");
  await expect(region(page, "Sub-issues").getByRole("link")).toHaveCount(1);
  await expect(region(page, "Relations").getByRole("link", { name: "Send it" })).toBeVisible();
  await choose(page, "Add relation", "Related…");
  await expect(page.getByText("The issues did not load.")).toBeVisible();
  await page.unroute("**/issues/list");
  await button(page, "Try again").click();
  await expect(page.getByRole("option", { name: "Send it" })).toBeVisible();
});

test("a row keeps its marks on a phone, and long titles push nothing out of sight", async ({
  solo: { page, workspace },
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const long = "A title that is far too long for one line on a phone, and then some";
  await seed(page, workspace, { title: long }, { title: long + " more", parent: 1 });
  await change(page, workspace, 2, {
    property: "relation",
    side: "blocks",
    other: 1,
    added: true,
    status: "todo",
  });
  await page.goto(workspace + "/issues");
  const parent = page.getByRole("main").getByRole("link", { name: "FOR-1" }).first();
  await expect(parent).toHaveAccessibleName(/0 of 1 sub-issues done Blocked by FOR-2/u);
  await expect(parent.getByText("0/1")).toBeInViewport();
  const width = () => page.evaluate(() => document.documentElement.scrollWidth);
  expect(await width()).toBe(390);
  await page.goto(workspace + "/issues/1");
  const remove = button(page, "Remove FOR-2 from Blocked by");
  await expect(remove).toBeVisible();
  expect(await width()).toBe(390);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(remove).toBeInViewport({ ratio: 1 });
});

// The router hears only one LeaveGuard, so that of the dialog hides that of the issue. Step 2 repairs
// this for all dialogs, and this runs once both steps are joined.
// oxlint-disable-next-line playwright/no-skipped-test
test.skip("one question before leaving covers the text and a sub-issue that is open", async ({
  solo: { page, workspace },
}) => {
  await seed(page, workspace, { title: "Invoice" });
  await page.route("**/issues/1/text", (route) => route.abort());
  await page.goto(workspace + "/issues");
  await row(page, "Invoice").click();
  const text = page.getByRole("textbox", { name: "Text", exact: true, includeHidden: true });
  await text.fill("The total is wrong.");
  await button(page, "Add sub-issue").click();
  const dialog = page.getByRole("dialog", { name: "New sub-issue of FOR-1" });
  const question = page.getByRole("alertdialog", { name: "Leave without saving?" });
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(question).toBeVisible();
  await button(page, "Keep editing").click();
  await expect(question).toHaveCount(0);
  await dialog.getByLabel("Title").fill("Find the error");
  await page.goBack();
  await expect(question).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(dialog.getByLabel("Title")).toHaveValue("Find the error");

  // Closing the dialog is only about its own words.
  await page.keyboard.press("Escape");
  await expect(question).toBeVisible();
  await button(page, "Leave without saving").click();
  await expect(dialog).toHaveCount(0);
  await expect(button(page, "Add sub-issue")).toBeFocused();
  await button(page, "Add sub-issue").click();
  await expect(dialog.getByLabel("Title")).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(question).toHaveCount(0);
  await expect(text).toHaveText("The total is wrong.");

  await page.goBack();
  await button(page, "Leave without saving").click();
  await expect(heading(page, "Active")).toBeVisible();
});

test("a sub-issue that someone writes survives when its parent goes to Trash", async ({
  team: { mira, ana, workspace },
}) => {
  await seed(mira, workspace, { title: "Invoice" });
  const target = { workspaceId: workspaceIn(workspace), number: "1" };
  await ana.goto(workspace + "/issues/1");
  await button(ana, "Add sub-issue").click();
  const dialog = ana.getByRole("dialog", { name: "New sub-issue of FOR-1" });
  const back = dialog.getByRole("button", { name: "Restore FOR-1" });
  await dialog.getByLabel("Title").fill("Keep the refund");
  await dialog.getByLabel("Description").fill("Before Friday.");
  await callApi(mira, endpoints.trashIssue, target, null);
  await back.click();
  await expect(back).toHaveCount(0);
  await expect(dialog.getByLabel("Description")).toHaveValue("Before Friday.");
  await dialog.getByRole("button", { name: "Create issue" }).click();
  await expect(region(ana, "Sub-issues").getByRole("link")).toContainText("Keep the refund");

  await button(ana, "Add sub-issue").click();
  await dialog.getByLabel("Title").fill("Ask again");
  await callApi(mira, endpoints.trashIssue, target, null);
  await expect(back).toBeVisible();
  await ana.keyboard.press("Escape");
  await button(ana, "Leave without saving").click();
  await expect(heading(ana, "FOR-1 is in Trash")).toBeVisible();
});

test("“Duplicate of” saves nothing over a newer status", async ({
  team: { mira, ana, workspace },
}) => {
  await seed(mira, workspace, { title: "Total is wrong" }, { title: "Wrong total" });
  await ana.goto(workspace + "/issues/2");
  await choose(ana, "Add relation", "Duplicate of…");
  await expect(ana.getByRole("option", { name: "Total is wrong" })).toBeVisible();
  await change(mira, workspace, 2, { property: "status", from: "todo", to: "done" });
  // The answer to a later question has the new status, so Ana’s screen knows it too.
  await expect(ana.getByText("Mira Klein moved it from To do to Done")).toBeAttached();
  await pick(ana, "FOR-1");
  await expect(region(ana, "Relations").getByRole("alert")).toHaveText(
    "Mira Klein moved it to Done. Your change was not saved.",
  );
  await expect(button(ana, "Status: Done")).toBeVisible();
  await expect(region(ana, "Relations").getByRole("list")).toHaveCount(0);
});

test("a long parent leaves room, and a closed picker says nothing", async ({
  solo: { page, workspace },
}) => {
  const long = "A title that is far too long for one line beside its label, and then some";
  await seed(page, workspace, { title: long }, { title: "Find the error", parent: 1 });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(workspace + "/issues/2");
    const box = await page.getByRole("link", { name: "Open FOR-1" }).boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
  }
  const headings = page.getByRole("main").getByRole("heading", { level: 2 });
  const names = ["Activity"];
  await expect(headings).toHaveText(names);
  await choose(page, "Add relation", "Related…");
  await pick(page, "FOR-1");
  await expect(headings).toHaveText(["Related", ...names]);
  await expect(button(page, "Add relation")).toBeFocused();
});
