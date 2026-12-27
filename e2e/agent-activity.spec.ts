import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import { callApi, holdAnswer, pickModel, test, workspaceIn } from "./person.ts";

const main = (page: Page) => page.getByRole("main");
const state = (page: Page, text: string) => main(page).getByText(text, { exact: true });

/** Two public agents whose model makes the calls that a message names. */
async function withAgents(mira: Page, workspace: string) {
  const workspaceId = workspaceIn(workspace);
  await pickModel(mira, workspace, "teammate");
  const { default: model } = await callApi(mira, endpoints.modelChoices, { workspaceId }, null);
  const create = async (name: string, face: string) => {
    const agentId = crypto.randomUUID();
    await callApi(
      mira,
      endpoints.createAgent,
      { workspaceId, agentId },
      {
        skillIds: [],
        name,
        face,
        instructions: "Prepare a report.",
        model,
        access: { kind: "public", reads: [], edits: [] },
      },
    );
    return agentId;
  };
  return {
    research: await create("Research", "📊"),
    finance: await create("Finance", "🧮"),
    ask: async (agentId: string, question: string) => {
      const conversationId = crypto.randomUUID();
      const target = { workspaceId, conversationId };
      await callApi(mira, endpoints.ask, target, {
        agentId,
        shared: true,
        question,
        skills: [],
        files: [],
      });
      return `${workspace}/agents/${agentId}/threads/${conversationId}`;
    },
  };
}
const calls = (name: string, input: object) => "Calls: " + JSON.stringify([{ name, input }]);
const MONTH = { questions: [{ question: "Which month?", choices: ["May", "June"] }] };

test("the page of an agent says how it is and what it changed, without a reload", async ({
  team: { mira, ana, workspace },
}) => {
  const { research, ask } = await withAgents(mira, workspace);
  await ana.goto(`${workspace}/agents/${research}`);
  await expect(state(ana, "Idle")).toBeVisible();
  await expect(ana.getByRole("heading", { name: "Changed lately" })).toHaveCount(0);

  const long = `Report ${"about costs ".repeat(12)}`.trim();
  await ask(research, calls("write_page", { title: long, body: "Fell.", readers: "everyone" }));
  await expect(main(ana).getByRole("link", { name: long })).toBeVisible();
  await ask(research, calls("ask_person", MONTH));
  await expect(state(ana, "Waiting for a person")).toBeVisible();
  await ana.setViewportSize({ width: 320, height: 640 });
  expect(await ana.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await main(ana).getByRole("link", { name: long }).click();
  await expect(ana.getByRole("textbox", { name: "Text", exact: true })).toHaveText("Fell.");

  await mira.goto(`${workspace}/agents`);
  const row = mira.getByRole("link", { name: /Research/u }).filter({ hasText: "Public" });
  await expect(row).toContainText("Waiting for a person");
  await mira.setViewportSize({ width: 390, height: 820 });
  const [badge, maker] = await Promise.all([
    row.getByText("Waiting for a person").boundingBox(),
    row.getByText("Made by you").boundingBox(),
  ]);
  expect((badge?.x ?? 0) + (badge?.width ?? 0)).toBeLessThanOrEqual(maker?.x ?? 0);
  const work = `Task ${crypto.randomUUID()}`;
  const held = await holdAnswer(work, {});
  await ask(research, work);
  await expect(row).toContainText("Working");
  await held.release();
  await expect(row).toContainText("Waiting for a person");
});

test("an agent answers a question of its task, and the card says so", async ({
  team: { mira, workspace },
}) => {
  const { research, finance, ask } = await withAgents(mira, workspace);
  const task = { title: "Figures", task: calls("ask_person", MONTH), agentId: finance };
  await mira.goto(await ask(research, `${calls("delegate", { tasks: [task] })}\nReply ["June"]`));
  const asked = mira.getByRole("list", { name: "A question came back" });
  await expect(asked).toHaveText("Finance · Figures · asks a question");
  await expect(mira.getByText(/^Answered by Research/u)).toBeVisible();
  await expect(mira.getByRole("list", { name: "Results came back" })).toHaveText(
    "Finance · Figures",
  );
});
