import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import { callApi, heading, pickModel, test, workspaceIn } from "./person.ts";

async function addAgent(page: Page, workspace: string, kind: "private" | "public") {
  const target = { workspaceId: workspaceIn(workspace), agentId: randomUUID() };
  await callApi(page, endpoints.createAgent, target, {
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
  await expect(costs.getByText("This was changed again since")).toBeVisible();
  await costs.getByRole("link", { name: "Versions" }).click();
  await expect(heading(page, "weekly-report")).toBeVisible();
  await expect(page.getByRole("button", { name: "Read version 5" })).toBeVisible();
  await expect(page.getByText(/Restored version 1/u)).toBeVisible();
  await page.getByRole("tab", { name: "Skill", exact: true }).click();
  await expect(page.getByLabel("Instructions")).toHaveValue("All new.");
});

test("lets only an editor take back what a public agent changed about itself", async ({
  team: { mira, ana, workspace },
}) => {
  const agent = await addAgent(mira, workspace, "public");
  await mira.goto(agent);
  await tell(mira, "change_own_settings", {
    name: "Reporter",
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

  await changed(mira).getByRole("button", { name: "Undo" }).click();
  await expect(changed(mira)).toContainText("You undid this.");
  await expect(changed(ana)).toContainText("Mira Klein undid this.");

  await tell(ana, "create_skill", {
    name: "minutes",
    description: "Writes the minutes",
    body: "Short lines.",
    reason: "Ana asked for it",
  });
  await expect(lessons(mira, "Learned: minutes")).toBeVisible();
  await ana.goto(workspace + "/connections/skills");
  const group = ana.getByRole("region", { name: "Learned by agents" });
  await expect(group.getByText("Only Office")).toBeVisible();
  await group.getByRole("link", { name: "minutes" }).click();
  await ana.getByRole("tab", { name: "Agents" }).click();
  await expect(ana.getByRole("switch", { name: "Office" })).toBeDisabled();

  await mira.goto(agent + "/settings");
  await expect(mira.getByRole("option", { name: /^minutes/u })).toBeDisabled();
  const learns = mira.getByRole("switch", { name: "Learns from its work" });
  await expect(learns).toBeChecked();
  await learns.click();
  await expect(learns).not.toBeChecked();
  await mira.reload();
  await expect(learns).not.toBeChecked();
});
