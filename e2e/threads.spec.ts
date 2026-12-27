import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import { callApi, choose, pickModel, test, workspaceIn } from "./person.ts";

/** A finished thread with a public agent that both can use. */
async function thread(page: Page, workspace: string, agentId: string, question: string) {
  const target = { workspaceId: workspaceIn(workspace), conversationId: crypto.randomUUID() };
  await callApi(page, endpoints.ask, target, {
    files: [],
    skills: [],
    agentId,
    shared: true,
    question,
  });
  await expect
    .poll(async () => (await callApi(page, endpoints.thread, target, null)).status)
    .toBe("complete");
  return `${workspace}/agents/${agentId}/threads/${target.conversationId}`;
}

async function helpdesk(page: Page, workspace: string, modelId = "obeys") {
  await pickModel(page, workspace, modelId);
  const workspaceId = workspaceIn(workspace);
  const { default: model } = await callApi(page, endpoints.modelChoices, { workspaceId }, null);
  const agentId = crypto.randomUUID();
  await callApi(
    page,
    endpoints.createAgent,
    { workspaceId, agentId },
    {
      skillIds: [],
      name: "Helpdesk",
      face: "🛟",
      instructions: "Say “Done.”",
      model,
      access: { kind: "public", reads: [], edits: [] },
    },
  );
  return agentId;
}

const threads = (page: Page) => page.getByRole("navigation", { name: "Threads" });
const group = (page: Page, name: string) => threads(page).getByRole("list", { name });
const bar = (page: Page) => page.getByRole("main");
const toast = (page: Page, text: string | RegExp) =>
  page.getByRole("listitem").filter({ hasText: text });

test("a thread is snoozed, settled, taken back, reopened and assigned for everyone in it", async ({
  team: { mira, ana, workspace },
}) => {
  const agentId = await helpdesk(mira, workspace);
  const payroll = await thread(mira, workspace, agentId, "Who gets paid?");
  await thread(mira, workspace, agentId, "Who is away?");
  await Promise.all([mira.goto(payroll), ana.goto(payroll)]);
  await expect(bar(ana)).toContainText("Owned by Mira Klein");
  await expect(bar(mira)).toContainText("Owned by you");

  // Snoozing from the menu of the row.
  await mira.getByRole("link", { name: "Who gets paid?" }).hover();
  await mira.getByRole("button", { name: "Actions for Who gets paid?" }).click();
  await mira.getByRole("menuitem", { name: "Snooze" }).click();
  await mira.getByRole("menuitem", { name: /^Tomorrow/u }).click();
  await expect(toast(mira, "Snoozed until")).toContainText("Who gets paid?");
  await expect(group(mira, "Active")).not.toContainText("Who gets paid?");
  await expect(bar(ana)).toContainText(/Snoozed by Mira Klein until/u, { timeout: 10_000 });
  await threads(ana).getByRole("button", { name: "Snoozed 1" }).click();
  await expect(group(ana, "Snoozed 1")).toContainText("Who gets paid?");

  // Settling a snoozed thread and taking it back gives the snooze back.
  await group(ana, "Snoozed 1").getByRole("link", { name: "Who gets paid?" }).hover();
  await ana.getByRole("button", { name: "Settle Who gets paid?" }).click();
  await expect(bar(ana)).toContainText("Settled by Ana Rivera");
  await expect(threads(ana).getByRole("button", { name: "Settled 1" })).toBeVisible();
  await toast(ana, "Settled").getByRole("button", { name: "Undo" }).click();
  await expect(bar(ana)).toContainText(/Snoozed by Ana Rivera until/u);

  // Anyone wakes it, and a message does the same to a settled one.
  await ana.getByRole("main").getByRole("button", { name: "Wake" }).click();
  await expect(group(ana, "Active")).toContainText("Who gets paid?");
  await ana.getByRole("link", { name: "Who gets paid?" }).hover();
  await ana.getByRole("button", { name: "Settle Who gets paid?" }).click();
  await expect(bar(mira)).toContainText("Settled by Ana Rivera", { timeout: 10_000 });
  await mira.getByLabel("Message").fill("One more thing");
  await mira.getByRole("button", { name: "Send" }).click();
  await expect(bar(mira)).not.toContainText("Settled by");
  await expect(group(mira, "Active").getByRole("link").first()).toContainText("Who gets paid?");

  // Reopening from the settled list.
  await mira.getByRole("link", { name: "Who is away?" }).hover();
  await mira.getByRole("button", { name: "Settle Who is away?" }).click();
  await threads(mira).getByRole("button", { name: "Settled 1" }).click();
  await group(mira, "Settled 1").getByRole("link").hover();
  await choose(mira, "Actions for Who is away?", "Reopen");
  await expect(group(mira, "Active")).toContainText("Who is away?");

  // Assign to me adds an owner, and Assign to… passes the own place on.
  await choose(ana, "Actions for this thread", "Assign to me");
  await expect(bar(ana)).toContainText("Owned by you and Mira Klein");
  await choose(mira, "Actions for this thread", "Assign to…");
  const dialog = mira.getByRole("dialog");
  await dialog.getByRole("option", { name: "Ana Rivera" }).click();
  await dialog.getByRole("button", { name: "Assign" }).click();
  await expect(dialog).toBeHidden();
  await expect(bar(mira)).toContainText("Owned by Ana Rivera");
  await expect(bar(mira)).not.toContainText("you");
});

test("a new name that meets another one is kept until it is saved over it", async ({
  team: { mira, ana, workspace },
}) => {
  const agentId = await helpdesk(mira, workspace);
  const payroll = await thread(mira, workspace, agentId, "Who gets paid?");
  await Promise.all([mira.goto(payroll), ana.goto(payroll)]);
  await choose(mira, "Actions for this thread", "Rename");
  await mira.getByRole("textbox", { name: "Name" }).fill("May payroll");
  await choose(ana, "Actions for this thread", "Rename");
  await ana.getByRole("textbox", { name: "Name" }).fill("Salaries");
  await ana.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(threads(ana)).toContainText("Salaries");

  const dialog = mira.getByRole("dialog");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toContainText("Someone called it “Salaries” since.");
  await expect(mira.getByRole("textbox", { name: "Name" })).toHaveValue("May payroll");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(threads(mira)).toContainText("May payroll");
  await expect(threads(ana)).toContainText("May payroll", { timeout: 10_000 });
});

test("a thread is organized with the keyboard alone, and the focus stays in the list", async ({
  team: { mira, workspace },
}) => {
  const agentId = await helpdesk(mira, workspace);
  await thread(mira, workspace, agentId, "First?");
  await thread(mira, workspace, agentId, "Second?");
  await mira.goto(`${workspace}/agents/${agentId}`);
  // The page takes the focus itself once it has loaded.
  await expect(mira.getByRole("textbox", { name: "Message" })).toBeFocused();
  const rows = group(mira, "Active");
  await rows.getByRole("link", { name: "Second?" }).focus();
  await mira.keyboard.press("Tab");
  await expect(mira.getByRole("button", { name: "Settle Second?" })).toBeFocused();
  await mira.keyboard.press("Enter");
  await expect(rows).not.toContainText("Second?");
  await expect(rows.getByRole("link", { name: "First?" })).toBeFocused();

  await mira.keyboard.press("Tab");
  await mira.keyboard.press("Tab");
  await mira.keyboard.press("Enter");
  await expect(mira.getByRole("menuitem", { name: "Snooze" })).toBeFocused();
  await mira.keyboard.press("ArrowRight");
  // Between 17:00 and 18:00, the evening comes first.
  await expect(mira.getByRole("menuitem", { name: /^(1 hour|This evening)/u })).toBeFocused();
  await mira.keyboard.press("ArrowUp");
  await expect(mira.getByRole("menuitem", { name: "Pick a time…" })).toBeFocused();
  await mira.keyboard.press("Enter");
  const time = mira.getByLabel("Day and time");
  await time.fill("2020-01-01T09:00");
  await time.press("Enter");
  await expect(mira.getByRole("dialog")).toContainText("This time has passed.");
  await time.fill(`${new Date().getFullYear() + 1}-07-05T09:00`);
  await time.press("Enter");
  await expect(mira.getByRole("dialog")).toBeHidden();
  await expect(threads(mira)).toContainText("Nothing active");
  await expect(threads(mira).getByRole("button", { name: "Active" })).toBeFocused();
  await threads(mira).getByRole("button", { name: "Snoozed 1" }).focus();
  await mira.keyboard.press("Enter");
  const snoozed = group(mira, "Snoozed 1");
  await expect(snoozed.getByRole("link")).toHaveAttribute(
    "title",
    /Snoozed by Mira Klein until Jul 5, 9:00/u,
  );

  await mira.keyboard.press("Tab");
  await mira.keyboard.press("Tab");
  await expect(mira.getByRole("button", { name: "Settle First?" })).toBeFocused();
  await mira.keyboard.press("Enter");
  await expect(threads(mira)).toContainText("Settled 2");
  await expect(threads(mira).getByRole("button", { name: "Active" })).toBeFocused();
});

test("a note about a long question takes one line of it", async ({ team: { mira, workspace } }) => {
  const agentId = await helpdesk(mira, workspace);
  const question = "Who gets paid in May, and what do people get who start or leave in the middle?";
  await mira.goto(await thread(mira, workspace, agentId, question));
  await mira.getByRole("link", { name: question }).hover();
  await mira.getByRole("button", { name: `Settle ${question}` }).click();
  const note = toast(mira, "Settled").getByText(question);
  await expect(note).toBeVisible();
  const lines = await note.evaluate(
    (element) => element.clientHeight / Number.parseFloat(getComputedStyle(element).lineHeight),
  );
  expect(Math.round(lines)).toBe(1);
});

test("a thread is settled, taken back and snoozed on a phone", async ({
  browser,
  team: { mira, workspace },
}) => {
  const agentId = await helpdesk(mira, workspace);
  const payroll = await thread(mira, workspace, agentId, "Who gets paid? " + "W".repeat(80));
  const context = await browser.newContext({
    storageState: await mira.context().storageState(),
    viewport: { width: 390, height: 800 },
    hasTouch: true,
    isMobile: true,
  });
  const phone = await context.newPage();
  await phone.goto(payroll);
  await phone.getByRole("button", { name: "Toggle Sidebar" }).first().tap();
  await phone.getByRole("button", { name: /^Settle Who gets paid/u }).tap();
  await expect(threads(phone)).toContainText("Nothing active");
  await toast(phone, "Settled").getByRole("button", { name: "Undo" }).tap();
  await expect(group(phone, "Active")).toContainText("Who gets paid?");
  await phone.getByRole("button", { name: /^Actions for Who gets paid/u }).tap();
  await phone.getByRole("menuitem", { name: "Snooze" }).tap();
  await phone.getByRole("menuitem", { name: /^1 hour/u }).tap();
  await expect(threads(phone).getByRole("button", { name: "Snoozed 1" })).toBeVisible();
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test.describe("in Tokyo", () => {
  test.use({ timezoneId: "Asia/Tokyo" });

  test("an agent snoozes and renames a thread on request, and a task has no place of its own", async ({
    team: { mira, ana, workspace },
  }) => {
    const agentId = await helpdesk(mira, workspace, "teammate");
    await mira.goto(`${workspace}/agents/${agentId}`);
    const calls = [
      { name: "organize_thread", input: { action: "rename", title: "May payroll" } },
      { name: "organize_thread", input: { action: "snooze", until: "2099-01-05T09:00" } },
      { name: "delegate", input: { tasks: [{ title: "Check the list", task: "Wait 100" }] } },
    ];
    const box = mira.getByRole("textbox", { name: "Message" });
    await box.fill("Calls: " + JSON.stringify(calls));
    await box.press("Enter");

    await expect(group(mira, "Snoozed 1")).toHaveCount(0);
    await threads(mira).getByRole("button", { name: "Snoozed 1" }).click();
    await expect(group(mira, "Snoozed 1").getByRole("link", { name: "May payroll" })).toBeVisible();
    await expect(bar(mira)).toContainText("Snoozed by Helpdesk until");
    await expect(mira.getByText(/^I used the reports/u)).toBeVisible({ timeout: 25_000 });
    await mira.getByRole("button", { name: /organized a thread/iu }).click();
    await expect(bar(mira)).toContainText("Renamed to “May payroll”.");
    // The clocks of Mira’s browser count, not those of the workspace, which are in UTC.
    await expect(bar(mira)).toContainText(
      "Snoozed until Monday, January 5, 2099 at 9:00 AM, Asia/Tokyo.",
    );

    // The task belongs to the thread above it. It is in no list and cannot be put aside.
    await expect(bar(mira).getByRole("button", { name: "Actions for this thread" })).toHaveCount(1);
    await mira.getByRole("button", { name: /Helpdesk.*Check the list/u }).click();
    const side = mira.getByRole("dialog");
    await expect(side.getByText("Wait 100")).toBeVisible();
    await ana.goto(`${workspace}/agents/${agentId}`);
    await threads(ana).getByRole("button", { name: "Snoozed 1" }).click();
    await expect(threads(ana).getByRole("link", { name: "May payroll" })).toBeVisible();
    await expect(threads(ana)).not.toContainText("Wait 100");
    await expect(side.getByRole("button", { name: "Actions for this thread" })).toHaveCount(0);
  });
});

test("a thread that waits for an answer cannot be settled, but it can be put off", async ({
  team: { mira, ana, workspace },
}) => {
  const agentId = await helpdesk(mira, workspace, "teammate");
  const questions = [{ question: "Which month?", choices: ["May", "June"] }];
  const asks = JSON.stringify([{ name: "ask_person", input: { questions } }]);
  const payroll = await thread(mira, workspace, agentId, `Payroll. Calls: ${asks}`);
  await Promise.all([mira.goto(payroll), ana.goto(payroll)]);
  const row = group(mira, "Active").getByRole("listitem").filter({ hasText: "Payroll." });
  await expect(row.getByRole("img", { name: "Waiting for someone" })).toBeVisible();

  await row.getByRole("link").hover();
  await row.getByRole("button", { name: /^Settle/u }).click();
  await expect(toast(mira, "Waiting for your answer in “Which month?”.")).toBeVisible();
  await expect(row).toBeVisible();

  await choose(mira, "Actions for this thread", "Snooze");
  await mira.getByRole("menuitem", { name: /^Tomorrow/u }).click();
  await expect(bar(ana)).toContainText(/Snoozed by Mira Klein until/u, { timeout: 10_000 });
  // The thread in the sidebar has the same word in its title.
  const card = ana.getByRole("group", { name: "Helpdesk asks: Which month?" });
  await card.getByRole("button", { name: "June" }).click();
  await expect(bar(ana)).not.toContainText("Snoozed by");
  await expect(bar(mira)).not.toContainText("Snoozed by", { timeout: 10_000 });
  await expect(row.getByRole("img", { name: "Waiting for someone" })).toHaveCount(0);
});
