import { expect } from "@playwright/test";
import type { BrowserContext, Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import { callApi, heading, pickModel, test, workspaceIn } from "./person.ts";

/** A public agent whose model makes the calls that a message names, and asks before it hands over. */
async function research(mira: Page, workspace: string) {
  const workspaceId = workspaceIn(workspace);
  await pickModel(mira, workspace, "teammate");
  const { default: model } = await callApi(mira, endpoints.modelChoices, { workspaceId }, null);
  const agentId = crypto.randomUUID();
  const access = { kind: "public" as const, reads: [], edits: [] };
  const agent = { name: "Research", face: "📊", instructions: "Prepare a report.", model, access };
  await callApi(mira, endpoints.createAgent, { workspaceId, agentId }, agent);
  const tool = { workspaceId, agentId, tool: "delegate" };
  await callApi(mira, endpoints.setAgentTool, tool, { rule: "ask", base: "on" });
  /** Starts a thread and waits until the agent has said all it can say. */
  const ask = async (question: string, status = "complete", who = mira) => {
    const target = { workspaceId, conversationId: crypto.randomUUID() };
    await callApi(who, endpoints.ask, target, { agentId, shared: true, question });
    const path = `${workspace}/agents/${agentId}/threads/${target.conversationId}`;
    const read = () => callApi(who, endpoints.thread, target, null);
    await expect.poll(async () => (await read()).status).toBe(status);
    await callApi(who, endpoints.organize, target, {
      action: "rename",
      title: "Report for May",
      base: null,
    });
    return { ...target, path };
  };
  return { workspaceId, ask };
}

const calls = (name: string, input: object) => "Calls: " + JSON.stringify([{ name, input }]);
const handOver = (task: string) => calls("delegate", { tasks: [{ title: "Check", task }] });
const askMonth = (question = "Which month?") =>
  calls("ask_person", { questions: [{ question, choices: ["May", "June"] }] });
const flag = (line: string) => calls("flag_result", { line });

const rail = (page: Page, waiting: number) =>
  page.getByRole("navigation", { name: "Areas" }).getByRole("link", {
    name: waiting > 0 ? `Inbox, ${waiting} waiting` : "Inbox",
    exact: true,
  });
const list = (page: Page, name: string) => page.getByRole("list", { name, exact: true });
const toast = (page: Page, text: string) => page.getByRole("listitem").filter({ hasText: text });
const approval = (page: Page) => page.getByRole("group", { name: "Research: Hand over a task" });

test("the owners of a thread allow a call, one in the inbox and one in the chat, and the agent finishes", async ({
  team: { mira, ana, workspace },
}) => {
  const { ask, workspaceId } = await research(mira, workspace);
  const { path, conversationId } = await ask(handOver("Compare May with April."));
  const { user } = await callApi(ana, endpoints.me, {}, null);
  const target = { workspaceId, conversationId };
  await callApi(ana, endpoints.organize, target, { action: "assign", userId: user.id });

  const second = await mira.context().newPage();
  await Promise.all([
    mira.goto(workspace + "/inbox"),
    second.goto(workspace + "/brain"),
    ana.goto(path),
  ]);
  await expect(heading(mira, "Hand over a task")).toBeFocused();
  await expect(approval(mira).getByText("Compare May with April.")).toBeVisible();
  await expect(list(mira, "Waiting for you").getByRole("link")).toHaveCount(1);
  for (const page of [mira, second, ana]) {
    await expect(rail(page, 1)).toBeVisible();
  }

  await Promise.all([
    approval(mira).getByRole("button", { name: "Allow once" }).click(),
    approval(ana).getByRole("button", { name: "Allow once" }).click(),
  ]);
  const decided = approval(ana).getByText(/Allowed once by (?:Mira Klein|Ana Rivera)/u);
  await expect(decided).toBeVisible();
  const whose = /by (?<name>\w+ \w+)/u.exec((await decided.textContent()) ?? "")?.groups?.["name"];
  for (const page of [mira, second, ana]) {
    await expect(rail(page, 0)).toBeVisible();
  }
  await second.goto(path);
  await expect(approval(second).getByText(`Allowed once by ${whose}`)).toBeVisible();
  await expect(second.getByText(/the work you handed|I used/u).first()).toBeVisible();
  await mira.goto(workspace + "/inbox");
  await expect(mira.getByText("You are all caught up")).toBeVisible();
  await expect(heading(mira, "Inbox")).toBeFocused();
});

test("one entry after another is decided or put off, and the title of the next has the focus", async ({
  solo: { page, workspace },
}) => {
  const { ask, workspaceId } = await research(page, workspace);
  await ask(askMonth());
  const later = await ask(askMonth("Which year?"));
  await ask(handOver("Compare May with April."));

  let isBroken = true;
  await page.route("**/inbox", async (route) => {
    if (route.request().resourceType() === "document" || !isBroken) {
      return route.fallback();
    }
    return route.fulfill({ status: 500, body: "" });
  });
  await page.goto(workspace + "/inbox");
  await expect(heading(page, "This did not load")).toBeVisible();
  isBroken = false;
  await page.getByRole("button", { name: "Try again" }).click();

  // The oldest comes first.
  await expect(heading(page, "Which month?")).toBeFocused();
  await expect(rail(page, 3)).toBeVisible();
  await page.getByRole("button", { name: "June" }).click();
  await expect(toast(page, "Answered. 2 left.")).toBeVisible();
  await expect(heading(page, "Which year?")).toBeFocused();
  await expect(rail(page, 2)).toBeVisible();

  await page.getByRole("button", { name: "Later" }).click();
  await page.getByRole("menuitem", { name: /^Tomorrow/u }).click();
  await expect(heading(page, "Hand over a task")).toBeVisible();
  await expect(rail(page, 1)).toBeVisible();
  await expect(page.getByRole("link", { name: "Next" })).toHaveCount(0);

  await approval(page).getByRole("button", { name: "Don’t allow" }).click();
  await approval(page).getByRole("button", { name: "Don’t allow" }).click();
  await expect(toast(page, "Not allowed. Nothing else is waiting.")).toBeVisible();
  await expect(heading(page, "Inbox")).toBeFocused();
  await expect(rail(page, 0)).toBeVisible();

  // It comes back by itself, while someone looks at the empty inbox.
  const target = { workspaceId, conversationId: later.conversationId };
  const { revision: base } = await callApi(page, endpoints.thread, target, null);
  const until = new Date(Date.now() + 2000).toISOString();
  await callApi(page, endpoints.organize, target, { action: "snooze", until, base });
  await expect(heading(page, "Which year?")).toBeVisible();
  await expect(rail(page, 1)).toBeVisible();
});

test("news are flagged results and paused work, until their thread was open", async ({
  team: { mira, ana, workspace },
}) => {
  const { ask } = await research(mira, workspace);
  await ask(flag("The report for May is ready"));
  const paused = await ask(calls("list_agents", {}) + "\nThen fail.", "paused");
  await Promise.all([mira.goto(workspace + "/inbox"), ana.goto(workspace + "/inbox")]);
  await expect(ana.getByText("You are all caught up")).toBeVisible();
  await expect(list(mira, "News").getByRole("link")).toHaveCount(2);
  await expect(rail(mira, 0)).toBeVisible();
  // The newest first.
  const happened = list(mira, "What happened");
  await expect(happened).toContainText("Research is paused");
  await expect(happened).toContainText("The model did not finish its answer.");
  await mira.getByRole("link", { name: "Open thread" }).click();
  await expect(mira).toHaveURL(paused.path);
  await expect(mira.getByRole("button", { name: "Continue" })).toBeVisible();
  await rail(mira, 0).click();
  await expect(happened).toContainText("The report for May is ready");
  await expect(list(mira, "News").getByRole("link")).toHaveCount(1);
  await mira.getByRole("button", { name: "Mark as read" }).click();
  await expect(heading(mira, "Inbox")).toBeFocused();
  await mira.reload();
  await expect(mira.getByText("You are all caught up")).toBeVisible();
});

/** Stands in for the browser, which shows nothing in a test. All windows write into one log. */
const fakeNotifications = (context: BrowserContext) =>
  context.addInitScript(() => {
    class Fake extends EventTarget {
      static log(line: string) {
        localStorage.setItem("log", `${localStorage.getItem("log") ?? ""}${line}\n`);
      }
      static get permission() {
        return localStorage.getItem("permission") ?? "default";
      }
      static requestPermission() {
        Fake.log("asked");
        localStorage.setItem("permission", "granted");
        return Promise.resolve("granted");
      }
      constructor(title: string, { body = "" }: NotificationOptions = {}) {
        super();
        Fake.log(`${title} | ${body}`);
        window.addEventListener("click-notifications", () => {
          this.dispatchEvent(new Event("click"));
        });
      }
      close() {
        return this;
      }
    }
    Object.assign(window, { Notification: Fake });
  });
const logOf = async (page: Page) =>
  ((await page.evaluate(() => localStorage.getItem("log"))) ?? "").split("\n").filter(Boolean);

test("a new request notifies once, without its content, and not whoever looks at it", async ({
  solo: { page, workspace },
}) => {
  await fakeNotifications(page.context());
  const { ask } = await research(page, workspace);
  await ask(askMonth("What was open before?"));
  const second = await page.context().newPage();
  await Promise.all([page.goto(workspace + "/inbox"), second.goto(workspace + "/settings")]);
  await expect(rail(second, 1)).toBeVisible();
  await expect(logOf(page)).resolves.toEqual([]);
  await page.getByRole("button", { name: "Notify me" }).click();
  await expect(page.getByRole("button", { name: "Stop notifying me" })).toBeVisible();

  await ask(handOver("Compare the secret salaries."));
  const permission = "Research needs your permission | Forma Studio";
  await expect.poll(() => logOf(page)).toContain(permission);

  // Someone who has the thread open in one window hears nothing from either.
  const seen = await ask(flag("Ready"));
  await second.goto(seen.path);
  const box = second.getByRole("textbox", { name: "Message" });
  await box.fill(askMonth("Which one do you see?"));
  await box.press("Enter");
  await expect(rail(second, 3)).toBeVisible();
  await expect(rail(page, 3)).toBeVisible();

  // The windows take turns, so by now each has dealt with everything before this one.
  await ask(askMonth("Which quarter?"));
  const question = "Research asks you something | Forma Studio";
  await expect.poll(() => logOf(page)).toContain(question);
  await expect(logOf(page)).resolves.toEqual([
    "asked",
    "Notifications are on | Runhall tells you when an agent needs you.",
    permission,
    question,
  ]);
  const shown = page.getByRole("heading", { level: 1 });
  await expect(shown).not.toHaveText("Which quarter?");
  for (const each of [page, second]) {
    await each.evaluate(() => window.dispatchEvent(new Event("click-notifications")));
  }
  const titles = () =>
    Promise.all([page, second].map((each) => heading(each, "Which quarter?").isVisible()));
  await expect.poll(titles).toContain(true);
});

test("a phone shows one entry at a time", async ({ solo: { page, workspace } }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { ask } = await research(page, workspace);
  await ask(askMonth());
  await ask(handOver("Compare May with April."));
  await page.goto(workspace + "/inbox");
  await expect(heading(page, "Which month?")).toBeVisible();
  await expect(list(page, "Waiting for you")).toBeHidden();
  await page.getByRole("link", { name: "Next" }).click();
  await expect(heading(page, "Hand over a task")).toBeFocused();
  await expect(heading(page, "Which month?")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole("button", { name: "Toggle Sidebar" }).click();
  await expect(rail(page, 2)).toBeVisible();
  await list(page, "Waiting for you")
    .getByRole("link", { name: /Which month/u })
    .click();
  await expect(heading(page, "Which month?")).toBeVisible();
  await expect(list(page, "Waiting for you")).toBeHidden();
});
