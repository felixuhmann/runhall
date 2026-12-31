import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api, endpoints } from "../packages/shared/src/index.ts";
import { callApi, heading, loseReloads, pickModel, test, workspaceIn } from "./person.ts";

async function addAgent(page: Page, workspace: string, kind: "private" | "public") {
  const target = { workspaceId: workspaceIn(workspace), agentId: randomUUID() };
  await callApi(page, api.agents.create, target, {
    name: "Office",
    face: "📎",
    instructions: "Help the office.",
    model: await pickModel(page, workspace, "learner"),
    skillIds: [],
    access: kind === "public" ? { kind, reads: [], edits: [] } : { kind },
  });
  return `${workspace}/agents/${target.agentId}`;
}

/** The scripted model makes this call. */
async function tell(page: Page, name: string, input: object) {
  const box = page.getByRole("textbox", { name: /^(?:Message|Question)/u });
  await box.fill(`Do: ${JSON.stringify([{ name, input }])}`);
  await page.keyboard.press("Enter");
}

const lessons = (page: Page, name: string) => page.getByRole("region", { name });

test("corrects an agent, sees what it learned, looks at it and takes it back", async ({
  solo: { page, workspace },
}) => {
  await page.goto(await addAgent(page, workspace, "private"));
  await tell(page, "create_skill", {
    name: "weekly-report",
    description: "Writes the weekly report",
    body: "Start with the summary.\nThen the numbers.",
    reason: "You asked for a skill",
  });
  const learned = lessons(page, "Learned: weekly-report");
  await expect(learned).toHaveCount(1);
  await expect(learned).toContainText("You asked for a skill");
  // Without a reload.
  await expect(page.getByRole("button", { name: "Start a skill" })).toBeVisible();

  const correct = (old: string, next: string, reason: string) =>
    tell(page, "change_skill", { name: "weekly-report", old, new: next, reason });
  await correct("Start with the summary.", "Start with the numbers.", "Numbers come first");
  await expect(learned).toHaveCount(2);
  const lesson = learned.filter({ hasText: "Numbers come first" });
  await lesson.getByRole("button", { name: "View" }).click();
  const dialog = page.getByRole("dialog", { name: "Learned: weekly-report" });
  await expect(dialog.getByText("− Start with the summary.")).toBeVisible();
  await expect(dialog.getByText("+ Start with the numbers.")).toBeVisible();
  await page.keyboard.press("Escape");

  await lesson.getByRole("button", { name: "Undo" }).click();
  await expect(lesson.getByText("You undid this.")).toBeVisible();
  await expect(lesson.getByRole("button", { name: "Undo" })).toBeHidden();
  await page.reload();
  await expect(lesson.getByText("You undid this.")).toBeVisible();

  // Someone else changes it before the next Undo.
  await correct("Then the numbers.", "Then the costs.", "Costs too");
  const costs = learned.filter({ hasText: "Costs too" });
  await expect(costs).toBeVisible();
  const workspaceId = workspaceIn(workspace);
  const [skill] = await callApi(page, endpoints.skills, { workspaceId }, null);
  await callApi(
    page,
    endpoints.saveSkill,
    { workspaceId, skillId: skill?.id ?? "" },
    {
      name: "weekly-report",
      description: "Writes the weekly report",
      body: "All new.",
      reason: "",
      base: 4,
      files: [],
    },
  );
  await costs.getByRole("button", { name: "Undo" }).click();
  await expect(costs.getByText("Undo would overwrite later changes.")).toBeVisible();
  await costs.getByRole("link", { name: "Versions" }).click();
  await expect(heading(page, "weekly-report")).toBeVisible();
  await expect(page.getByRole("button", { name: "Read version 5" })).toBeVisible();
  await expect(page.getByText(/Restored version 1/u)).toBeVisible();
  await page.getByRole("tab", { name: "Skill", exact: true }).click();
  await expect(page.getByLabel("Instructions")).toHaveValue("All new.");
});

test("shows that something was taken back when nothing loads after it", async ({
  solo: { page, workspace },
}) => {
  await page.goto(await addAgent(page, workspace, "private"));
  await tell(page, "create_skill", {
    name: "weekly-report",
    description: "Writes the weekly report",
    body: "Start with the summary.",
    reason: "You asked for a skill",
  });
  const lesson = lessons(page, "Learned: weekly-report");
  await expect(lesson).toBeVisible();
  // Without the stream of the thread, only the answer can say it.
  await loseReloads(page, "**/conversations/*/stream");
  await page.reload();
  await expect(lesson).toBeVisible();
  await loseReloads(page, "**/conversations/**");
  await lesson.getByRole("button", { name: "Undo" }).click();
  await expect(lesson.getByText("You undid this.")).toBeVisible();
});

test("lets only an editor take back what a public agent changed about itself", async ({
  team: { mira, ana, workspace },
}) => {
  const agent = await addAgent(mira, workspace, "public");
  await mira.goto(agent);
  await tell(mira, "change_own_settings", {
    name: { old: "Office", new: "Reporter" },
    instructions: [{ old: "Help the office.", new: "Write reports." }],
    reason: "Mira wants reports",
  });
  const changed = (page: Page) => lessons(page, "Changed its own settings");
  await expect(changed(mira)).toContainText("Mira wants reports");
  await expect(mira.getByRole("link", { name: "Reporter" }).first()).toBeVisible();
  await ana.goto(new URL(mira.url()).pathname);
  await expect(changed(ana)).toContainText("Mira wants reports");
  await expect(changed(ana).getByRole("button", { name: "Undo" })).toBeHidden();
  await changed(ana).getByRole("button", { name: "View" }).click();
  await expect(ana.getByText("+ Write reports.")).toBeVisible();
  await ana.keyboard.press("Escape");

  const box = ana.getByRole("textbox", { name: "Message" });
  await box.fill("Half a sentence");
  await changed(mira).getByRole("button", { name: "Undo" }).click();
  await expect(changed(mira)).toContainText("You undid this.");
  await expect(changed(ana)).toContainText("Mira Klein undid this.");
  // The name on her screen changes while she writes, and the keyboard stays where it is.
  await expect(heading(ana, "Office")).toBeVisible();
  await expect(box).toBeFocused();

  await tell(ana, "create_skill", {
    name: "minutes",
    description: "Writes the minutes",
    body: "Short lines.",
    reason: "Ana asked for it",
  });
  await expect(lessons(mira, "Learned: minutes")).toBeVisible();
  await ana.goto(workspace + "/connections/skills");
  const group = ana.getByRole("region", { name: "For one agent" });
  await expect(group.getByText("Only for Office")).toBeVisible();
  await group.getByRole("link", { name: "minutes" }).click();
  await ana.getByRole("tab", { name: "Agents" }).click();
  await expect(ana.getByRole("switch", { name: "Office" })).toBeDisabled();

  await mira.goto(agent + "/settings");
  await expect(mira.getByRole("option", { name: /^minutes/u })).toBeDisabled();
  const learns = mira.getByRole("switch", { name: "Learns from its work" });
  await expect(learns).toBeChecked();
  const saved = mira.waitForResponse((response) => response.url().endsWith("/learns"));
  await learns.click();
  expect((await saved).ok()).toBe(true);
  await mira.reload();
  await expect(learns).not.toBeChecked();
});

test("asks first when an editor wants that, and then writes what the card shows", async ({
  solo: { page, workspace },
}) => {
  const agent = await addAgent(page, workspace, "private");
  await page.goto(agent + "/settings");
  await page.getByRole("tab", { name: "Tools" }).click();
  for (const name of ["Create skills", "Change its own settings"]) {
    await page.getByRole("combobox", { name }).click();
    await page.getByRole("option", { name: /^Ask/u }).click();
    await expect(page.getByRole("combobox", { name })).toContainText("Ask");
    // The list fades out, and the next one opens beside it.
    await expect(page.getByRole("listbox")).toBeHidden();
  }
  await page.goto(agent);
  await tell(page, "create_skill", {
    name: "minutes",
    description: "Writes the minutes",
    body: "Short lines.",
    reason: "You asked for a skill",
  });
  const card = page.getByRole("group", { name: "Office: Save the skill “minutes”" });
  await expect(card.getByText("Short lines.")).toBeVisible();
  await expect(card.getByText(/^Only /u)).toBeVisible();
  await expect(lessons(page, "Learned: minutes")).toBeHidden();
  await card.getByRole("button", { name: "Allow once" }).click();
  await expect(lessons(page, "Learned: minutes")).toBeVisible();

  await tell(page, "change_own_settings", {
    name: { old: "Office", new: "Reporter" },
    instructions: [{ old: "Help the office.", new: "Write reports." }],
    reason: "You want reports",
  });
  const own = page.getByRole("group", { name: "Office: Change its own settings" });
  await expect(own.getByRole("list", { name: "Instructions" })).toContainText("Write reports.");
  await own.getByRole("button", { name: "Allow once" }).click();
  await expect(lessons(page, "Changed its own settings")).toBeVisible();
  await expect(page.getByRole("link", { name: "Reporter" }).first()).toBeVisible();
});

test("asks in an Only me thread of a public agent, and names who can read it", async ({
  solo: { page, workspace },
}) => {
  const agent = await addAgent(page, workspace, "public");
  await page.goto(agent);
  await page.getByRole("button", { name: "Who sees this thread: Shared" }).click();
  await page.getByRole("menuitemradio", { name: /^Only me/u }).click();
  await tell(page, "create_skill", {
    name: "minutes",
    description: "Writes the minutes",
    body: "Short lines.",
    reason: "You asked for a skill",
  });
  const card = page.getByRole("group", { name: "Office: Save the skill “minutes”" });
  await expect(card.getByText("Everyone who can use Office")).toBeVisible();
  await expect(card.getByRole("button", { name: "Allow once" })).toBeEnabled();
  await expect(card.getByRole("button", { name: "More" })).toBeHidden();
  await card.getByRole("button", { name: "Allow once" }).click();
  await expect(lessons(page, "Learned: minutes")).toBeVisible();
});

test("shows what a private agent learned when it looked back, without a reload", async ({
  solo: { page, workspace },
}) => {
  await page.goto(await addAgent(page, workspace, "private"));
  const skill = {
    name: "create_skill",
    input: { name: "figures", description: "Adds figures", body: "Go.", reason: "Comes up again" },
  };
  // Each one different, because an agent that repeats itself is told so.
  const work = Array.from({ length: 10 }, (_, index) => ({
    name: "search_pages",
    input: { query: `figures ${index}` },
  }));
  const box = page.getByRole("textbox", { name: /^(?:Message|Question)/u });
  await box.fill(`Do: ${JSON.stringify(work)}\nLater: ${JSON.stringify([skill])}`);
  await page.keyboard.press("Enter");
  // The agent waits for half a minute, because the person may go on writing.
  await expect(lessons(page, "Learned: figures")).toBeVisible({ timeout: 75_000 });
});
