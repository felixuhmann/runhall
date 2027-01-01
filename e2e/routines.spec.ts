import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import { databaseUrl, runSql } from "../scripts/fresh-database.mjs";
import { newAgent } from "./desk.ts";
import { addCompany, addDeal, callApi, confirm, newMark, test, workspaceIn } from "./person.ts";

const message = (page: Page) => page.getByRole("textbox", { name: "Message", exact: true });
const threads = (page: Page) => page.getByRole("complementary", { name: "Threads" });
/** Beside the chat, or over it on a phone. */
const panel = (page: Page, width: number) =>
  width < 1024
    ? page.getByRole("dialog", { name: "Routine" })
    : page.getByRole("complementary", { name: "Routine" });

const save = (...inputs: Array<object>) =>
  `Calls: ${JSON.stringify(inputs.map((input) => ({ name: "save_routine", input })))}`;
const weekly = (instruction: string) =>
  save({
    name: "Weekly summary",
    instruction,
    when: [
      {
        on: "time",
        days: { week: ["friday"] },
        times: { at: ["16:00"] },
        timeZone: "Europe/Vienna",
      },
    ],
  });

async function say(page: Page, text: string) {
  await message(page).fill(text);
  await page.keyboard.press("Enter");
}

for (const width of [1440, 390]) {
  test(`someone gets a routine in the chat and looks after it beside it, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    const cleo = await newAgent(mira, workspace, "Cleo", "public", "teammate");
    await mira.setViewportSize({ width, height: 900 });
    await mira.goto(`${workspace}/agents/${cleo}`);
    await say(mira, weekly(`Summarize the projects ${newMark()}.`));
    await expect(mira.getByText("Created routine")).toBeVisible();
    await mira.getByRole("link", { name: "Weekly summary" }).first().click();
    const routine = panel(mira, width);
    await expect(routine.getByText("Fridays at 16:00")).toBeVisible();
    await expect(routine.getByText("Vienna time")).toBeVisible();
    await expect(routine.getByText("Everyone with access to Cleo")).toBeVisible();
    await expect(routine.getByText("This never changes.", { exact: false })).toBeVisible();
    await expect(routine.getByText("No runs yet")).toBeVisible();
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    // Ana sees it above the threads, and what Mira does with it. On a small laptop, the panel has room
    // beside the chat only without the threads.
    await ana.setViewportSize({ width: 1280, height: 720 });
    await ana.goto(`${workspace}/agents/${cleo}`);
    const listed = threads(ana).getByRole("region", { name: "Routines" });
    await expect(listed.getByText("Fridays at 16:00")).toBeVisible();
    await routine.getByRole("switch", { name: "Weekly summary" }).click();
    await expect(routine.getByText("Paused by you", { exact: true })).toBeVisible();
    await expect(listed.getByText("Paused · Fridays at 16:00", { exact: true })).toBeVisible();
    await listed.getByRole("switch", { name: "Weekly summary" }).click();
    await expect(routine.getByText(/^Next run /u)).toBeVisible();

    await routine.getByRole("button", { name: "Run now" }).click();
    await expect(routine.getByText("Done", { exact: true })).toBeVisible();
    await routine.getByRole("link", { name: /^Today, .+ by hand$/u }).click();
    await expect(mira.getByText("Nothing is late.")).toBeVisible();
    await mira.getByRole("button", { name: "Started by hand" }).click();
    await expect(mira.getByText(/^Summarize the projects/u)).toBeVisible();
    // Nobody spoke up in it, so only the thread that Mira wrote is in the list.
    await expect(ana.getByRole("list", { name: "Active" }).getByRole("listitem")).toHaveCount(1);

    await mira.getByRole("link", { name: "Open routine" }).click();
    await routine.getByRole("button", { name: "Edit" }).click();
    await mira.getByRole("button", { name: "Change in chat" }).click();
    await expect(message(mira)).toHaveValue("Change your routine “Weekly summary”: ");
    await expect(message(mira)).toBeFocused();
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    await listed.getByRole("link", { name: /^Weekly summary/u }).click();
    await panel(ana, 1280).getByRole("button", { name: "Move to Trash" }).click();
    await confirm(ana, "Move to Trash");
    await expect(panel(ana, 1280)).toHaveCount(0);
    await expect(listed).toHaveCount(0);
    await expect(mira.getByRole("link", { name: "Open routine" })).toHaveCount(0);
  });
}

test("a routine for one person is theirs, and its change leaves a shared thread", async ({
  team: { mira, ana, workspace },
}) => {
  const cleo = await newAgent(mira, workspace, "Cleo", "public", "teammate");
  await ana.setViewportSize({ width: 1440, height: 900 });
  await ana.goto(`${workspace}/agents/${cleo}?for=me`);
  await say(ana, weekly("Look at my issues."));
  await expect(ana.getByText("Created routine")).toBeVisible();
  await mira.goto(`${workspace}/agents/${cleo}`);
  await expect(threads(mira).getByText("No threads yet")).toBeVisible();
  await expect(threads(mira).getByRole("region", { name: "Routines" })).toHaveCount(0);

  await ana.goto(`${workspace}/agents/${cleo}`);
  await threads(ana).getByRole("region", { name: "Routines" }).getByRole("link").click();
  await expect(panel(ana, 1440).getByText("Only me")).toBeVisible();
  await panel(ana, 1440).getByRole("button", { name: "Edit" }).click();
  await ana.getByRole("button", { name: "Change in chat" }).click();
  await expect(ana).toHaveURL(/\?for=me/u);
  await expect(message(ana)).toHaveValue("Change your routine “Weekly summary”: ");
  await expect(ana.getByRole("button", { name: /Only me/u })).toBeVisible();
});

/** A routine that runs once, at the minute in which this moment is. */
const once = (instruction: string, at: Date) => ({
  name: "Look again",
  instruction,
  when: [{ on: "once", at: at.toISOString().slice(0, 16), timeZone: "UTC" }],
});
const bar = (page: Page) => page.getByText(/^Cleo comes back /u);

for (const width of [1440, 390]) {
  test(`an agent that will come back says so above the thread until someone cancels it, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    const cleo = await newAgent(mira, workspace, "Cleo", "public", "teammate");
    await mira.setViewportSize({ width, height: 900 });
    await mira.goto(`${workspace}/agents/${cleo}`);
    await say(mira, save(once("Is the invoice paid?", new Date(Date.now() + 24 * 60 * 60_000))));
    await expect(bar(mira)).toHaveText(/^Cleo comes back tomorrow, \d\d:\d\d · Look again$/u);
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await ana.goto(mira.url());
    await expect(bar(ana)).toBeVisible();

    await bar(mira).getByRole("link", { name: "Look again" }).click();
    const routine = panel(mira, width);
    await expect(routine.getByText(/^Once, on .+ at \d\d:\d\d$/u)).toBeVisible();
    await expect(
      routine.getByRole("link", { name: "The thread where someone asked for it" }),
    ).toBeVisible();
    await ana.getByRole("button", { name: "Cancel" }).click();
    await expect(bar(ana)).toHaveCount(0);
    await expect(routine.getByText("Finished", { exact: true })).toBeVisible();

    // Its time is still ahead, so a click takes that back.
    await routine.getByRole("switch", { name: "Look again" }).click();
    await expect(routine.getByText(/^Next run tomorrow/u)).toBeVisible();
    await expect(bar(ana)).toBeVisible();
  });
}

test("an agent comes back to the thread at its time, answers once and is finished", async ({
  team: { mira, workspace },
}) => {
  test.slow();
  const cleo = await newAgent(mira, workspace, "Cleo", "public", "teammate");
  await mira.setViewportSize({ width: 1440, height: 900 });
  await mira.goto(`${workspace}/agents/${cleo}`);
  // The next minute, or the one after when that is too near to ask before it.
  const back = once("Is the invoice paid?", new Date(Date.now() + 90_000));
  const other = { ...back, name: "Paused before", answersIn: "new_threads" };
  await say(mira, save(back, other));
  await expect(bar(mira)).toBeVisible();
  // One that is paused when its time passes has nothing left to switch on.
  const listed = threads(mira).getByRole("region", { name: "Routines" });
  await listed.getByRole("switch", { name: other.name }).click();
  await expect(listed.getByText(/^Paused · Once, on /u)).toBeVisible();
  await expect(mira.getByText("Nothing is late.")).toBeVisible({ timeout: 120_000 });
  await expect(bar(mira)).toHaveCount(0);
  await mira.getByRole("button", { name: "Came back by itself" }).click();
  await expect(mira.getByText("Is the invoice paid?", { exact: true })).toBeVisible();

  await mira.getByRole("link", { name: "Look again", exact: true }).click();
  const routine = panel(mira, 1440);
  await expect(routine.getByText("Finished", { exact: true })).toBeVisible();
  await expect(routine.getByRole("switch")).toHaveCount(0);
  await expect(routine.getByRole("link", { name: /^Today, /u })).toHaveCount(1);
  await routine.getByRole("button", { name: "Close routine" }).click();
  // One that is over is not among those that still run.
  await expect(listed.getByRole("listitem")).toHaveCount(1);
  await expect(listed.getByText(/^Paused · Once, on /u)).toBeVisible();
  await expect(listed.getByRole("switch")).toHaveCount(0);
});

test("a thread for one person shows without a reload that its agent came back and asks", async ({
  solo: { page, workspace },
}) => {
  test.slow();
  const cleo = await newAgent(page, workspace, "Cleo", "public", "teammate");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${workspace}/agents/${cleo}?for=me`);
  const questions = [{ question: "Which month?", choices: [] }];
  const asks = `Look.\nCalls: ${JSON.stringify([{ name: "ask_person", input: { questions } }])}`;
  await say(page, save(once(asks, new Date(Date.now() + 75_000))));
  await expect(bar(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Came back by itself" })).toBeVisible({
    timeout: 100_000,
  });
  await expect(page.getByText("Which month?", { exact: true })).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
});

test("a card that nobody answers expires, and the routine goes on alone once someone allows it", async ({
  team: { mira, ana, workspace },
}) => {
  const cleo = await newAgent(mira, workspace, "Cleo", "public", "teammate");
  const tool = { workspaceId: workspaceIn(workspace), agentId: cleo, tool: "delegate" };
  await callApi(mira, api.agentTools.set, tool, { rule: "ask", base: "on" });
  await mira.setViewportSize({ width: 1440, height: 900 });
  await mira.goto(`${workspace}/agents/${cleo}`);
  const tasks = [{ title: "Check", task: "Compare May with April." }];
  await say(
    mira,
    weekly(`Do it. Calls: ${JSON.stringify([{ name: "delegate", input: { tasks } }])}`),
  );
  await expect(mira.getByText("Created routine")).toBeVisible();
  await mira.getByRole("link", { name: "Weekly summary" }).first().click();
  const routine = panel(mira, 1440);
  const runs = routine.getByRole("list", { name: "Last runs" }).getByRole("listitem");
  const runNow = () => routine.getByRole("button", { name: "Run now" }).click();

  await runNow();
  await expect(runs.first()).toContainText("Waits for you");
  const first = await runs.first().getByRole("link").getAttribute("href");
  await ana.goto(first ?? "");
  const card = ana.getByRole("group", { name: "Cleo: Hand over a task" });
  await expect(card.getByRole("button", { name: "Allow once" })).toBeVisible();

  // The next one takes its place, and Ana can no longer begin the work of the first.
  await runNow();
  await expect(runs).toHaveCount(2);
  await expect(runs.last()).toContainText("Nobody answered before the next run");
  await expect(card.getByRole("status")).toContainText("Expired");
  await expect(card.getByRole("button", { name: "Allow once" })).toHaveCount(0);
  await expect(runs.first()).toContainText("Waits for you");
  await mira.getByRole("link", { name: "Inbox, 1 waiting" }).click();
  await expect(
    mira.getByRole("list", { name: "Waiting for you", exact: true }).getByRole("listitem"),
  ).toHaveCount(1);

  await card.getByRole("button", { name: "Allow in this routine" }).click();
  await expect(card.getByText(/no longer asks for this from its next run on/u)).toBeVisible();
  await mira.goto(`${workspace}/agents/${cleo}`);
  await threads(mira).getByRole("region", { name: "Routines" }).getByRole("link").click();
  await runNow();
  await expect(runs).toHaveCount(3);
  await expect(runs.first()).toContainText("Done");
  await card.getByRole("button", { name: "Ask again" }).click();
  await expect(card.getByRole("button", { name: "Allow in this routine" })).toBeVisible();
});

test("a deal that someone wins starts a run, and its people see what happened", async ({
  team: { mira, ana, workspace },
}) => {
  const cleo = await newAgent(mira, workspace, "Cleo", "public", "teammate");
  const { id: companyId } = await addCompany(mira, workspace);
  const deal = await addDeal(mira, workspace, { companyId, name: "Portal" });
  await mira.setViewportSize({ width: 1440, height: 900 });
  await mira.goto(`${workspace}/agents/${cleo}`);
  const when = [{ on: "event", event: "deal_won" }];
  await say(mira, save({ name: "Won deals", instruction: "Look at the projects.", when }));
  await expect(mira.getByText("Created routine")).toBeVisible();
  await mira.getByRole("link", { name: "Won deals" }).first().click();
  const routine = panel(mira, 1440);
  await expect(routine.getByText("When a deal is won")).toBeVisible();
  await expect(routine.getByText("No runs yet")).toBeVisible();

  await ana.goto(`${workspace}/sales/deals/${deal.id}`);
  await ana.getByRole("button", { name: "Won", exact: true }).click();
  await ana.getByRole("button", { name: "Mark as won" }).click();
  await expect(ana.getByRole("dialog")).toHaveCount(0);

  // A worker looks every ten seconds, and the panel hears of it without a reload.
  const runs = routine.getByRole("list", { name: "Last runs" }).getByRole("listitem");
  await expect(runs).toHaveText([/won the deal Portal.*Done/u], { timeout: 30_000 });
  await runs.getByRole("link").click();
  await expect(
    mira.getByRole("button", { name: /^Started when .+ won the deal Portal$/u }),
  ).toBeVisible();
  await expect(mira.getByText("Nothing is late.")).toBeVisible();

  await mira.goto(`${workspace}/agents/routines`);
  await mira.getByRole("link", { name: "Won deals" }).click();
  const past = mira.getByRole("list", { name: "Runs" }).getByRole("listitem");
  await expect(past).toHaveText([/won the deal Portal.*Done/u]);
});

test("a run that Runhall missed is one line in the inbox of whoever asked for it", async ({
  team: { mira, ana, workspace },
}) => {
  const cleo = await newAgent(mira, workspace, "Cleo", "public", "teammate");
  await mira.goto(`${workspace}/agents/${cleo}`);
  // Ten days from today, so that no other time came in the last hours.
  const day = ((new Date().getUTCDate() + 9) % 28) + 1;
  const days = { month: [day] };
  const when = [{ on: "time", days, times: { at: ["09:00"] }, timeZone: "UTC" }];
  await say(mira, save({ name: "Report", instruction: "Write the report.", when }));
  await expect(mira.getByText("Created routine")).toBeVisible();
  await runSql(databaseUrl("runhall_test_e2e"), {
    text: `UPDATE routine SET next_at = now() - interval '13 hours' WHERE workspace_id = $1`,
    values: [workspaceIn(workspace)],
  });
  await mira.goto(`${workspace}/inbox`);
  // A worker looks at the clock every ten seconds.
  await mira.getByRole("link", { name: /Missed a run/u }).click({ timeout: 30_000 });
  await expect(mira.getByText(/Runhall was off$/u)).toBeVisible();
  await ana.goto(`${workspace}/inbox`);
  await expect(ana.getByRole("heading", { name: "Inbox" }).first()).toBeVisible();
  await expect(ana.getByText("Missed a run")).toHaveCount(0);

  // There is no chat beside the inbox, so its page opens.
  await mira.getByRole("link", { name: "Open routine" }).click();
  await expect(mira.getByRole("heading", { name: "Report", level: 1 })).toBeVisible();
  await expect(mira.getByRole("list", { name: "Runs" })).toContainText("Missed");
  await expect(mira.getByText(/^Next run /u)).toBeVisible();
  await mira.goBack();
  await mira.getByRole("button", { name: "Mark as read" }).click();
  await expect(mira.getByText("Missed a run")).toHaveCount(0);
  await mira.reload();
  await expect(mira.getByRole("heading", { name: "Inbox" }).first()).toBeVisible();
  await expect(mira.getByText("Missed a run")).toHaveCount(0);
});
