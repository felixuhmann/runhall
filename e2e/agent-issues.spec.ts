import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import { callApi, heading, pickModel, test, workspaceIn } from "./person.ts";

/** An agent that makes the calls a message lists, step by step. */
async function withDesk(page: Page, workspace: string) {
  const workspaceId = workspaceIn(workspace);
  await pickModel(page, workspace, "follows");
  const { default: model } = await callApi(page, endpoints.modelChoices, { workspaceId }, null);
  const agentId = randomUUID();
  await callApi(
    page,
    endpoints.createAgent,
    { workspaceId, agentId },
    {
      name: "Desk",
      face: "🧾",
      instructions: "Look after issues.",
      model,
      skillIds: [],
      access: { kind: "public", reads: [], edits: [] },
    },
  );
  return { workspaceId, agentId, path: `${workspace}/agents/${agentId}` };
}

async function say(page: Page, ...steps: Array<Array<{ name: string; input: object }>>) {
  const box = page.getByRole("textbox", { name: "Message" });
  await box.fill(`Work. Calls: ${JSON.stringify(steps)}`);
  await box.press("Enter");
}

const addLabel = (page: Page, workspaceId: string, name: string) =>
  callApi(page, endpoints.createLabel, { workspaceId }, { id: randomUUID(), name });
const create = (input: object) => ({ name: "create_issue", input });
const change = (input: object) => ({ name: "change_issue", input });
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name });
const steps = (page: Page) => page.getByRole("list", { name: "Steps" });

test("an agent creates, finds and changes an issue, and the issue says who did it and where", async ({
  team: { mira, ana, workspace },
}) => {
  const { workspaceId, path } = await withDesk(mira, workspace);
  await addLabel(mira, workspaceId, "Bank");
  await mira.goto(path);
  await button(mira, "Who sees this thread: Shared").click();
  await mira.getByRole("menuitemradio", { name: /^Only me/u }).click();
  const filter = { priority: ["none"], assignee: ["me", "Ana"] };
  await say(
    mira,
    [create({ title: "Send the invoice", assignee: "Ana Rivera" })],
    [{ name: "find_issues", input: { words: "invoice", ...filter } }],
    [{ name: "read_issue", input: { issue: "1" } }],
    [change({ issue: "1", status: "in_review", addLabels: ["bank"] })],
    [change({ issue: "1", assignee: "Nobody Known", status: "done" })],
  );
  const summary = button(mira, /^Searched once, read 1 issue, created 1 issue,? and changed 1/u);
  await summary.press("Enter");
  const lines = steps(mira);
  await expect(lines).toContainText("Created FOR-1 “Send the invoice”.");
  await expect(lines).toContainText(
    "Searched issues for “invoice” · No priority, Me, Ana · 1 issue",
  );
  await expect(lines).toContainText("Read FOR-1 Send the invoice");
  await expect(lines).toContainText(
    "Changed FOR-1: status To do → In review, labels No label → Bank.",
  );
  await button(mira, /^There is no member called “Nobody Known”/u).press("Enter");
  await expect(lines).toContainText("Nothing was saved.");
  const thread = mira.url();
  await button(mira, /^Searched issues for/u).press("Enter");
  await lines.getByRole("link", { name: "FOR-1 Send the invoice" }).click();

  await expect(heading(mira, "FOR-1")).toBeVisible();
  const address = mira.url();
  const activity = mira.getByText("Desk moved it from To do to In review");
  await expect(activity).toBeVisible();
  await expect(mira.getByText("Desk added the label Bank")).toBeVisible();
  await mira.getByRole("link", { name: "Open thread" }).last().click();
  await expect(mira).toHaveURL(thread);

  // Ana cannot open an Only me thread, so she sees who did it and no way to it.
  await ana.goto(address);
  await expect(ana.getByText("Desk moved it from To do to In review")).toBeVisible();
  await expect(ana.getByRole("link", { name: "Open thread" })).toHaveCount(0);
});

test("an agent answers a comment, tells whom it names and leads to its thread", async ({
  team: { mira, ana, workspace },
}) => {
  const { workspaceId, path } = await withDesk(mira, workspace);
  const { number } = await callApi(
    ana,
    endpoints.createIssue,
    { workspaceId },
    {
      id: randomUUID(),
      title: "Send the invoice",
      body: "",
      status: "todo",
      priority: "none",
      assigneeId: null,
      dueOn: null,
      parent: null,
      labelIds: [],
      assignment: null,
    },
  );
  const asked = randomUUID();
  await callApi(
    ana,
    endpoints.createComment,
    { workspaceId, number: String(number) },
    { id: asked, parentId: null, body: "Is it paid?" },
  );
  await mira.goto(path);
  await say(
    mira,
    [{ name: "find_issues", input: { words: "paid" } }],
    [{ name: "read_issue", input: { issue: "1" } }],
    [
      {
        name: "comment_on_issue",
        input: { issue: "1", text: "**Not yet**, @Ana Rivera. See <issue:1>.", replyTo: asked },
      },
    ],
  );
  await button(mira, /^Searched once, read 1 issue,? and commented on 1 issue/u).press("Enter");
  const lines = steps(mira);
  await button(mira, /^Read FOR-1 Send the invoice/u).press("Enter");
  await expect(lines).toContainText("Is it paid?");
  await button(mira, "Commented on FOR-1 and mentioned Ana Rivera.").press("Enter");
  await lines.getByRole("link", { name: "Open Send the invoice" }).last().click();
  const answer = mira.getByRole("article", { name: "Comment by Desk" });
  await expect(answer).toContainText("Not yet, @Ana Rivera. See FOR-1 Send the invoice.");
  await answer.getByRole("link", { name: "Open thread" }).click();
  await expect(mira.getByRole("textbox", { name: "Message" })).toBeVisible();
  await ana.goto(workspace + "/inbox");
  const news = ana.getByRole("list", { name: "What happened" });
  await expect(news).toContainText("Desk mentioned you");
  await expect(news).toContainText("Not yet, @Ana Rivera. See FOR-1 Send the invoice.");
});

for (const width of [1280, 390]) {
  test(`a card shows what an agent would change on an issue at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    const { workspaceId, agentId, path } = await withDesk(mira, workspace);
    const { id: label } = await addLabel(mira, workspaceId, "Waits for the bank");
    await addLabel(mira, workspaceId, "Paid");
    await callApi(
      mira,
      endpoints.createIssue,
      { workspaceId },
      {
        id: randomUUID(),
        title: "Send the invoice",
        body: "Ask the bank.",
        status: "todo",
        priority: "none",
        assigneeId: null,
        dueOn: null,
        parent: null,
        labelIds: [label],
        assignment: null,
      },
    );
    await callApi(
      mira,
      endpoints.setAgentTool,
      { workspaceId, agentId, tool: "change_issue" },
      { rule: "ask", base: "on" },
    );
    const input = {
      issue: "FOR-1",
      status: "done",
      addLabels: ["Paid"],
      removeLabels: ["Waits for the bank"],
      edits: [{ old: "Ask the bank.", new: "The bank has paid." }],
    };
    await mira.setViewportSize({ width, height: 820 });
    await mira.goto(path);
    await say(mira, [change(input)]);
    const card = mira.getByRole("group", { name: /Desk: Change FOR-1/u });
    await expect(card).toContainText("To do → Done");
    await expect(card).toContainText("Waits for the bank → Paid");
    await expect(card).toContainText("Ask the bank.");
    await expect(card).toContainText("The bank has paid.");
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    // Ana is faster, so what the card shows is no longer so.
    const target = { workspaceId, number: "1" };
    await callApi(ana, endpoints.changeIssue, target, {
      property: "status",
      from: "todo",
      to: "in_progress",
    });
    await card.getByRole("button", { name: "Allow once" }).press("Enter");
    await expect(card).toContainText("What the card named has changed since");
    await say(mira, [change(input)]);
    const next = mira.getByRole("group", { name: /Desk: Change FOR-1/u }).last();
    await expect(next).toContainText("In progress → Done");
    await next.getByRole("button", { name: "Allow once" }).press("Enter");
    await expect(next).toContainText("Done.");
    await expect(callApi(ana, endpoints.issue, target, null)).resolves.toMatchObject({
      status: "done",
      body: "The bank has paid.",
    });
  });
}
