import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import { addAgent, callApi, choose, holdAnswer, pickModel, test, workspaceIn } from "./person.ts";

/** A finished thread with a public agent that both can use. */
async function thread(
  page: Page,
  workspace: string,
  agentId: string,
  question: string,
  shared = true,
) {
  const target = { workspaceId: workspaceIn(workspace), conversationId: crypto.randomUUID() };
  await callApi(page, endpoints.ask, target, {
    files: [],
    skills: [],
    agentId,
    shared,
    question,
  });
  await expect
    .poll(async () => (await callApi(page, endpoints.thread, target, null)).status)
    .toBe("complete");
  return `${workspace}/agents/${agentId}/threads/${target.conversationId}`;
}

async function helpdesk(page: Page, workspace: string, modelId = "obeys", name = "Helpdesk") {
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
      name,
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
  await choose(ana, "Actions for Who gets paid?", "Settle");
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
  await expect(mira.getByRole("button", { name: "Snooze Second?" })).toBeFocused();
  await mira.keyboard.press("Tab");
  await expect(mira.getByRole("button", { name: "Settle Second?" })).toBeFocused();
  await mira.keyboard.press("Enter");
  await expect(rows).not.toContainText("Second?");
  await expect(rows.getByRole("link", { name: "First?" })).toBeFocused();

  await mira.keyboard.press("Tab");
  await mira.keyboard.press("Enter");
  // Between 17:00 and 18:00, the evening comes first.
  await expect(mira.locator("[role=menuitem]:focus")).toHaveText(/^(1 hour|This evening)/u);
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
  await expect(threads(mira)).toBeFocused();
  await threads(mira).getByRole("button", { name: "Snoozed 1" }).focus();
  await mira.keyboard.press("Enter");
  const snoozed = group(mira, "Snoozed 1");
  await expect(snoozed.getByRole("link")).toHaveAttribute(
    "title",
    /Snoozed by Mira Klein until Jul 5, 9:00/u,
  );

  await mira.keyboard.press("Tab");
  await mira.keyboard.press("Tab");
  await expect(mira.getByRole("button", { name: "Wake First?" })).toBeFocused();
  await mira.keyboard.press("Tab");
  await mira.keyboard.press("Enter");
  await expect(mira.getByRole("menuitem", { name: "Settle" })).toBeFocused();
  await mira.keyboard.press("Enter");
  await expect(threads(mira)).toContainText("Settled 2");
  await expect(threads(mira)).toBeFocused();
});

test("the focus goes on in the list when the thread leaves before its menu has faded out", async ({
  team: { mira, workspace },
}) => {
  const agentId = await helpdesk(mira, workspace);
  await thread(mira, workspace, agentId, "First?");
  await thread(mira, workspace, agentId, "Second?");
  await mira.goto(`${workspace}/agents/${agentId}`);
  await expect(mira.getByRole("textbox", { name: "Message" })).toBeFocused();
  await mira.addStyleTag({
    content: "[data-slot=dropdown-menu-content] { animation-duration: 3s !important; }",
  });
  const rows = group(mira, "Active");
  for (const [name, next] of [
    ["Second?", rows.getByRole("link", { name: "First?" })],
    ["First?", threads(mira)],
  ] as const) {
    await mira.getByRole("button", { name: `Actions for ${name}` }).focus();
    await mira.keyboard.press("Enter");
    await expect(mira.getByRole("menuitem", { name: "Settle" })).toBeFocused();
    await mira.keyboard.press("Enter");
    await expect(rows).not.toContainText(name);
    await expect(next).toBeFocused();
  }
  // Also once the menu is gone.
  await expect(mira.getByRole("menu")).toHaveCount(0);
  await expect(threads(mira)).toBeFocused();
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
  await phone.getByRole("button", { name: "Threads" }).tap();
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
  await expect(row).toContainText("Waiting");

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
  await expect(row).not.toContainText("Waiting");
});

const allAgents = (page: Page) => page.getByRole("link", { name: "All agents" });
const sidebar = (page: Page) => page.getByRole("complementary", { name: "Threads" });

test("the agents stay on the left and the threads on the right, whatever is open", async ({
  team: { mira, workspace },
}) => {
  const cleo = await helpdesk(mira, workspace, "obeys", "Cleo");
  const payroll = await helpdesk(mira, workspace, "obeys", "Payroll");
  const menu = await thread(mira, workspace, cleo, "What is for lunch?");
  await thread(mira, workspace, payroll, "Who gets paid?");
  const rows = group(mira, "Active").getByRole("link");
  const listsAgents = async () => {
    await expect(mira.getByRole("link", { name: "Cleo", exact: true }).first()).toBeVisible();
    await expect(mira.getByRole("link", { name: "Payroll", exact: true }).first()).toBeVisible();
  };

  await mira.goto(`${workspace}/agents`);
  await expect(bar(mira)).toContainText("Nothing open");
  await listsAgents();
  await expect(rows).toHaveText([/Payroll.*Who gets paid\?/u, /Cleo.*What is for lunch\?/u]);

  await rows.filter({ hasText: "lunch" }).click();
  await expect(bar(mira)).toContainText("Done.");
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "lunch" })).toHaveAttribute("aria-current", "page");
  await expect(allAgents(mira)).toHaveAttribute("aria-current", "page");
  await listsAgents();
  const amongAll = mira.url();
  await mira.reload();
  await expect(rows).toHaveCount(2);
  await expect(bar(mira)).toContainText("Done.");

  await mira.getByRole("link", { name: "Open agent" }).click();
  await expect(mira).toHaveURL(menu);
  await expect(rows).toHaveText([/What is for lunch\?/u]);
  await expect(bar(mira)).toContainText("Done.");
  await listsAgents();
  await mira.goBack();
  await expect(mira).toHaveURL(amongAll);
  await expect(rows).toHaveCount(2);
  await mira.goForward();
  await expect(rows).toHaveCount(1);

  await bar(mira).getByRole("link", { name: "Settings" }).click();
  await expect(mira.getByLabel("Instructions")).toBeVisible();
  await listsAgents();
  await expect(rows).toHaveCount(1);
  await allAgents(mira).click();
  await expect(bar(mira)).toContainText("Nothing open");
  await expect(bar(mira)).toContainText("Choose a thread on the right, or an agent on the left.");
  await mira.getByRole("button", { name: "Hide threads" }).click();
  await expect(bar(mira)).toContainText("Choose an agent on the left.");
  await mira.getByRole("button", { name: "Toggle Sidebar" }).click();
  await expect(bar(mira)).toContainText("Show your agents or threads with the buttons above.");
  await mira.getByRole("button", { name: "Toggle Sidebar" }).click();
  await mira.getByRole("button", { name: "Show threads" }).click();

  await choose(mira, "New message", "Cleo");
  await expect(mira.getByRole("textbox", { name: "Message" })).toBeFocused();
  await expect(mira).toHaveURL(`${workspace}/agents/${cleo}`);
});

test("a row says who can see the thread, and nobody else’s own thread is listed or counted", async ({
  team: { mira, ana, workspace },
}) => {
  const cleo = await helpdesk(mira, workspace, "obeys", "Cleo");
  await thread(mira, workspace, cleo, "For everyone");
  await thread(mira, workspace, cleo, "For Mira", false);
  const hers = await thread(ana, workspace, cleo, "For Ana", false);
  await mira.goto(`${workspace}/agents`);
  const rows = group(mira, "Active").getByRole("listitem");
  await expect(rows).toHaveCount(2);
  const shared = rows.filter({ hasText: "For everyone" });
  await expect(shared.getByRole("img", { name: "Shared, owned by" })).toBeVisible();
  await expect(shared).toContainText("Mira Klein");
  await expect(shared).not.toContainText("obeys");
  await expect(shared.getByRole("img", { name: "obeys" })).toBeVisible();
  const own = rows.filter({ hasText: "For Mira" });
  await expect(own).toContainText("Only me");
  await expect(own.getByRole("img", { name: "Shared, owned by" })).toHaveCount(0);

  // Not even its number shows once it is settled.
  const target = {
    workspaceId: workspaceIn(workspace),
    conversationId: hers.split("/").at(-1) ?? "",
  };
  const { revision: base } = await callApi(ana, endpoints.thread, target, null);
  await callApi(ana, endpoints.organize, target, { action: "settle", base });
  await mira.reload();
  await expect(rows).toHaveCount(2);
  await expect(threads(mira).getByRole("button", { name: /^Settled/u })).toHaveCount(0);
  await ana.goto(`${workspace}/agents`);
  await expect(threads(ana).getByRole("button", { name: "Settled 1" })).toBeVisible();
});

test("long names push neither the time nor the icon of the model out of a row", async ({
  team: { mira, workspace },
}) => {
  const long = "Research and long-term planning ".repeat(3).trim();
  const agentId = await helpdesk(mira, workspace, "obeys", long.slice(0, 40));
  await thread(mira, workspace, agentId, "W".repeat(120));
  await mira.goto(`${workspace}/agents`);
  const row = group(mira, "Active").getByRole("listitem");
  for (const width of [1440, 1024, 390]) {
    await mira.setViewportSize({ width, height: 800 });
    await expect(row).toHaveCount(1);
    // Below 1024 pixels the list moves to the middle, and is drawn anew there.
    await expect.poll(async () => (await row.boundingBox())?.height).toBe(78);
    const outer = await row.boundingBox();
    for (const part of [row.locator("time"), row.getByRole("img", { name: "obeys" })]) {
      const box = await part.boundingBox();
      const [right, edge] = [
        (box?.x ?? 0) + (box?.width ?? 0),
        (outer?.x ?? 0) + (outer?.width ?? 0),
      ];
      expect(box?.width).toBeGreaterThan(10);
      expect(Math.round(edge - right)).toBe(10);
    }
  }
});

test("threads are snoozed and settled from All agents, for everyone, and Undo brings them back", async ({
  team: { mira, ana, workspace },
}) => {
  const cleo = await helpdesk(mira, workspace, "obeys", "Cleo");
  await thread(mira, workspace, cleo, "First?");
  await thread(mira, workspace, cleo, "Second?");
  await Promise.all([mira.goto(`${workspace}/agents`), ana.goto(`${workspace}/agents`)]);
  await expect(threads(mira).getByRole("button", { name: /^Active/u })).toHaveCount(0);
  await mira.getByRole("link", { name: "First?" }).hover();
  await mira.getByRole("button", { name: "Snooze First?" }).click();
  await mira.getByRole("menuitem", { name: /^Tomorrow/u }).click();
  await expect(threads(mira).getByRole("button", { name: "Snoozed 1" })).toBeVisible();
  await mira.getByRole("link", { name: "Second?" }).hover();
  await mira.getByRole("button", { name: "Settle Second?" }).click();
  await expect(threads(mira)).toContainText("Nothing active");
  for (const name of ["Snoozed 1", "Settled 1"]) {
    await expect(threads(ana).getByRole("button", { name })).toBeVisible({ timeout: 10_000 });
  }
  await toast(mira, "Settled").getByRole("button", { name: "Undo" }).click();
  await expect(group(mira, "Active")).toContainText("Second?");
  await expect(group(ana, "Active")).toContainText("Second?", { timeout: 10_000 });
  await expect(threads(ana).getByRole("button", { name: /^Settled/u })).toHaveCount(0);
});

test("no row moves away under the pointer, and the newest comes first after that", async ({
  team: { mira, workspace },
}) => {
  const cleo = await helpdesk(mira, workspace, "obeys", "Cleo");
  const first = await thread(mira, workspace, cleo, "First?");
  await thread(mira, workspace, cleo, "Second?");
  await mira.goto(`${workspace}/agents`);
  const names = group(mira, "Active").getByRole("link");
  await expect(names).toHaveText([/Second\?/u, /First\?/u]);
  await names.first().hover();
  const words = `Wait ${crypto.randomUUID()}`;
  const held = await holdAnswer(words, {});
  const target = {
    workspaceId: workspaceIn(workspace),
    conversationId: first.split("/").at(-1) ?? "",
  };
  const message = { id: crypto.randomUUID(), text: words, files: [], skills: [] };
  await callApi(mira, endpoints.say, target, message);
  // What goes on shows at once, in its place.
  await expect(names).toHaveText([/Second\?/u, /Working.*First\?/u], { timeout: 10_000 });
  await bar(mira).hover();
  await expect(names).toHaveText([/Working.*First\?/u, /Second\?/u]);
  await held.release();
  await expect(names.first()).not.toContainText("Working", { timeout: 10_000 });
});

test("a row that leaves keeps its place empty until the pointer is gone", async ({
  team: { mira, workspace },
}) => {
  const cleo = await helpdesk(mira, workspace, "obeys", "Cleo");
  await thread(mira, workspace, cleo, "First?");
  await thread(mira, workspace, cleo, "Second?");
  const third = await thread(mira, workspace, cleo, "Third?");
  await mira.goto(`${workspace}/agents`);
  const rows = group(mira, "Active").getByRole("listitem");
  await expect(rows).toHaveText([/Third\?/u, /Second\?/u, /First\?/u]);
  const second = rows.filter({ hasText: "Second?" });
  await second.hover();
  const before = await second.boundingBox();
  const target = {
    workspaceId: workspaceIn(workspace),
    conversationId: third.split("/").at(-1) ?? "",
  };
  const { revision: base } = await callApi(mira, endpoints.thread, target, null);
  await callApi(mira, endpoints.organize, target, { action: "settle", base });
  await expect(rows).toHaveText([/Second\?/u, /First\?/u], { timeout: 10_000 });
  expect(await second.boundingBox()).toEqual(before);
  await bar(mira).hover();
  await expect.poll(async () => (await second.boundingBox())?.y).toBe((before?.y ?? 0) - 82);
});

test("a new thread waits while someone chooses one of the settled", async ({
  team: { mira, workspace },
}) => {
  const cleo = await helpdesk(mira, workspace, "obeys", "Cleo");
  for (const question of ["First?", "Second?"]) {
    const conversationId = (await thread(mira, workspace, cleo, question)).split("/").at(-1) ?? "";
    const target = { workspaceId: workspaceIn(workspace), conversationId };
    const { revision: base } = await callApi(mira, endpoints.thread, target, null);
    await callApi(mira, endpoints.organize, target, { action: "settle", base });
  }
  await mira.goto(`${workspace}/agents`);
  await expect(group(mira, "Active")).toHaveText("Nothing active");
  const settled = threads(mira).getByRole("button", { name: "Settled 2" });
  await settled.click();
  const first = group(mira, "Settled 2").getByRole("listitem").filter({ hasText: "First?" });
  await first.hover();
  const before = await first.boundingBox();
  const seen = mira.waitForResponse(async (answer) => (await answer.text()).includes("Third?"));
  await thread(mira, workspace, cleo, "Third?");
  await seen;
  await expect(group(mira, "Active")).toHaveText("Nothing active");
  expect(await first.boundingBox()).toEqual(before);
  await bar(mira).hover();
  await expect(group(mira, "Active").getByRole("link")).toHaveText(/Third\?/u);

  // The same by keyboard.
  await first.getByRole("link").focus();
  await mira.keyboard.press("Shift+Tab");
  await mira.keyboard.press("Tab");
  await thread(mira, workspace, cleo, "Fourth?");
  await expect(first.getByRole("link")).toBeFocused();
  await expect(group(mira, "Active").getByRole("link")).toHaveCount(1);
  await settled.click();
  await mira.getByRole("button", { name: "New thread" }).first().focus();
  await expect(group(mira, "Active").getByRole("link")).toHaveText([/Fourth\?/u, /Third\?/u]);
});

test("an open thread that is older than the first page of the list is marked in it", async ({
  team: { mira, workspace },
}) => {
  const cleo = await helpdesk(mira, workspace, "obeys", "Cleo");
  const oldest = await thread(mira, workspace, cleo, "The oldest?");
  await Promise.all(
    Array.from({ length: 21 }, (_, number) => thread(mira, workspace, cleo, `Later ${number}`)),
  );
  await mira.goto(`${workspace}/agents/threads/${oldest.split("/").at(-1)}`);
  const rows = group(mira, "Active").getByRole("link");
  await expect(rows).toHaveCount(21);
  await expect(rows.last()).toContainText("The oldest?");
  await expect(rows.last()).toHaveAttribute("aria-current", "page");
  await threads(mira).getByRole("button", { name: "Show more" }).click();
  await expect(rows).toHaveCount(22);
  await expect(group(mira, "Active").locator("[aria-current]")).toHaveText(/The oldest\?/u);
});

test("nothing of a thread stays once its agent is no longer shared", async ({
  team: { mira, ana, workspace },
}) => {
  const workspaceId = workspaceIn(workspace);
  const model = await pickModel(mira, workspace, "obeys");
  const agentId = (await addAgent(mira, workspace, "Cleo", model)).split("/").at(-1) ?? "";
  const { id: userId } = (await callApi(ana, endpoints.me, {}, null)).user;
  const share = () =>
    callApi(mira, endpoints.shareAgent, { workspaceId, agentId }, { userIds: [userId] });
  const stopSharing = () =>
    callApi(mira, endpoints.stopSharingAgent, { workspaceId, agentId, userId }, null);
  const gone = async () => {
    await expect(bar(ana)).toContainText("This item is unavailable", { timeout: 10_000 });
    await expect(bar(ana)).not.toContainText("Who gets paid?");
    await expect(ana.getByRole("textbox", { name: "Message" })).toHaveCount(0);
  };
  await share();
  const own = await thread(ana, workspace, agentId, "Who gets paid?", false);
  const amongAll = `${workspace}/agents/threads/${own.split("/").at(-1)}`;

  // While it is open, in either address.
  for (const address of [amongAll, own]) {
    await ana.goto(address);
    await expect(bar(ana)).toContainText("Nothing to say.");
    await stopSharing();
    await gone();
    await share();
  }

  // On the way to the agent, with the lists too late to know it.
  await ana.goto(amongAll);
  await expect(bar(ana)).toContainText("Nothing to say.");
  await ana.route(/\/(threads|conversations)\b/u, (route) => route.abort());
  await stopSharing();
  await ana.getByRole("link", { name: "Open agent" }).click();
  await expect(bar(ana)).not.toContainText("Who gets paid?");
  await expect(ana.getByRole("textbox", { name: "Message" })).toHaveCount(0);
  await ana.unrouteAll();
  await ana.getByRole("link", { name: "Inbox" }).click();
  await ana.goBack();
  await gone();
});

test("the threads can be made wider and hidden, which the browser remembers", async ({
  team: { mira, workspace },
}) => {
  const cleo = await helpdesk(mira, workspace, "obeys", "Cleo");
  const lunch = await thread(mira, workspace, cleo, "What is for lunch?");
  await mira.goto(`${workspace}/agents`);
  const width = async () => (await sidebar(mira).boundingBox())?.width;
  expect(await width()).toBe(288);
  const edge = mira.getByRole("separator", { name: /threads/u });
  const { x = 0, y = 0 } = (await edge.boundingBox()) ?? {};
  await mira.mouse.move(x + 2, y + 300);
  await mira.mouse.down();
  await mira.mouse.move(x - 58, y + 300, { steps: 4 });
  await mira.mouse.up();
  const wider = await width();
  expect(wider).toBeGreaterThan(330);
  await edge.focus();
  await mira.keyboard.press("ArrowRight");
  await expect.poll(width).toBe((wider ?? 0) - 16);
  await mira.reload();
  await expect(sidebar(mira)).toBeVisible();
  expect(await width()).toBe((wider ?? 0) - 16);

  await mira.getByRole("button", { name: "Hide threads" }).click();
  await expect(sidebar(mira)).toHaveCount(0);
  await mira.goto(lunch);
  await expect(bar(mira)).toContainText("Done.");
  await expect(sidebar(mira)).toHaveCount(0);
  await mira.getByRole("button", { name: "Show threads" }).click();

  // The computer needs the room, and gives it back with everything as it was.
  await mira.getByRole("link", { name: "What is for lunch?" }).hover();
  await mira.getByRole("button", { name: "Snooze What is for lunch?" }).click();
  await mira.getByRole("menuitem", { name: /^Tomorrow/u }).click();
  await threads(mira).getByRole("button", { name: "Snoozed 1" }).click();
  const chosen = group(mira, "Snoozed 1").getByRole("link");
  await expect(chosen).toHaveAttribute("aria-current", "page");
  await mira.getByRole("button", { name: "Computer", exact: true }).click();
  await expect(sidebar(mira)).toHaveCount(0);
  await mira.getByRole("button", { name: "Close computer" }).click();
  await expect(sidebar(mira)).toBeVisible();
  await expect(chosen).toHaveAttribute("aria-current", "page");

  await mira.setViewportSize({ width: 1000, height: 800 });
  await expect(sidebar(mira)).toHaveCount(0);
  await mira.getByRole("button", { name: "Threads" }).click();
  await expect(mira.getByRole("dialog").getByRole("button", { name: "Snoozed 1" })).toBeVisible();
});

test("two wide panels leave room for the chat, and get their width back in a wider window", async ({
  team: { mira, workspace },
}) => {
  const cleo = await helpdesk(mira, workspace, "obeys", "Cleo");
  const lunch = await thread(mira, workspace, cleo, "What is for lunch?");
  await mira.setViewportSize({ width: 1600, height: 800 });
  await mira.goto(lunch);
  await expect(bar(mira)).toContainText("Done.");
  const edges = [/sidebar/u, /threads/u].map((name) => mira.getByRole("separator", { name }));
  const widths = () =>
    Promise.all(edges.map(async (edge) => Number(await edge.getAttribute("aria-valuenow"))));
  for (const edge of edges) {
    await edge.focus();
    await mira.keyboard.press("End");
  }
  await expect.poll(widths).toEqual([560, 480]);
  const box = mira.getByRole("textbox", { name: "Message" });
  for (const width of [1440, 1280, 1024]) {
    await mira.setViewportSize({ width, height: 800 });
    await mira.reload();
    await expect(bar(mira)).toContainText("Done.");
    await expect(sidebar(mira)).toBeVisible();
    expect((await box.boundingBox())?.width).toBeGreaterThan(300);
    // Nothing lies over it.
    await mira.getByRole("button", { name: "Hide threads" }).click();
    await mira.getByRole("button", { name: "Show threads" }).click();
  }
  await expect.poll(widths).toEqual([384, 240]);
  await mira.setViewportSize({ width: 1600, height: 800 });
  await expect.poll(widths).toEqual([560, 480]);
});

test("All agents opens on the threads on a phone", async ({ team: { mira, workspace } }) => {
  const cleo = await helpdesk(mira, workspace, "obeys", "Cleo");
  await thread(mira, workspace, cleo, "What is for lunch?");
  await thread(mira, workspace, cleo, "Who gets paid?");
  await mira.setViewportSize({ width: 390, height: 800 });
  await mira.goto(`${workspace}/agents`);
  await expect(bar(mira)).not.toContainText("Nothing open");
  await bar(mira).getByRole("link", { name: "What is for lunch?" }).click();
  await expect(bar(mira)).toContainText("Done.");
  await mira.getByRole("button", { name: "Threads" }).click();
  // Also the one that is open already closes the list over it.
  await threads(mira).getByRole("link", { name: "What is for lunch?" }).click();
  await expect(mira.getByRole("dialog")).toHaveCount(0);
  // Going back to it does not open them over it again.
  await mira.getByRole("button", { name: "Threads" }).click();
  await threads(mira).getByRole("link", { name: "Who gets paid?" }).click();
  await expect(bar(mira)).toContainText("Who gets paid?");
  await mira.goBack();
  await expect(bar(mira)).toContainText("What is for lunch?");
  await expect(mira.getByRole("dialog")).toHaveCount(0);
  await mira.goBack();
  await mira.getByRole("button", { name: "New message" }).click();
  await mira.getByRole("menuitem", { name: /Cleo/u }).click();
  await expect(mira.getByRole("textbox", { name: "Message" })).toBeVisible();
});
