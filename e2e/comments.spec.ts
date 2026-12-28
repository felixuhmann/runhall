import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import {
  addAgent,
  addIssue,
  callApi,
  choose,
  confirm,
  delayAnswer,
  heading,
  invite,
  joinAsNewAccount,
  loseAnswer,
  newPerson,
  pickModel,
  test,
  workspaceIn,
} from "./person.ts";
import { linkFor } from "./mail.ts";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const box = (page: Page, name = "Comment") => page.getByRole("textbox", { name, exact: true });
const comment = (page: Page, text: string) =>
  page
    .getByRole("article")
    .filter({ has: page.getByText(text) })
    .last();
const teammates = (page: Page) => page.getByRole("listbox", { name: /^Teammates/u });
const list = (page: Page, name: string) => page.getByRole("list", { name, exact: true });
const inbox = (page: Page) =>
  page.getByRole("navigation", { name: "Areas" }).getByRole("link", { name: "Inbox", exact: true });
const idOf = async (page: Page) => (await callApi(page, endpoints.me, {}, null)).user.id;
const width = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

/** Adds an issue and tells how to reach it. */
async function seed(page: Page, workspace: string, title = "Fix the invoice") {
  const path = await addIssue(page, workspace, { title });
  const target = { workspaceId: workspaceIn(workspace), number: path.split("/").at(-1) ?? "" };
  return {
    target,
    path,
    /** Adds a comment and returns its ID. */
    say: async (who: Page, body: string) => {
      const id = randomUUID();
      await callApi(who, endpoints.createComment, target, { id, parentId: null, body });
      return id;
    },
  };
}

test("an address of an issue or a page becomes a link in a comment, and an address again for its author", async ({
  solo: { page, workspace },
}) => {
  const { path, target } = await seed(page, workspace);
  const { id } = await callApi(page, endpoints.createPage, target, {
    title: "Plan",
    body: "",
    parentId: null,
    access: { kind: "everyone" },
  });
  await page.goto(path);
  const start = new URL(page.url()).origin + workspace;
  const written = `See ${start}/issues/1 and ${start}/brain/${id}.`;
  await box(page).fill(written);
  await page.keyboard.press("ControlOrMeta+Enter");
  const said = comment(page, "See");
  await expect(said.getByRole("link", { name: "To do FOR-1 Fix the invoice" })).toBeVisible();
  await expect(said.getByRole("link", { name: "Plan" })).toBeVisible();
  await choose(page, "Actions for your comment", "Edit");
  await expect(box(page, "Your comment")).toHaveValue(written);
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(box(page, "Your comment")).toHaveCount(0);
  await said.getByRole("link", { name: "Plan" }).click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Plan");
});

test("a long bold comment shows its first lines and no marks in the inbox", async ({
  team: { mira, ana, workspace },
}) => {
  const { path, say } = await seed(mira, workspace);
  await say(
    mira,
    `**<person:${await idOf(ana)}> ${"word ".repeat(300)}end** <issue:1> ${"more ".repeat(200)}`,
  );
  await ana.goto(`${workspace}/inbox/${path.split("/").slice(-2).join("/")}`);
  const item = list(ana, "What happened").getByRole("listitem");
  await expect(item.locator("strong")).toContainText("@Ana Rivera word");
  await expect(item).not.toContainText("**");
  const height = async () => (await item.boundingBox())?.height ?? 0;
  expect(await height()).toBeLessThan(250);

  // A link behind the last line comes into sight before it has the focus of the keyboard.
  await item.getByRole("link", { name: "FOR-1 Fix the invoice" }).focus();
  await ana.keyboard.press("Shift+Tab");
  await ana.keyboard.press("Tab");
  await expect(item.getByRole("link", { name: "FOR-1 Fix the invoice" })).toBeFocused();
  await expect.poll(height).toBeGreaterThan(250);
  await ana.keyboard.press("Tab");
  await expect.poll(height).toBeLessThan(250);
});

test("someone mentions a teammate with only the keyboard, who hears of it once", async ({
  team: { mira, ana, workspace },
}) => {
  const { path, say } = await seed(mira, workspace);
  await say(mira, "Before anyone was named.");
  await mira.goto(path);
  await ana.goto(workspace + "/inbox");
  await expect(ana.getByText("You are all caught up")).toBeVisible();

  await box(mira).focus();
  await mira.keyboard.type("Write to ana@forma.example. @an");
  const ana1 = teammates(mira).getByRole("option", { name: /^Ana Rivera/u });
  await expect(ana1).toHaveAttribute("aria-selected", "true");
  await expect(box(mira)).toHaveAttribute(
    "aria-activedescendant",
    (await ana1.getAttribute("id")) ?? "",
  );
  await mira.keyboard.press("Escape");
  await expect(teammates(mira)).toHaveCount(0);
  await expect(box(mira)).toHaveValue("Write to ana@forma.example. @an");
  await mira.keyboard.type(" and @zz");
  await expect(mira.getByText("No matching teammate or agent.")).toBeVisible();
  await mira.keyboard.press("Backspace");
  await mira.keyboard.press("Backspace");
  await mira.keyboard.type("riv");
  await expect(ana1).toBeVisible();
  await mira.keyboard.press("Enter");
  await expect(box(mira)).toBeFocused();
  await mira.keyboard.type("is it **right**?");
  await expect(box(mira)).toHaveValue(
    "Write to ana@forma.example. @an and @Ana Rivera is it **right**?",
  );
  await mira.keyboard.press("ControlOrMeta+Enter");
  await expect(comment(mira, "@Ana Rivera")).toContainText("is it right?");
  await expect(box(mira)).toHaveValue("");
  await expect(box(mira)).toBeFocused();

  const second = await ana.context().newPage();
  await second.goto(workspace + "/inbox");
  for (const page of [ana, second]) {
    await expect(page.getByRole("heading", { name: "FOR-1 Fix the invoice" })).toBeVisible();
    await expect(list(page, "What happened").getByRole("listitem")).toHaveCount(1);
    await expect(list(page, "What happened")).toContainText("Mira Klein mentioned you");
    await expect(list(page, "What happened")).toContainText("@Ana Rivera is it");
    // What is new does not wait for an answer, so it has no number.
    await expect(inbox(page)).toBeVisible();
  }
  await ana.getByRole("link", { name: "Open issue" }).click();
  await expect(comment(ana, "@Ana Rivera")).toBeVisible();
  await expect(button(ana, "Following")).toBeVisible();
  await expect(second.getByText("Nothing new here")).toBeVisible();
  await expect(list(second, "News")).toHaveCount(0);
  await mira.goto(workspace + "/inbox");
  await expect(mira.getByText("You are all caught up")).toBeVisible();
});

test("people answer, change and delete what they wrote", async ({
  team: { mira, ana, workspace },
}) => {
  const { path, say } = await seed(mira, workspace);
  await say(mira, "Which total is right?");
  await mira.goto(path);
  await ana.goto(path);
  const question = comment(ana, "Which total is right?");
  await expect(question.getByRole("button", { name: "Actions for your comment" })).toHaveCount(0);
  await question.getByRole("button", { name: "Reply" }).click();
  await expect(box(ana, "Reply to Mira Klein")).toBeFocused();
  await ana.keyboard.type("The second one.");
  await button(ana, "Reply").last().click();
  await expect(box(ana, "Reply to Mira Klein")).toHaveCount(0);
  const answer = comment(mira, "Which total is right?").getByRole("article");
  await expect(answer).toContainText("The second one.");
  await expect(answer.getByRole("button", { name: "Reply" })).toHaveCount(0);

  await choose(ana, "Actions for your comment", "Edit");
  await expect(box(ana, "Your comment")).toBeFocused();
  await ana.keyboard.type(" @mi");
  await expect(teammates(ana).getByRole("option")).toHaveCount(1);
  await ana.keyboard.press("Tab");
  await button(ana, "Save").click();
  await expect(answer).toContainText("The second one. @Mira Klein");
  await expect(answer).toContainText("Edited");
  await choose(ana, "Actions for your comment", "Edit");
  await expect(box(ana, "Your comment")).toHaveValue("The second one. @Mira Klein");
  await button(ana, "Cancel").click();
  await expect(answer).toContainText("The second one. @Mira Klein");

  // An answer keeps its place below a comment that is gone.
  await comment(mira, "Which total is right?")
    .getByRole("button", { name: "Actions for your comment" })
    .click();
  await mira.getByRole("menuitem", { name: "Delete" }).click();
  await confirm(mira, "Delete comment");
  const deleted = ana.getByRole("article", { name: "Deleted comment" });
  await expect(deleted).toContainText("Comment deleted");
  await expect(deleted).toContainText("The second one.");
  await expect(ana.getByText("Which total is right?")).toHaveCount(0);
  await expect(button(ana, "Reply")).toHaveCount(0);
  await choose(ana, "Actions for your comment", "Delete");
  await confirm(ana, "Delete comment");
  await expect(mira.getByRole("article")).toHaveCount(0);
});

test("words that are not sent survive errors, other people and Trash", async ({
  team: { mira, ana, workspace },
}) => {
  const { path, target, say } = await seed(mira, workspace);
  const commentId = await say(mira, "Which total is right?");
  await ana.goto(path);
  await box(ana).fill("Let me look.");
  await button(ana, "Reply").click();
  await box(ana, "Reply to Mira Klein").fill("The second one.");
  await say(mira, "Anyone?");
  await expect(ana.getByText("Anyone?")).toBeVisible();
  await expect(box(ana)).toHaveValue("Let me look.");

  // It arrives, but its answer does not. Trying again makes no second one.
  await loseAnswer(ana, "**/issues/1/comments");
  await button(ana, "Comment").click();
  await expect(ana.getByRole("alert")).toBeVisible();
  await expect(box(ana)).toHaveValue("Let me look.");
  await box(ana).press("ControlOrMeta+Enter");
  await expect(box(ana)).toHaveValue("");
  await expect(ana.getByRole("alert")).toHaveCount(0);
  await expect(ana.getByRole("article").filter({ hasText: "Let me look." })).toHaveCount(1);

  // The comment above the box goes, and then the whole issue.
  await callApi(mira, endpoints.deleteComment, { ...target, commentId }, null);
  await expect(ana.getByText("Which total is right?")).toHaveCount(0);
  const reply = box(ana, "Reply to Mira Klein");
  await expect(reply).toHaveValue("The second one.");
  await reply.press("ControlOrMeta+Enter");
  await expect(ana.getByRole("alert")).toContainText("the comment was deleted");
  await callApi(mira, endpoints.trashIssue, target, null);
  await expect(button(ana, "Restore FOR-1")).toBeVisible();
  await expect(reply).toHaveValue("The second one.");

  await ana.getByRole("link", { name: "My issues", exact: true }).click();
  await expect(ana.getByRole("alertdialog")).toBeVisible();
  await ana.keyboard.press("Escape");
  await expect(reply).toHaveValue("The second one.");
  await button(ana, "Cancel").click();
  await expect(heading(ana, "FOR-1 is in Trash")).toBeVisible();
});

test("going to another issue asks first while a comment is not sent", async ({
  solo: { page, workspace },
}) => {
  await seed(page, workspace);
  await addIssue(page, workspace, { title: "Another one" });
  const { path } = await seed(page, workspace, "The last one");
  await page.goto(path.replace(/3$/u, "2"));
  const asked = page.getByRole("alertdialog");
  await box(page).fill("Which total is right?");
  for (const leave of [
    () => page.getByRole("link", { name: "Previous issue" }).click(),
    () => page.getByRole("link", { name: "Next issue" }).click(),
    () => page.keyboard.press("j"),
    () => page.keyboard.press("k"),
  ]) {
    await box(page).blur();
    await leave();
    await expect(asked).toBeVisible();
    await button(page, "Keep editing").click();
    await expect(asked).toHaveCount(0);
    await expect(heading(page, "FOR-2")).toBeVisible();
    await expect(box(page)).toHaveValue("Which total is right?");
  }
  await box(page).blur();
  await page.keyboard.press("j");
  await button(page, "Leave without saving").click();
  await expect(heading(page, "FOR-1")).toBeVisible();
  await expect(box(page)).toHaveValue("");
  // Nothing is left to ask about.
  await page.keyboard.press("k");
  await expect(heading(page, "FOR-2")).toBeVisible();
  await expect(box(page)).toHaveValue("");
});

test("a dialog in front does not hide what is unsaved behind it", async ({
  solo: { page, workspace },
}) => {
  const { path, say } = await seed(page, workspace);
  await say(page, "Which total is right?");
  await page.goto(`${workspace}/issues`);
  await page.getByRole("link", { name: /Fix the invoice/u }).click();
  await expect(heading(page, "FOR-1")).toBeVisible();
  const [asked, dialog] = [page.getByRole("alertdialog"), page.getByRole("dialog")];
  const title = dialog.getByLabel("Title");
  const text = page.locator("main").getByLabel("Text", { exact: true });
  const reply = page.locator("main").getByLabel("Reply to Mira Klein", { exact: true });
  const words = page.locator("main").getByLabel("Comment", { exact: true });
  const back = () => page.goBack();
  // Nobody can reach a link behind a dialog, but the app can follow one.
  const link = () => page.locator(`a[href="${workspace}/inbox"]`).first().dispatchEvent("click");
  const open = async () => {
    await page.locator("body").press("c");
    await expect(title).toBeFocused();
  };
  const expectQuestion = async () => {
    for (const leave of [back, link]) {
      await leave();
      await expect(asked).toBeVisible();
      await button(page, "Keep editing").click();
      await expect(asked).toHaveCount(0);
      await expect(dialog).toBeVisible();
      expect(page.url()).toContain(path);
    }
  };

  await words.fill("The first one?");
  await words.blur();
  await open();
  await expectQuestion();
  // Closing it asks only about its own words.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(words).toHaveValue("The first one?");

  await words.fill("");
  await button(page, "Reply").click();
  await reply.fill("The second one.");
  await reply.blur();
  await open();
  await expectQuestion();
  await title.fill("Ask the bank");
  await expectQuestion();
  await page.keyboard.press("Escape");
  await expect(asked).toBeVisible();
  await button(page, "Leave without saving").click();
  await expect(dialog).toHaveCount(0);
  await expect(reply).toHaveValue("The second one.");
  await button(page, "Cancel").click();

  // A text saves itself, and only when that fails there is something to ask.
  await page.route("**/issues/1/text", (route) => route.abort());
  await text.fill("The total is wrong.");
  await text.blur();
  await open();
  await expectQuestion();
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await back();
  await expect(heading(page, "Active")).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await page.goto(path);
  await expect(text).toHaveText("The total is wrong.");
});

test("changed words are another comment, also after a lost answer", async ({
  team: { mira, ana, workspace },
}) => {
  const { path, say } = await seed(mira, workspace);
  await say(mira, "Which total is right?");
  await ana.goto(path);
  await button(ana, "Reply").click();
  for (const [name, action] of [
    ["Comment", "Comment"],
    ["Reply to Mira Klein", "Reply"],
  ] as const) {
    // It arrives, but its author does not hear of it.
    await loseAnswer(ana, "**/issues/1/comments");
    await box(ana, name).fill(`${action} one.`);
    await box(ana, name).press("ControlOrMeta+Enter");
    await expect(ana.getByRole("alert")).toBeVisible();
    await box(ana, name).press("ControlOrMeta+a");
    await ana.keyboard.type(`${action} two, @mi`);
    await ana.keyboard.press("Enter");
    await box(ana, name).press("ControlOrMeta+Enter");
    await expect(comment(ana, `${action} two, @Mira Klein`)).toBeVisible();
    await expect(comment(ana, `${action} one.`)).toBeVisible();
  }
  await expect(ana.getByText("Edited")).toHaveCount(0);
  await mira.goto(workspace + "/inbox");
  await expect(list(mira, "What happened").getByRole("listitem")).toContainText([
    "Ana Rivera mentioned you",
    "Ana Rivera commented",
    "Ana Rivera mentioned you",
    "Ana Rivera commented",
  ]);
});

test("Edit says why it cannot begin without the list of teammates", async ({
  solo: { page, workspace },
}) => {
  const { path, say } = await seed(page, workspace);
  await say(page, "Paid.");
  let requests = 0;
  await page.route("**/people", async (route) => {
    requests += 1;
    await route.abort();
  });
  await page.goto(path);
  await choose(page, "Actions for your comment", "Edit");
  const editing = page.getByRole("article");
  await expect(editing.getByRole("alert")).toBeVisible();
  const before = requests;
  await editing.getByRole("button", { name: "Cancel" }).click();
  await expect(comment(page, "Paid.")).toBeVisible();
  expect(requests).toBe(before);
  await choose(page, "Actions for your comment", "Edit");
  await expect(editing.getByRole("alert")).toBeVisible();
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await editing.getByRole("button", { name: "Try again" }).click();
  await expect(box(page, "Your comment")).toHaveValue("Paid.");
  await expect(box(page, "Your comment")).toBeFocused();
});

test("with only the keyboard, Edit leads into the box of that comment", async ({
  solo: { page, workspace },
}) => {
  const { path } = await seed(page, workspace);
  await page.goto(path);
  await box(page).fill("Discount tomorrow.");
  await box(page).press("ControlOrMeta+Enter");
  await expect(comment(page, "Discount tomorrow.")).toBeVisible();
  // A menu that closes can go back to whatever had the focus before an earlier one.
  await button(page, "Status: To do").press("Enter");
  await page.keyboard.press("Escape");
  await expect(button(page, "Status: To do")).toBeFocused();
  await box(page).press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  const actions = button(page, "Actions for your comment");
  await expect(actions).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Edit" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.keyboard.type(" Ends Friday.");
  await expect(box(page, "Your comment")).toHaveValue("Discount tomorrow. Ends Friday.");
  await expect(box(page)).toHaveValue("");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(comment(page, "Ends Friday.")).toBeFocused();

  // Closing the menu without a choice leads back to its button.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Edit" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(actions).toBeFocused();
});

test("of two people with one name, only who was picked is mentioned", async ({
  team: { mira, ana, workspace },
  browser,
}) => {
  const other = await newPerson(browser, "Ana Rivera");
  await invite(mira, workspace, other.email);
  await joinAsNewAccount(other, await linkFor(other.email));
  const { path } = await seed(mira, workspace);
  await mira.goto(path);
  const { email } = (await callApi(ana, endpoints.me, {}, null)).user;
  for (const address of [email, other.email]) {
    await box(mira).press("End");
    await mira.keyboard.type("@riv");
    await teammates(mira)
      .getByRole("option", { name: new RegExp(address, "u") })
      .click();
  }
  const [first, second] = [`@Ana Rivera (${email}) `, `@Ana Rivera (${other.email}) `];
  await expect(box(mira)).toHaveValue(first + second);
  await mira.keyboard.type("Can you look?");
  await box(mira).evaluate((input: HTMLTextAreaElement, end) => {
    input.setSelectionRange(0, end);
  }, first.length);
  await box(mira).press("Backspace");
  await expect(box(mira)).toHaveValue(second + "Can you look?");
  await box(mira).press("ControlOrMeta+Enter");
  await expect(comment(mira, "Can you look?")).toContainText("@Ana Rivera Can you look?");
  await other.page.goto(workspace + "/inbox");
  await expect(list(other.page, "What happened")).toContainText("Mira Klein mentioned you");
  await ana.goto(workspace + "/inbox");
  await expect(ana.getByText("You are all caught up")).toBeVisible();

  // Whoever changes it finds the one they picked.
  await choose(mira, "Actions for your comment", "Edit");
  await expect(box(mira, "Your comment")).toHaveValue(second + "Can you look?");
});

test("whoever stops following hears only what is meant for them", async ({
  team: { mira, ana, workspace },
}) => {
  const { path, target, say } = await seed(mira, workspace);
  await ana.goto(path);
  await button(ana, "Follow").click();
  await expect(button(ana, "Following")).toBeVisible();
  await ana.goto(workspace + "/inbox");
  const happened = list(ana, "What happened").getByRole("listitem");
  await say(mira, "The first.");
  await expect(happened).toContainText(["Mira Klein commented"]);
  await callApi(mira, endpoints.changeIssue, target, {
    property: "status",
    from: "todo",
    to: "done",
  });
  await expect(happened).toContainText(["Mira Klein moved it to Done", "Mira Klein commented"]);

  await ana.getByRole("link", { name: "Open issue" }).click();
  await button(ana, "Following").click();
  await expect(button(ana, "Follow")).toBeVisible();
  await say(mira, "The second.");
  await expect(ana.getByText("The second.")).toBeVisible();
  await inbox(ana).click();
  await expect(ana.getByText("You are all caught up")).toBeVisible();
  await say(mira, `The third, <person:${await idOf(ana)}>.`);
  await expect(happened).toContainText(["Mira Klein mentioned you"]);
  await expect(happened).toHaveCount(1);
  await ana.getByRole("link", { name: "Open issue" }).click();
  await expect(button(ana, "Follow")).toBeVisible();
});

test("news stay until exactly they were seen", async ({ team: { mira, ana, workspace } }) => {
  const { target, say } = await seed(mira, workspace);
  await callApi(ana, endpoints.followIssue, target, { following: true });
  await say(mira, "The first.");
  await ana.goto(workspace + "/inbox");
  const happened = list(ana, "What happened").getByRole("listitem");
  await expect(happened).toHaveCount(1);

  // A second comes in after the list was shown, and a list from before both is still on its way.
  const late = await delayAnswer(ana, "GET", "**/workspaces/*/inbox");
  await late.arrived;
  await say(mira, "The second.");
  await button(ana, "Mark as read").click();
  await expect(happened).toHaveCount(0);
  late.release();
  await expect(happened).toContainText(["The second."]);
  await expect(happened).toHaveCount(1);

  // Nothing is lost when the server does not hear of it.
  await ana.route("**/issues/1/read", (route) => route.abort());
  await button(ana, "Mark as read").click();
  await expect(ana.getByRole("alert")).toBeVisible();
  await expect(happened).toContainText(["The second."]);
  await ana.unrouteAll({ behavior: "ignoreErrors" });
  await button(ana, "Mark as read").click();
  await expect(ana.getByText("You are all caught up")).toBeVisible();
  await ana.reload();
  await expect(ana.getByText("You are all caught up")).toBeVisible();
});

test("news of issues and threads stand in one list, and Next goes through both", async ({
  team: { mira, ana, workspace },
}) => {
  const workspaceId = workspaceIn(workspace);
  await pickModel(mira, workspace, "teammate");
  const { default: model } = await callApi(mira, endpoints.modelChoices, { workspaceId }, null);
  const agent = await addAgent(ana, workspace, "Research", model);
  const { target, say } = await seed(mira, workspace);
  await callApi(ana, endpoints.followIssue, target, { following: true });
  const conversationId = randomUUID();
  const thread = { workspaceId, conversationId };
  await callApi(ana, endpoints.ask, thread, {
    files: [],
    skills: [],
    agentId: agent.split("/").at(-1) ?? "",
    shared: false,
    question:
      "Calls: " + JSON.stringify([{ name: "flag_result", input: { line: "The report is ready" } }]),
  });
  await expect
    .poll(async () => (await callApi(ana, endpoints.inbox, { workspaceId }, null)).news.length)
    .toBe(1);
  await say(mira, "Newer than the report.");
  await ana.goto(workspace + "/inbox");
  await expect(list(ana, "News").getByRole("link")).toContainText([
    "Mira Klein commented",
    "The report is ready",
  ]);
  await expect(heading(ana, "FOR-1 Fix the invoice")).toBeFocused();
  await expect(button(ana, "Later")).toHaveCount(0);
  await ana.getByRole("link", { name: "Next" }).click();
  await expect(list(ana, "What happened")).toContainText("The report is ready");
  await list(ana, "News").getByRole("link").first().click();
  // An issue in Trash is no news.
  await callApi(mira, endpoints.trashIssue, target, null);
  await expect(ana.getByText("Nothing new here")).toBeVisible();
  await expect(list(ana, "News").getByRole("link")).toHaveCount(1);
});

test("on a phone comments fit, also with long words and an open list of teammates", async ({
  team: { mira, workspace },
}) => {
  await mira.setViewportSize({ width: 390, height: 844 });
  const { path, say } = await seed(mira, workspace);
  await say(mira, `${"Donaudampfschifffahrt".repeat(12)}\n\n| A | B |\n| - | - |\n| 1 | 2 |`);
  await mira.goto(path);
  await button(mira, "Reply").click();
  await mira.keyboard.type("Yes, @a");
  await expect(teammates(mira)).toBeVisible();
  expect(await width(mira)).toBe(390);
  await teammates(mira)
    .getByRole("option", { name: /^Ana Rivera/u })
    .click();
  await expect(box(mira, "Reply to Mira Klein")).toHaveValue("Yes, @Ana Rivera ");
  await expect(box(mira, "Reply to Mira Klein")).toBeFocused();
  await button(mira, "Reply").click();
  await expect(comment(mira, "@Ana Rivera")).toBeVisible();
  expect(await width(mira)).toBe(390);
});
