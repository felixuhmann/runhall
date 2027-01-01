import { expect } from "@playwright/test";
import type { Locator, Page, Route } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import type { ToolRule } from "../packages/shared/src/index.ts";
import { callApi, loseAnswer, pickModel, test, workspaceIn } from "./person.ts";

/** A public agent whose model makes the calls that a message names. */
async function research(
  mira: Page,
  workspace: string,
  rule: ToolRule = "ask",
  tool = "delegate",
  reads: Array<string> = [],
) {
  const workspaceId = workspaceIn(workspace);
  await pickModel(mira, workspace, "teammate");
  const { default: model } = await callApi(mira, api.models.listChoices, { workspaceId }, null);
  const agentId = crypto.randomUUID();
  const access = { kind: "public" as const, reads, edits: [] };
  const agent = {
    name: "Research",
    face: "📊",
    skillIds: [],
    instructions: "Prepare a report.",
    model,
    access,
  };
  await callApi(mira, api.agents.create, { workspaceId, agentId }, agent);
  if (rule !== "on") {
    const target = { workspaceId, agentId, tool };
    await callApi(mira, api.agentTools.set, target, { rule, base: "on" });
  }
  return { agentId, path: `${workspace}/agents/${agentId}` };
}

const calls = (name: string, input: object) => "Calls: " + JSON.stringify([{ name, input }]);
const handOver = (task: string) => calls("delegate", { tasks: [{ title: "Check", task }] });
const askPerson = (...questions: Array<{ question: string; choices: Array<string> }>) =>
  calls("ask_person", { questions });

async function write(page: Page, text: string) {
  const box = page.getByRole("textbox", { name: "Message" });
  await box.fill(text);
  await box.press("Enter");
}
const approval = (page: Page | Locator) =>
  page.getByRole("group", { name: "Research: Hand over a task" });
const question = (page: Page) => page.getByRole("group", { name: "Research asks: Which month?" });

test("questions are answered with a key, a click and own words", async ({
  team: { mira, workspace },
}) => {
  const { path } = await research(mira, workspace, "on");
  await mira.goto(path);
  await write(mira, askPerson({ question: "Which month?", choices: ["May", "June"] }));
  await expect(mira.getByText("1 request is waiting")).toBeVisible();
  await expect(mira.getByRole("navigation", { name: "Threads" })).toContainText("Waiting");
  const card = question(mira);
  // Digits are text in the composer, and choices only inside the card.
  await mira.getByRole("textbox", { name: "Message" }).press("2");
  await expect(card.getByRole("button", { name: "June" })).toBeVisible();
  await mira.getByRole("textbox", { name: "Message" }).fill("");
  await mira.getByRole("button", { name: "Show", exact: true }).press("Enter");
  await expect(card).toBeFocused();
  await mira.keyboard.press("Tab");
  await mira.keyboard.press("2");
  await expect(card.getByText(/Answered by Mira Klein/u)).toBeVisible();
  await expect(card.getByText("June")).toBeVisible();
  await expect(mira.getByText(/I used your answers/u)).toBeVisible();
  await expect(mira.getByText("1 request is waiting")).toHaveCount(0);

  await write(
    mira,
    askPerson(
      { question: "For whom?", choices: ["The board", "The team"] },
      { question: "What should it leave out?", choices: [] },
    ),
  );
  const second = mira.getByRole("group", { name: "Research asks: 2 questions" });
  await second.getByRole("button", { name: "The board" }).click();
  await expect(second.getByText("Question 2 of 2")).toBeVisible();
  const own = second.getByRole("textbox", { name: "Your answer" });
  await own.fill("Salaries, 2 of them");
  await second.getByRole("button", { name: "Back" }).click();
  await expect(second.getByRole("button", { name: "The board", pressed: true })).toBeVisible();
  // What someone wrote is still there after they looked at something else.
  await mira.getByRole("link", { name: "Settings" }).first().click();
  await mira.goBack();
  await second.getByRole("button", { name: "Next" }).click();
  await expect(own).toHaveValue("Salaries, 2 of them");
  await loseAnswer(mira, "**/requests/*");
  await second.getByRole("button", { name: "Send answers" }).click();
  await expect(second.getByText(/Answered by Mira Klein/u)).toBeVisible();
  await mira.reload();
  await expect(second.getByText("Salaries, 2 of them")).toBeVisible();
  await expect(mira.getByText(/For whom\?.*The board/su).last()).toBeVisible();
});

test("a call waits for permission, and the first of two people decides", async ({
  team: { mira, ana, workspace },
}) => {
  const { path } = await research(mira, workspace);
  await mira.goto(path);
  await write(mira, handOver("Compare May with April."));
  const mine = approval(mira);
  await expect(mine.getByText("Compare May with April.")).toBeVisible();
  await ana.goto(new URL(mira.url()).pathname);
  const hers = approval(ana);
  await hers.getByRole("button", { name: "Don’t allow" }).click();
  await hers.getByRole("textbox", { name: "Reason" }).fill("April is not final.");
  await mine.getByRole("button", { name: "Allow once" }).click();
  await expect(mine.getByText(/Allowed once by Mira Klein/u)).toBeVisible();
  await expect(hers.getByText(/Allowed once by Mira Klein/u)).toBeVisible();
  await expect(hers.getByRole("alert")).toContainText(
    "Mira Klein decided first. This was not sent:",
  );
  await expect(hers.getByRole("alert")).toContainText("April is not final.");
  await hers.getByRole("button", { name: "Got it" }).click();
  await expect(hers.getByRole("alert")).toHaveCount(0);
  await expect(mira.getByText(/the work you handed/u)).toBeVisible();

  await write(ana, handOver("Compare June with May."));
  await expect(hers).toHaveCount(2);
  await hers.last().getByRole("button", { name: "Don’t allow" }).click();
  await hers.last().getByRole("textbox", { name: "Reason" }).fill("June is not final.");
  await hers.last().getByRole("button", { name: "Don’t allow" }).click();
  await expect(hers.last().getByText(/Not allowed by Ana Rivera/u)).toBeVisible();
  await expect(mine.last().getByText("June is not final.")).toBeVisible();
  await mira.reload();
  await expect(mine.last().getByText(/Not allowed by Ana Rivera/u)).toBeVisible();
  await expect(mine.last().getByText("Compare June with May.")).toHaveCount(0);
  await mine.last().getByRole("button", { name: "Details" }).click();
  await expect(mine.last().getByText("Compare June with May.")).toBeVisible();
});

test("what was allowed for a thread or always holds until someone chooses Ask again", async ({
  team: { mira, ana, workspace },
}) => {
  const { agentId, path } = await research(mira, workspace, "on");
  const settings = `${workspace}/agents/${agentId}/settings/tools`;
  await mira.goto(settings);
  const rule = mira.getByRole("combobox", { name: "Hand work to agents" });
  await expect(rule).toContainText("On");
  await rule.click();
  await mira.getByRole("option", { name: "Ask" }).click();
  await expect(rule).toContainText("Ask");
  await mira.getByRole("combobox", { name: "Read pages" }).click();
  await expect(mira.getByRole("option")).toHaveText(["On", "Off"]);
  await mira.keyboard.press("Escape");

  await ana.goto(path);
  await write(ana, handOver("Check one."));
  const card = approval(ana);
  const more = async (item: string) => {
    await card.last().getByRole("button", { name: "More" }).click();
    await ana.getByRole("menuitem", { name: item }).click();
  };
  await more("Allow in this thread");
  await expect(card.getByText(/Allowed by Ana Rivera for one thread and its tasks/u)).toBeVisible();
  const reports = ana.getByText(/the work you handed/u);
  // Two runs of the agent and one of the task come before each report.
  await expect(reports).toHaveCount(1, { timeout: 25_000 });
  await write(ana, handOver("Check two."));
  await expect(reports).toHaveCount(2, { timeout: 25_000 });
  await expect(ana.getByRole("heading", { name: "Worked on 1 task" })).toHaveCount(2);
  await expect(card).toHaveCount(1);
  await mira.reload();
  await expect(mira.getByText(/^Allowed by Ana Rivera in one thread/u)).toBeVisible();
  await expect(mira.getByText(/^Ask since .* chosen by Mira Klein$/u)).toBeVisible();
  await card.getByRole("button", { name: "Ask again" }).click();
  await expect(card.getByRole("button", { name: "Ask again" })).toHaveCount(0);

  await write(ana, handOver("Check three."));
  await expect(card).toHaveCount(2);
  await more("Always allow");
  await expect(card.last().getByText(/Always allowed by Ana Rivera/u)).toBeVisible();
  await mira.reload();
  await expect(rule).toContainText("Ask");
  await expect(mira.getByText(/^Always allowed by Ana Rivera, for everyone/u)).toBeVisible();
  await mira.getByRole("button", { name: "Ask everywhere" }).click();
  await expect(mira.getByText(/^Always allowed by/u)).toHaveCount(0);
  await ana.reload();
  await expect(card.last().getByRole("button", { name: "Ask again" })).toHaveCount(0);
});

test("someone who only wrote something hears who was first, and nobody hears it about themselves", async ({
  team: { mira, ana, workspace },
}) => {
  const { path } = await research(mira, workspace, "on");
  await mira.goto(path);
  await write(mira, askPerson({ question: "Which month?", choices: [] }));
  const own = (page: Page) => question(page).getByRole("textbox", { name: "Your answer" });
  await expect(question(mira)).toBeVisible();
  const thread = new URL(mira.url()).pathname;
  const other = await mira.context().newPage();
  await Promise.all([ana.goto(thread), other.goto(thread)]);
  await own(ana).fill("July please");
  await own(other).fill("August");
  await own(mira).fill("May");
  await own(mira).press("Enter");
  await expect(question(ana).getByRole("alert")).toContainText("Mira Klein answered first.");
  await expect(question(ana).getByRole("alert")).toContainText("July please");
  await expect(question(other).getByText(/Answered by Mira Klein/u)).toBeVisible();
  await expect(question(other).getByRole("alert")).toHaveCount(0);
});

test("a decision that comes second does not count, and its author hears that with their words", async ({
  team: { mira, ana, workspace },
}) => {
  const { path } = await research(mira, workspace);
  await mira.goto(path);
  await write(mira, handOver("Compare May with April."));
  const mine = approval(mira);
  await expect(mine.getByText("Compare May with April.")).toBeVisible();
  await ana.goto(new URL(mira.url()).pathname);
  const hers = approval(ana);
  await hers.getByRole("button", { name: "Don’t allow" }).click();
  await hers.getByRole("textbox", { name: "Reason" }).fill("April is not final.");
  const held = new Promise<Route>((resolve) => {
    void ana.route("**/requests/*", resolve, { times: 1 });
  });
  await hers.getByRole("button", { name: "Don’t allow" }).click();
  const decision = await held;
  await mine.getByRole("button", { name: "Allow once" }).click();
  await expect(mine.getByText(/Allowed once by Mira Klein/u)).toBeVisible();
  await decision.continue();
  const alert = hers.getByRole("alert");
  await expect(alert).toContainText("Mira Klein was faster, so your decision did not count.");
  await expect(alert).toContainText("April is not final.");
  // Her words wait until she puts them away.
  await ana.getByRole("link", { name: "Settings" }).first().click();
  await ana.goBack();
  await expect(alert).toContainText("April is not final.");
  await hers.getByRole("button", { name: "Got it" }).click();
  await expect(alert).toHaveCount(0);
});

test("a refused decision says why and keeps the words, and the card has the focus once it counts", async ({
  solo: { page, workspace },
}) => {
  const { path } = await research(page, workspace);
  await page.goto(path);
  await write(page, handOver("Compare May with April."));
  const card = approval(page);
  const reason = card.getByRole("textbox", { name: "Reason" });
  const decline = card.getByRole("button", { name: "Don’t allow" });
  await decline.click();
  await expect(reason).toBeFocused();
  await reason.fill("a".repeat(10_001));
  await decline.click();
  await expect(card.getByRole("alert")).toHaveText("Use 10,000 characters or fewer.");
  await reason.fill("April is not final.");
  await page.route(
    "**/requests/*",
    (route) => route.fulfill({ status: 403, json: { error: "forbidden" } }),
    { times: 1 },
  );
  await decline.click();
  await expect(card.getByRole("alert")).toContainText("Your role does not allow this.");
  await expect(reason).toHaveValue("April is not final.");
  await decline.press("Enter");
  await expect(card.getByText(/Not allowed by Mira Klein/u)).toBeVisible();
  await expect(card.getByRole("alert")).toHaveCount(0);
  await expect(card).toBeFocused();
});

test("an editor who comes second learns what the rule is now", async ({
  team: { mira, workspace },
}) => {
  const { agentId } = await research(mira, workspace, "on");
  await mira.goto(`${workspace}/agents/${agentId}/settings/tools`);
  const rule = mira.getByRole("combobox", { name: "Hand work to agents" });
  await expect(rule).toContainText("On");
  const target = { workspaceId: workspaceIn(workspace), agentId, tool: "delegate" };
  await callApi(mira, api.agentTools.set, target, { rule: "ask", base: "on" });
  await rule.click();
  await mira.getByRole("option", { name: "Off" }).click();
  await expect(mira.getByRole("alert")).toContainText(
    "Someone else changed this tool. It is now Ask.",
  );
  await expect(rule).toContainText("Ask");
});

test("a card of a task shows where the work began and in the task", async ({
  team: { mira, workspace },
}) => {
  const { path } = await research(mira, workspace);
  await mira.goto(path);
  await write(mira, handOver(handOver("Compare May with April.")));
  const cards = approval(mira);
  await cards.getByRole("button", { name: "Allow once" }).click();
  await expect(cards).toHaveCount(2);
  const task = mira.getByRole("button", { name: /Research · Check.*Waiting for your decision/u });
  await expect(task).toBeVisible();
  // There is nothing to continue. Only a decision goes on.
  await expect(mira.getByRole("button", { name: "Continue Check" })).toHaveCount(0);
  await task.click();
  const side = mira.getByRole("dialog");
  await expect(side.getByText("1 request is waiting")).toBeVisible();
  await side.getByRole("button", { name: "Allow once" }).click();
  await expect(approval(side).getByText(/Allowed once by Mira Klein/u)).toBeVisible();
  await side.getByRole("button", { name: "Close" }).click();
  await expect(cards.last().getByText(/Allowed once by Mira Klein/u)).toBeVisible();
  await expect(mira.getByText("1 request is waiting")).toHaveCount(0);
});

const passage = "The office opens at nine, and the phones are answered from ten. ";

/** Nobody decides about what they cannot see, so a card that did not load offers to try again. */
async function afterRetry(mira: Page, card: Locator, work: () => Promise<void>) {
  let isBroken = true;
  await mira.route("**/requests/*", (route) =>
    isBroken && route.request().method() === "GET" ? route.abort() : route.continue(),
  );
  await work();
  await expect(card.getByRole("button", { name: "Try again" })).toBeVisible({ timeout: 20_000 });
  await expect(card.getByRole("button", { name: "Allow once" })).toBeDisabled();
  isBroken = false;
  await card.getByRole("button", { name: "Try again" }).click();
}

async function allowWhole(mira: Page, card: Locator, width: number) {
  await expect(card.getByText(/characters\./u)).toBeVisible();
  await card.getByRole("button", { name: "Show it whole" }).click();
  await expect(card.getByRole("button", { name: "Show it whole" })).toHaveCount(0);
  expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  await card.getByRole("button", { name: "Allow once" }).click();
  await expect(card.getByText(/Allowed once by Mira Klein/u)).toBeVisible();
  await expect(card.getByText("Done.")).toBeVisible();
}

/** A page of everyone below the home page. */
const addPage = (mira: Page, workspace: string, title: string, body: string) =>
  callApi(
    mira,
    api.pages.create,
    { workspaceId: workspaceIn(workspace) },
    { title, body, parentId: null, access: { kind: "everyone" } },
  );

for (const width of [1280, 390]) {
  test(`a card shows what an edit removes and adds at ${width}px, and the page has it`, async ({
    team: { mira, workspace },
  }) => {
    const { path } = await research(mira, workspace, "ask", "edit_page");
    const { id: pageId } = await addPage(
      mira,
      workspace,
      "Opening hours",
      "We open at nine.\n\nClosed on Fridays.\n\nCall us.",
    );
    const edits = [
      { old: "We open at nine.", new: "We open at eight." },
      { old: "Closed on Fridays.", new: "" },
      { old: "", new: `{${passage} x400}` },
    ];
    const card = mira.getByRole("group", { name: "Research: Change the page “Opening hours”" });
    await mira.setViewportSize({ width, height: 820 });
    await afterRetry(mira, card, async () => {
      await mira.goto(path);
      await write(mira, calls("edit_page", { pageId, edits }));
    });
    await expect(card.getByRole("deletion")).toHaveText(["We open at nine.", "Closed on Fridays."]);
    await expect(card.getByRole("insertion").first()).toHaveText("We open at eight.");
    await expect(card.getByText("Added at the end")).toBeVisible();
    await expect(card.getByText("Everyone at Forma Studio")).toBeVisible();
    await allowWhole(mira, card, width);
    await card.getByRole("link", { name: "Opening hours" }).click();
    const text = mira.getByRole("textbox", { name: "Text", exact: true });
    await expect(text).toContainText("We open at eight.");
    await expect(text).toContainText("the phones are answered from ten.");
    await expect(text).not.toContainText("Closed on Fridays.");
  });
}

test("a card shows a very long new page, its place and its readers on a phone", async ({
  team: { mira, workspace },
}) => {
  const workspaceId = workspaceIn(workspace);
  const roles = { Finance: crypto.randomUUID(), Board: crypto.randomUUID() };
  for (const [name, roleId] of Object.entries(roles)) {
    const role = { name, unrestricted: false, memberIds: [] };
    await callApi(mira, api.people.saveReadRole, { workspaceId, roleId }, role);
  }
  // An agent writes only pages that it can open itself.
  const { path } = await research(mira, workspace, "ask", "write_page", [roles.Finance]);
  const { id: parentId } = await addPage(mira, workspace, "Office", "");
  await mira.setViewportSize({ width: 390, height: 820 });
  await mira.goto(path);
  const page = {
    title: "Opening hours",
    body: `# Summer\n\n{${passage} x1500}\n\n[Map](https://maps.example)`,
    parentId,
    readers: { roles: ["Finance", "Board"] },
  };
  await write(mira, calls("write_page", page));
  const card = mira.getByRole("group", { name: "Research: Write the page “Opening hours”" });
  await expect(card.getByText("Shared with Board and Finance")).toBeVisible();
  await expect(card.getByText("Below Office")).toBeVisible();
  // Formatting hides where a link leads.
  await card.getByRole("button", { name: "Show as text" }).click();
  await expect(card.getByText("(https://maps.example)")).toBeAttached();
  await allowWhole(mira, card, 390);
});
