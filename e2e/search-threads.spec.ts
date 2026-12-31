import { expect } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import { callApi, pickModel, test, workspaceIn } from "./person.ts";

for (const width of [1280, 390]) {
  test(`find a thread and a task by their words with the keyboard at ${width}px`, async ({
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
          skillIds: [],
          access: { kind: "public", reads: [], edits: [] },
        },
      );
      return agentId;
    };
    const research = await create("Research");
    const finance = await create("Finance");
    await mira.setViewportSize({ width, height: 820 });
    await mira.goto(`${workspace}/agents/${finance}`);
    const box = mira.getByRole("textbox", { name: "Message" });
    await box.fill("Task about the Lumo callipers");
    await box.press("Enter");
    await expect(mira.getByText("The task is done.")).toBeVisible();
    const address = mira.url();
    const threadId = address.split("/").at(-1);

    // Research hands over a task, writes into the thread of Finance and starts another one.
    await mira.goto(`${workspace}/agents/${research}`);
    const tools = [
      {
        name: "delegate",
        input: { tasks: [{ agentId: finance, title: "Check the axles", task: "Task Wait 0" }] },
      },
      { name: "message_thread", input: { threadId, text: "Lumo sent new ones.", wake: false } },
    ];
    await box.fill("Calls: " + JSON.stringify(tools));
    await box.press("Enter");
    await expect(mira.getByText(/I used the reports/u)).toBeVisible({ timeout: 20_000 });
    const wrote = mira.getByRole("button", { name: /Wrote to “Task about the Lumo callipers”/u });
    await mira.getByRole("button", { name: /^Wrote to 1 thread/u }).press("Enter");
    await wrote.press("Enter");
    await expect(mira.getByRole("link", { name: "Open the thread" })).toBeVisible();
    await expect(mira.getByText("Left as a note. Nothing starts.")).toBeVisible();

    await mira.keyboard.press("ControlOrMeta+k");
    const search = mira.getByPlaceholder(
      "Search pages, issues, projects, sales, routines and threads, or go to…",
    );
    await expect(search).toBeFocused();
    await mira.keyboard.type("axle");
    await expect(
      mira.getByRole("option", { name: /Check the axles.*Finance.*Task/u }),
    ).toBeVisible();
    // The question of Research has the same words, and the tools it named.
    await search.fill("new ones -delegate");
    const option = mira.getByRole("option", { name: /Task about the Lumo callipers.*Finance/u });
    await expect(option.locator("mark").first()).toBeVisible();
    await expect(option).toHaveAttribute("aria-selected", "true");
    await mira.keyboard.press("Enter");
    await expect(mira).toHaveURL(address);
    await expect(mira.getByText("Research, working for Mira Klein · starts no work")).toBeVisible();
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}
