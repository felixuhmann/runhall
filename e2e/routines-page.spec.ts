import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { databaseUrl, runSql } from "../scripts/fresh-database.mjs";
import { newAgent } from "./desk.ts";
import { confirm, test, workspaceIn } from "./person.ts";

const WEEKLY = {
  on: "time",
  days: { week: ["friday"] },
  times: { at: ["16:00"] },
  timeZone: "Europe/Vienna",
};
const calls = (list: Array<object>) => `Calls: ${JSON.stringify(list)}`;
const FLAG = calls([{ name: "flag_result", input: { line: "The figures are ready" } }]);
const ASK = calls([
  { name: "ask_person", input: { questions: [{ question: "Which month?", choices: [] }] } },
]);

const sql = (text: string, values: Array<string>) =>
  runSql(databaseUrl("runhall_test_e2e"), { text, values });

/** Asks the agent for these routines, all of them in one message. */
async function add(
  page: Page,
  path: string,
  routines: Array<{ name: string; instruction?: string; when?: object }>,
) {
  await page.goto(path);
  const list = routines.map(({ name, instruction = "Look.", when = WEEKLY }) => ({
    name: "save_routine",
    input: { name, instruction, when: [when], answersIn: "new_threads" },
  }));
  await page.getByRole("textbox", { name: "Message", exact: true }).fill(calls(list));
  await page.keyboard.press("Enter");
  for (const { name } of routines) {
    await expect(page.getByRole("link", { name, exact: true }).first()).toBeVisible();
  }
}

/** Times that came days ago, one for each outcome. */
async function pass(workspace: string, name: string, outcomes: Array<object>) {
  for (const [index, outcome] of outcomes.entries()) {
    await sql(
      `INSERT INTO routine_run (workspace_id, id, routine_id, due_at, started_by, outcome, ended_at)
      SELECT workspace_id, $3::uuid, id, now() - $4::int * interval '1 day', 'time', $5::jsonb, now()
      FROM routine WHERE workspace_id = $1 AND name = $2`,
      [workspaceIn(workspace), name, randomUUID(), String(index + 2), JSON.stringify(outcome)],
    );
  }
}

const group = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const row = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("link", { name, exact: true }) });
const act = async (page: Page, name: string, action: string) => {
  await page.getByRole("button", { name: `Actions for ${name}` }).click();
  await page.getByRole("menuitem", { name: action }).click();
};

for (const width of [1440, 390]) {
  test(`a team sees every routine and whether it can rely on each, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    test.slow();
    const id = workspaceIn(workspace);
    await mira.setViewportSize({ width, height: 900 });
    await mira.goto(`${workspace}/agents/routines`);
    await expect(mira.getByText("No routines yet")).toBeVisible();
    await expect(mira.getByRole("link", { name: "Choose an agent" })).toBeVisible();

    const cleo = await newAgent(mira, workspace, "Cleo", "public", "teammate");
    const once = { on: "once", at: "2099-01-07T09:00", timeZone: "UTC" };
    await add(mira, `${workspace}/agents/${cleo}`, [
      { name: "Figures", instruction: FLAG },
      { name: "Question", instruction: ASK },
      { name: "Contacts" },
      { name: "Renewals" },
      { name: "Lease", when: once },
    ]);
    await add(mira, `${workspace}/agents/${cleo}?for=me`, [{ name: "Brief" }]);
    await pass(workspace, "Renewals", [{ kind: "failed", reason: "model_failed" }]);
    await sql(
      `UPDATE routine SET state = 'paused', next_at = NULL, paused_because = '"model_failed"',
      state_at = now() WHERE workspace_id = $1 AND name = 'Renewals'`,
      [id],
    );
    await sql(
      `UPDATE routine SET state = 'finished', next_at = NULL WHERE workspace_id = $1 AND name = 'Lease'`,
      [id],
    );

    await ana.setViewportSize({ width: 1440, height: 900 });
    await ana.goto(`${workspace}/agents/routines`);
    await expect(group(ana, "Scheduled").getByRole("listitem")).toHaveCount(3);
    await mira.goto(`${workspace}/agents/routines`);
    await expect(group(mira, "Scheduled").getByRole("listitem")).toHaveCount(4);
    await expect(row(mira, "Brief").getByRole("img", { name: "Only me" })).toBeVisible();
    await expect(row(ana, "Brief")).toHaveCount(0);

    // What one does, the other sees without a reload.
    await row(mira, "Contacts").getByRole("switch").click();
    await expect(group(mira, "Paused")).toContainText("Paused by you");
    await expect(group(ana, "Paused")).toContainText("Paused by Mira Klein");
    await act(ana, "Figures", "Run now");
    await expect(row(mira, "Figures")).toContainText(/Done\s*today, \d\d:\d\d/u);
    await expect(row(mira, "Figures")).toContainText("Fridays at 16:00 · Cleo");
    await expect(row(mira, "Figures")).toContainText(/Next /u);
    await act(mira, "Question", "Run now");
    await expect(row(mira, "Question")).toContainText("Waits for you");
    await expect(row(ana, "Question")).toContainText("Waits for a person");
    await expect(group(mira, "Finished").getByRole("listitem")).toHaveCount(1);
    await expect(row(mira, "Lease")).toContainText("Never ran");
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    // The same trouble is in the inbox of its owner, and reading it here takes it away there.
    await expect(group(mira, "Needs attention")).toContainText("Paused after failures");
    const count = ana
      .getByRole("list")
      .filter({ has: ana.getByRole("link", { name: "All agents" }) })
      .getByRole("listitem")
      .filter({ hasText: /^Routines/u });
    await expect(count).toContainText("1");
    await act(ana, "Renewals", "Mark as read");
    await expect(group(ana, "Needs attention")).toHaveCount(0);
    await expect(count).toHaveText("Routines");
    await expect(group(ana, "Paused").getByRole("listitem")).toHaveCount(2);
    await act(mira, "Renewals", "Try again");
    await expect(group(mira, "Scheduled")).toContainText("Renewals");
    await expect(row(mira, "Renewals")).toContainText("Done");
    await expect(group(mira, "Needs attention")).toHaveCount(0);
  });

  test(`a routine has a page with all its runs, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    test.slow();
    const cleo = await newAgent(mira, workspace, "Cleo", "public", "teammate");
    await mira.setViewportSize({ width, height: 900 });
    await add(mira, `${workspace}/agents/${cleo}`, [{ name: "Figures", instruction: FLAG }]);
    await pass(workspace, "Figures", [
      { kind: "missed", because: "off" },
      { kind: "skipped", reason: null },
      { kind: "expired" },
      { kind: "failed", reason: "model_failed" },
      ...Array.from({ length: 26 }, () => ({ kind: "skipped", reason: null })),
    ]);
    // From the panel beside the chat to its page.
    await mira.getByRole("link", { name: "Figures", exact: true }).first().click();
    await mira.getByRole("link", { name: "Open its page" }).click();
    await expect(mira).toHaveURL(/\/agents\/routines\/[\w-]+$/u);
    await expect(mira.getByRole("heading", { name: "Figures", level: 1 })).toBeVisible();
    await expect(mira.getByText("Everyone with access to Cleo")).toBeVisible();
    const banner = mira.getByRole("status").filter({ hasText: "Missed a run" });
    await expect(banner).toContainText("Runhall was off");
    await banner.getByRole("button", { name: "Mark as read" }).click();
    await expect(banner).toHaveCount(0);

    const runs = mira.getByRole("list", { name: "Runs" }).getByRole("listitem");
    await expect(runs).toHaveCount(25);
    await mira.getByRole("button", { name: "Show older runs" }).click();
    await expect(runs).toHaveCount(30);
    await expect(mira.getByRole("button", { name: "Show older runs" })).toHaveCount(0);
    for (const [index, words] of [
      ["Runhall was off", "Missed"],
      ["The last run still worked", "Skipped"],
      ["Nobody answered before the next run", "Expired"],
      ["The model did not finish its answer.", "Failed"],
    ].entries()) {
      for (const word of words) {
        await expect(runs.nth(index)).toContainText(word);
      }
      await expect(runs.nth(index).getByRole("link")).toHaveCount(0);
    }

    await mira.getByRole("button", { name: "Run now" }).click();
    await expect(runs.first()).toContainText("Done");
    await expect(runs.first()).toContainText("The figures are ready");
    await expect(runs.first()).toContainText("by hand");
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const page = mira.url();
    await runs.first().getByRole("link").click();
    await expect(mira.getByRole("button", { name: "Started by hand" })).toBeVisible();
    // Beside its thread, the panel opens and the thread stays.
    await mira.getByRole("link", { name: "Open routine" }).click();
    await expect(mira).toHaveURL(/\/threads\/[\w-]+\?routine=/u);

    await ana.goto(page);
    await expect(ana.getByText("Mira Klein", { exact: true })).toBeVisible();
    await mira.goto(page);
    await act(mira, "Figures", "Delete");
    await confirm(mira, "Delete routine");
    await expect(mira).toHaveURL(/\/agents\/routines$/u);
    await expect(ana.getByText("This routine is not here")).toBeVisible();
  });
}

/** Moves on with the Tab key until this has the focus, as someone without a mouse does. */
async function tabTo(page: Page, role: "link" | "button" | "switch", name: RegExp) {
  const target = page.getByRole(role, { name }).first();
  await expect(target).toBeVisible();
  for (let presses = 0; presses < 60; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) {
      return;
    }
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
}

test("someone looks after a routine with the keyboard alone", async ({
  solo: { page, workspace },
}) => {
  test.slow();
  const cleo = await newAgent(page, workspace, "Cleo", "public", "teammate");
  await page.setViewportSize({ width: 1440, height: 900 });
  await add(page, `${workspace}/agents/${cleo}`, [{ name: "Figures", instruction: FLAG }]);
  await tabTo(page, "link", /^Routines$/u);
  await page.keyboard.press("Enter");
  await tabTo(page, "switch", /^Figures$/u);
  await page.keyboard.press("Space");
  await expect(group(page, "Paused")).toContainText("Paused by you");
  await tabTo(page, "link", /^Figures$/u);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Figures", level: 1 })).toBeFocused();
  await tabTo(page, "switch", /^Figures$/u);
  await page.keyboard.press("Space");
  await expect(page.getByText("Active", { exact: true })).toBeVisible();
  await tabTo(page, "button", /^Run now$/u);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("list", { name: "Runs" })).toContainText("Done");
  await tabTo(page, "link", /^Today, .+ by hand$/u);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Started by hand" })).toBeVisible();
  await page.goBack();
  await tabTo(page, "button", /^Actions for Figures$/u);
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "Delete" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await tabTo(page, "button", /^Delete routine$/u);
  await page.keyboard.press("Enter");
  await expect(page.getByText("No routines yet")).toBeVisible();
});

test("Run now leaves a paused routine off, and only Try again switches it on", async ({
  solo: { page, workspace },
}) => {
  test.slow();
  const cleo = await newAgent(page, workspace, "Cleo", "public", "teammate");
  await add(page, `${workspace}/agents/${cleo}`, [{ name: "Figures", instruction: FLAG }]);
  await page.goto(`${workspace}/agents/routines`);
  // Its row moves to another group, and the keyboard stays on its switch.
  const control = row(page, "Figures").getByRole("switch");
  for (const [from, to] of [
    ["Scheduled", "Paused"],
    ["Paused", "Scheduled"],
    ["Scheduled", "Paused"],
  ] as const) {
    await tabTo(page, "switch", /^Figures$/u);
    await page.keyboard.press("Space");
    await expect(group(page, to)).toContainText("Figures");
    await expect(group(page, from)).toHaveCount(0);
    await expect(control).toBeFocused();
  }

  await pass(workspace, "Figures", [{ kind: "missed", because: "off" }]);
  await row(page, "Figures").getByRole("link").click();
  const banner = page.getByRole("status").filter({ hasText: "Missed a run" });
  await banner.getByRole("button", { name: "Run now" }).click();
  await expect(page.getByRole("list", { name: "Runs" })).toContainText("Done");
  await expect(page.getByText("Paused by you")).toBeVisible();

  await sql(
    `UPDATE routine SET paused_by = NULL, paused_because = '"model_failed"' WHERE workspace_id = $1`,
    [workspaceIn(workspace)],
  );
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Active", { exact: true })).toBeVisible();
});

test("two routines that answer in one thread show only their own question", async ({
  solo: { page, workspace },
}) => {
  test.slow();
  const cleo = await newAgent(page, workspace, "Cleo", "public", "teammate");
  await page.goto(`${workspace}/agents/${cleo}`);
  const plans = { "Monthly plan": "Which month?", "Quarterly plan": "Which quarter?" };
  const list = Object.entries(plans).map(([name, question]) => ({
    name: "save_routine",
    input: {
      name,
      instruction: ASK.replace("Which month?", question),
      when: [WEEKLY],
      answersIn: "this_thread",
    },
  }));
  await page.getByRole("textbox", { name: "Message", exact: true }).fill(calls(list));
  await page.keyboard.press("Enter");
  for (const name of Object.keys(plans)) {
    await expect(page.getByRole("link", { name, exact: true }).first()).toBeVisible();
  }
  await page.goto(`${workspace}/agents/routines`);
  for (const name of Object.keys(plans)) {
    await act(page, name, "Run now");
    await expect(row(page, name)).toContainText("Waits for you");
  }
  for (const [name, question] of Object.entries(plans)) {
    await row(page, name).getByRole("link").click();
    const banner = page.getByRole("status").filter({ hasText: "1 request waits for you" });
    await expect(banner).toContainText(question);
    await expect(banner).not.toContainText("when the next run starts");
    await banner.getByRole("link", { name: "Open thread" }).click();
    await expect(page.getByRole("group", { name: `Cleo asks: ${question}` })).toBeFocused();
    await page.goto(`${workspace}/agents/routines`);
  }
});
