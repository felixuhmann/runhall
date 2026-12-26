import { expect } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import { callApi, pickModel, test, workspaceIn } from "./person.ts";

for (const width of [1280, 390]) {
  test(`hand over work, write beside it and stop one task at ${width}px`, async ({
    team: { mira, workspace },
  }) => {
    const workspaceId = workspaceIn(workspace);
    await pickModel(mira, workspace, "teammate");
    const { default: model } = await callApi(mira, endpoints.modelChoices, { workspaceId }, null);
    const create = async (name: string) => {
      const agentId = crypto.randomUUID();
      await callApi(
        mira,
        endpoints.createAgent,
        { workspaceId, agentId },
        {
          name,
          face: "📊",
          instructions: "Prepare a report.",
          model,
          access: { kind: "public", reads: [], edits: [] },
        },
      );
      return agentId;
    };
    const lead = await create("Research");
    await create("Finance");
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
    await expect(mira.getByText("Working with 2 agents")).toBeVisible();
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
    await expect(mira.getByText("Worked with 2 agents")).toBeVisible({ timeout: 25_000 });
    await expect(mira.getByText(/I used the reports/u)).toBeVisible();
    await box.fill("@ana");
    await mira.getByRole("option", { name: /Ana Rivera.*Note/u }).click();
    await mira.keyboard.insertText("Ready.");
    await box.press("Enter");
    await expect(mira.getByText(/to Ana Rivera · starts no work/u)).toBeVisible();
    await mira.reload();
    await expect(mira.getByText(/to Ana Rivera · starts no work/u)).toBeVisible();
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}
