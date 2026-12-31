import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api, endpoints } from "../packages/shared/src/index.ts";
import type { PickedModel } from "../packages/shared/src/index.ts";
import { callApi, holdAnswer, newMark, pickModel, test, workspaceIn } from "./person.ts";

async function prepare(page: Page, workspace: string) {
  const workspaceId = workspaceIn(workspace);
  const model = await pickModel(page, workspace, "teammate");
  const create = async (name: string, picked: PickedModel | null = model) => {
    const agentId = crypto.randomUUID();
    await callApi(
      page,
      endpoints.createAgent,
      { workspaceId, agentId },
      {
        skillIds: [],
        name,
        face: "📊",
        instructions: "Prepare a report.",
        model: picked,
        access: { kind: "public", reads: [], edits: [] },
      },
    );
    return agentId;
  };
  return { workspaceId, connectionId: model.connectionId, create };
}

for (const width of [1280, 390]) {
  test(`hand over work, write beside it and stop one task at ${width}px`, async ({
    team: { mira, workspace },
  }) => {
    const { create } = await prepare(mira, workspace);
    const name = `Research ${newMark()}`;
    const lead = await create(name);
    await create("Finance");
    const held = [await holdAnswer(name, { to: "task" }), await holdAnswer(name, { to: "task" })];
    await mira.setViewportSize({ width, height: 820 });
    await mira.goto(workspace + "/agents/" + lead);
    const box = mira.getByRole("textbox", { name: "Message" });
    await box.fill("@fin");
    await expect(mira.getByRole("option", { name: /Finance.*Hand over/u })).toBeVisible();
    await box.press("ArrowDown");
    await box.press("Enter");
    await expect(box).toHaveValue("@Finance ");
    await mira.keyboard.insertText("Prepare the May report");
    await box.press("Enter");
    await expect(mira.getByText("Working on 2 tasks")).toBeVisible({ timeout: 20_000 });
    const row = mira.getByRole("button", { name: /Finance.*Check the figures/u });
    await row.press("Enter");
    const side = mira.getByRole("dialog");
    await expect(side.getByText(/Task from Research/u)).toBeVisible();
    await side.getByLabel("Message").fill("Include Europe.");
    await side.getByLabel("Message").press("Enter");
    await expect(side.getByText("Include Europe.")).toBeVisible();
    await mira.keyboard.press("Escape");
    await expect(side).toHaveCount(0);
    await mira.getByRole("button", { name: "Stop Write the outline" }).click();
    await expect(mira.getByRole("button", { name: /Write the outline.*Stopped/u })).toBeVisible();
    await row.click();
    await expect(side.getByText("Include Europe.")).toBeVisible();
    await side.getByRole("button", { name: "Close" }).click();
    await Promise.all(held.map(({ release }) => release()));
    await expect(mira.getByText("Worked on 2 tasks")).toBeVisible({ timeout: 25_000 });
    await expect(mira.getByText(/I used the reports/u)).toBeVisible();
    await box.fill("@ana");
    await mira.getByRole("option", { name: /Ana Rivera.*Note/u }).click();
    await mira.keyboard.insertText("Ready.");
    await box.press("Enter");
    await expect(mira.getByText(/to Ana Rivera · starts no work/u)).toBeVisible();
    await mira.reload();
    await expect(mira.getByText(/to Ana Rivera · starts no work/u)).toBeVisible();
    // A pasted name opens the list too, and the composer says who was picked before anything is sent.
    await box.fill("@Ana Rivera Thanks.");
    await expect(mira.getByRole("option", { name: /Ana Rivera.*Note/u })).toBeVisible();
    await box.press("Enter");
    await expect(box).toHaveValue("@Ana Rivera Thanks.");
    await expect(mira.getByText("A note to Ana Rivera. It starts no work.")).toBeVisible();
    await box.press("Enter");
    await expect(mira.getByText(/to Ana Rivera · starts no work/u)).toHaveCount(2);
    // The buttons beside the name of the agent leave room for all of it.
    const hidden = await mira
      .getByRole("heading", { level: 1 })
      .evaluate((it) => it.scrollWidth - it.clientWidth);
    expect(hidden).toBe(0);
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

const task = (text: string, agentId?: string, title = text.slice(0, 20)) => ({
  title,
  task: text,
  agentId,
});
/** The scripted agent makes these calls, whatever else the message says. */
const calls = (...tasks: Array<Array<ReturnType<typeof task>>>) =>
  "Calls: " + JSON.stringify(tasks.map((it) => ({ name: "delegate", input: { tasks: it } })));

async function tell(page: Page, words: string) {
  const box = page.getByRole("textbox", { name: "Message" }).last();
  await box.fill(words);
  await box.press("Enter");
}

test("a task paused two levels down is named and continued from its row, and the results show", async ({
  team: { mira, ana, workspace },
}) => {
  const { workspaceId, connectionId, create } = await prepare(mira, workspace);
  const lead = await create("Research");
  const middle = await create("Middle");
  const legal = await create("Legal");
  const finance = crypto.randomUUID();
  await callApi(
    mira,
    endpoints.saveReadRole,
    { workspaceId, roleId: finance },
    { name: "Finance", unrestricted: false, memberIds: [] },
  );

  await mira.goto(`${workspace}/agents/${lead}`);
  const nested = calls([task("Pause here", legal)]);
  await tell(mira, calls([task(nested, middle, "Ask Legal")]));
  const row = mira
    .getByRole("listitem")
    .filter({ hasText: "Middle · Ask Legal", has: mira.getByRole("button") });
  await expect(row).toContainText("Legal is paused. The model did not finish its answer.", {
    timeout: 20_000,
  });
  await mira.waitForURL(/\/threads\/[^/]+$/u);

  // Ana reads the thread that handed over, and no longer the one that is paused.
  await callApi(
    mira,
    endpoints.setAgentRoles,
    { workspaceId, agentId: middle },
    { reads: [finance], edits: [], base: { reads: [], edits: [] } },
  );
  await ana.goto(new URL(mira.url()).pathname);
  const hers = ana
    .getByRole("listitem")
    .filter({ hasText: "Middle · Ask Legal", has: ana.getByRole("button") });
  await expect(hers).toContainText("Legal is paused");
  await expect(hers.getByRole("button", { name: /Middle · Ask Legal/u })).toBeDisabled();
  await expect(hers).toContainText("You cannot open it");
  await callApi(
    mira,
    api.models.setBudget,
    { workspaceId, connectionId },
    { budget: { unit: "usd", amount: 0.0001 } },
  );
  await hers.getByRole("button", { name: "Continue Ask Legal" }).press("Enter");
  await expect(hers).toContainText("Scripted has used its budget");
  await expect(hers).toContainText("Ask someone who can open the thread with Legal");
  await expect(hers.getByRole("button", { name: /^Pick another model/u })).toHaveCount(0);
  await callApi(mira, api.models.setBudget, { workspaceId, connectionId }, { budget: null });
  await hers.getByRole("button", { name: "Continue Ask Legal" }).press("Enter");

  const back = mira.getByRole("list", { name: "Results came back" });
  await expect(back.getByRole("listitem")).toHaveText(["Middle · Ask Legal"], { timeout: 25_000 });
  await expect(row).toContainText("Done");
  await expect(row.getByRole("button", { name: /^(Stop|Continue) /u })).toHaveCount(0);
  await expect(mira.getByText(/^I used the reports/u)).toBeVisible();
});

test("Continue opens the model picker in the paused thread or tells a teammate who can help", async ({
  team: { mira, ana, workspace },
}) => {
  const { workspaceId, create } = await prepare(mira, workspace);
  const lead = await create("Research");
  const middle = await create("Middle");
  const legal = await create("Legal", null);
  await mira.goto(`${workspace}/agents/${lead}`);
  const nested = calls([task("Review terms", legal)]);
  await tell(mira, calls([task(nested, middle, "Ask Legal"), task("Overview")]));
  const resume = { name: "Continue Ask Legal" };
  await expect(mira.getByRole("button", resume)).toBeVisible({ timeout: 20_000 });
  await expect(mira.getByRole("list", { name: "Results came back" })).toContainText(
    "Middle · Ask Legal · Paused",
    { timeout: 20_000 },
  );
  const roleId = crypto.randomUUID();
  await callApi(
    mira,
    endpoints.saveReadRole,
    { workspaceId, roleId },
    { name: "Finance", unrestricted: false, memberIds: [] },
  );
  await callApi(
    mira,
    endpoints.setAgentRoles,
    { workspaceId, agentId: middle },
    { reads: [roleId], edits: [], base: { reads: [], edits: [] } },
  );
  await ana.goto(new URL(mira.url()).pathname);
  await expect(ana.getByText(/Ask someone who can open the thread with Legal/u)).toBeVisible();
  await expect(ana.getByRole("button", resume)).toHaveCount(0);
  await expect(ana.getByRole("dialog")).toHaveCount(0);

  await mira.getByRole("button", resume).click();
  const sheet = mira.getByRole("dialog");
  await expect(sheet.getByText("Legal · Review terms")).toBeVisible();
  await expect(sheet.getByText("Task from Middle")).toBeVisible();
  await sheet.getByRole("button", { name: "Pick a model" }).click();
  await mira.getByRole("option", { name: /teammate/u }).click();
  await sheet.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(sheet.getByText("Continued.")).toBeVisible({ timeout: 20_000 });
  await mira.keyboard.press("Escape");
  await expect(mira.getByRole("button", { name: /Middle.*Ask Legal.*Done/u })).toBeVisible({
    timeout: 20_000,
  });
});

test("a task whose provider has used its budget goes on with another model from its row", async ({
  solo: { page, workspace },
}) => {
  const local = await pickModel(page, workspace, "teammate", "Local");
  const { workspaceId, connectionId, create } = await prepare(page, workspace);
  const lead = await create("Research", local);
  const legal = await create("Legal");
  await callApi(
    page,
    api.models.setBudget,
    { workspaceId, connectionId },
    { budget: { unit: "usd", amount: 0.0001 } },
  );
  // The first request of the task uses it up, and the second one finds nothing left.
  const nested = calls([task("Overview", lead, "Overview")]);
  await page.goto(`${workspace}/agents/${lead}`);
  await tell(page, calls([task(nested, legal, "Ask Legal")]));
  const row = page
    .getByRole("listitem")
    .filter({ hasText: "Legal · Ask Legal", has: page.getByRole("button") });
  await expect(row).toContainText("Paused. Scripted has used its budget for this month.", {
    timeout: 20_000,
  });
  const pick = row.getByRole("button", { name: "Pick another model" });
  await expect(pick).toBeVisible();
  await row.getByRole("button", { name: "Continue Ask Legal" }).press("Enter");
  await expect(row.getByRole("alert")).toHaveText(
    "Still paused. Try again next month or with another model.",
  );
  await expect(row.getByText(/has used its budget/u)).toHaveCount(1);
  await pick.press("Enter");
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Model: teammate · Scripted" }).click();
  await page.getByRole("option", { name: /^Local/u }).click();
  await page.getByRole("option", { name: /^teammate/u }).click();
  await sheet.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(sheet.getByText("teammate · Local")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(row).toContainText("Done", { timeout: 25_000 });
});

const rowOf = (page: Page) =>
  page.getByRole("listitem").filter({ hasText: "Middle · Assess", has: page.getByRole("button") });

test("a task paused for the budget of a person says so on its row and offers no other model", async ({
  solo: { page, workspace },
}) => {
  const steps = await pickModel(page, workspace, "steps-2", "Local");
  const { workspaceId, create } = await prepare(page, workspace);
  const [lead, legal] = [await create("Research"), await create("Legal", steps)];
  const { members } = await callApi(page, endpoints.people, { workspaceId }, null);
  const mine = { workspaceId, userId: members[0]?.userId ?? "" };
  const allow = (amount: number) =>
    callApi(page, api.spending.setPersonBudget, mine, { budget: { unit: "usd", amount } });
  // Three requests use it up, and the task alone needs three.
  await allow(0.0003);
  await page.goto(`${workspace}/agents/${lead}`);
  await tell(page, calls([task(newMark(), legal, "Ask Legal")]));
  const row = page
    .getByRole("listitem")
    .filter({ hasText: "Legal · Ask Legal", has: page.getByRole("button") });
  const why = "Mira Klein has used their budget for this week. Ask the owner or an admin";
  await expect(row).toContainText("Paused. " + why, { timeout: 20_000 });
  await expect(row.getByRole("button", { name: /^Pick another model/u })).toHaveCount(0);
  await row.getByRole("button", { name: "Continue Ask Legal" }).press("Enter");
  await expect(row.getByRole("alert")).toContainText(why);
  await expect(row.getByRole("button", { name: /^Pick another model/u })).toHaveCount(0);
  await allow(5);
  await row.getByRole("button", { name: "Continue Ask Legal" }).press("Enter");
  await expect(row).toContainText("Done", { timeout: 25_000 });
});

test("a refused Continue leads to the task it is about, also beside another paused one", async ({
  team: { mira, ana, workspace },
}) => {
  const local = await pickModel(mira, workspace, "teammate", "Local");
  const { workspaceId, connectionId, create } = await prepare(mira, workspace);
  const lead = await create("Research", local);
  const middle = await create("Middle", local);
  const legal = await create("Legal", local);
  const finance = await create("Finance");
  await mira.goto(`${workspace}/agents/${finance}`);
  await tell(mira, "Continue.");
  await expect(mira.getByText("Continued.", { exact: true })).toBeVisible();
  await callApi(
    mira,
    api.models.setBudget,
    { workspaceId, connectionId },
    { budget: { unit: "usd", amount: 0.0001 } },
  );
  const roleId = crypto.randomUUID();
  await callApi(
    mira,
    endpoints.saveReadRole,
    { workspaceId, roleId },
    { name: "Finance", unrestricted: false, memberIds: [] },
  );
  const nested = calls([task("Pause here", legal, "First")], [task("Add up", finance, "Second")]);
  await mira.goto(`${workspace}/agents/${lead}`);
  await tell(mira, calls([task(nested, middle, "Assess")]));
  const row = rowOf(mira);
  await expect(row).toContainText("Legal is paused. The model did not finish its answer.", {
    timeout: 25_000,
  });
  await expect(row.getByRole("button", { name: "Pick another model" })).toHaveCount(0);

  // Ana can open the task of Middle and the one of Legal, but not the one that needs a model.
  await callApi(
    mira,
    endpoints.setAgentRoles,
    { workspaceId, agentId: finance },
    { reads: [roleId], edits: [], base: { reads: [], edits: [] } },
  );
  await ana.goto(new URL(mira.url()).pathname);
  await rowOf(ana).getByRole("button", { name: "Continue Assess" }).press("Enter");
  await expect(rowOf(ana)).toContainText("Scripted has used its budget");
  await rowOf(ana).getByRole("button", { name: "Pick another model" }).press("Enter");
  await expect(rowOf(ana)).toContainText("Ask someone who can open the thread with Finance");
  await expect(ana.getByRole("dialog")).toHaveCount(0);

  await row.getByRole("button", { name: "Continue Assess" }).press("Enter");
  await expect(row).toContainText("Scripted has used its budget");
  await row.getByRole("button", { name: "Pick another model" }).press("Enter");
  const sheet = mira.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Finance · Second" })).toBeVisible();
  await expect(sheet.getByText("Task from Middle")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Model: teammate · Scripted" })).toBeVisible();
});

test("twenty rows with long names fit a phone, and a row whose agent was deleted says so", async ({
  solo: { page, workspace },
}) => {
  const { workspaceId, create } = await prepare(page, workspace);
  const lead = await create("Research");
  const long = await create("W".repeat(40));
  const gone = await create("Temp");
  await page.setViewportSize({ width: 390, height: 820 });

  await page.goto(`${workspace}/agents/${lead}`);
  const words = crypto.randomUUID();
  const held = await holdAnswer(words, { to: "task" });
  const ten = (from: number) =>
    Array.from({ length: 10 }, (_, index) =>
      task(`Wait 300 ${words}`, long, `Part ${from + index} ` + "of the long report ".repeat(9)),
    );
  await tell(page, calls(ten(1), ten(11)));
  await expect(page.getByText("Working on 20 tasks")).toBeVisible({ timeout: 20_000 });
  await held.release();
  await expect(page.getByText("Worked on 20 tasks")).toBeVisible({ timeout: 30_000 });
  const back = page.getByRole("list", { name: "Results came back" });
  await expect(back.getByRole("listitem")).toHaveCount(20);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await page.getByRole("button", { name: "Threads" }).click();
  await page.getByRole("link", { name: "New message" }).click();
  await tell(page, calls([task("Wait forever", gone, "Soon gone")]));
  const row = page
    .getByRole("listitem")
    .filter({ hasText: "Temp · Soon gone", has: page.getByRole("button") });
  await expect(row.getByRole("button", { name: "Stop Soon gone" })).toBeVisible({
    timeout: 20_000,
  });
  await callApi(page, endpoints.deleteAgent, { workspaceId, agentId: gone }, null);
  await expect(row).toContainText("Agent deleted", { timeout: 15_000 });
  await expect(row.getByRole("button", { name: /Soon gone/u })).toBeDisabled();
  await expect(row).not.toContainText("You cannot open it");
  await expect(
    page.getByRole("list", { name: "Results came back" }).getByRole("listitem"),
  ).toHaveText(["Temp · Soon gone · stopped"], { timeout: 15_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
