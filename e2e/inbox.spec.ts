import { expect } from "@playwright/test";
import type { BrowserContext, Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import { allowError, callApi, heading, pickModel, test, workspaceIn } from "./person.ts";

/** A public agent whose model makes the calls that a message names, and asks before it hands over. */
async function research(mira: Page, workspace: string) {
  const workspaceId = workspaceIn(workspace);
  await pickModel(mira, workspace, "teammate");
  const { default: model } = await callApi(mira, api.models.listChoices, { workspaceId }, null);
  const agentId = crypto.randomUUID();
  const access = { kind: "public" as const, reads: [], edits: [] };
  const agent = {
    skillIds: [],
    name: "Research",
    face: "📊",
    instructions: "Prepare a report.",
    model,
    access,
  };
  await callApi(mira, api.agents.create, { workspaceId, agentId }, agent);
  const tool = { workspaceId, agentId, tool: "delegate" };
  await callApi(mira, api.agentTools.set, tool, { rule: "ask", base: "on" });
  /** Starts a thread and waits until the agent has said all it can say. */
  const ask = async (question: string, status = "complete", who = mira) => {
    const target = { workspaceId, conversationId: crypto.randomUUID() };
    await callApi(who, api.conversations.ask, target, {
      files: [],
      skills: [],
      agentId,
      shared: true,
      question,
    });
    const path = `${workspace}/agents/${agentId}/threads/${target.conversationId}`;
    const read = () => callApi(who, api.threads.read, target, null);
    await expect.poll(async () => (await read()).status).toBe(status);
    await callApi(who, api.threads.organize, target, {
      action: "rename",
      title: "Report for May",
      base: null,
    });
    return { ...target, path };
  };
  return { workspaceId, agentId, ask };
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
  const { user } = await callApi(ana, api.accounts.me, {}, null);
  const target = { workspaceId, conversationId };
  await callApi(ana, api.threads.organize, target, { action: "assign", userId: user.id });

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

  // Both have pressed the button before the first answer reaches the server.
  let pressed = 0;
  for (const page of [mira, ana]) {
    await page.route(/\/requests\/[^/]+$/u, async (route) => {
      if (route.request().method() === "POST") {
        pressed += 1;
        // oxlint-disable-next-line playwright/no-conditional-expect -- it waits here, and checks nothing
        await expect.poll(() => pressed).toBe(2);
      }
      await route.continue();
    });
  }
  await Promise.all([
    approval(mira).getByRole("button", { name: "Allow once" }).click(),
    approval(ana).getByRole("button", { name: "Allow once" }).click(),
  ]);
  const decided = approval(ana).getByText(/Allowed once by (?:Mira Klein|Ana Rivera)/u);
  await expect(decided).toBeVisible();
  const whose = /by (?<name>\w+ \w+)/u.exec((await decided.textContent()) ?? "")?.groups?.name;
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
  allowError(page, `500 (Internal Server Error) at /api/workspaces/${workspaceId}/inbox`);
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
  const { revision: base } = await callApi(page, api.threads.read, target, null);
  const until = new Date(Date.now() + 2000).toISOString();
  await callApi(page, api.threads.organize, target, { action: "snooze", until, base });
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

test("a list from before a thread was read does not bring its news back", async ({
  solo: { page, workspace },
}) => {
  const { ask } = await research(page, workspace);
  await ask(flag("The first is ready"));
  await ask(flag("The second is ready"));
  await page.goto(workspace + "/inbox");
  const happened = list(page, "What happened");
  await expect(happened).toContainText("The second is ready");
  const held = new Promise<() => Promise<void>>((resolve) => {
    void page.route("**/read", (route) => {
      resolve(() => route.continue());
    });
  });
  await page.getByRole("link", { name: "Open thread" }).click();
  const release = await held;
  await page.getByRole("link", { name: "Company brain", exact: true }).click();
  await expect(page).toHaveURL(/\/brain/u);
  // Of two loads, the last one began and ended before the server knew that the thread was read.
  await page.waitForResponse("**/inbox");
  await page.waitForResponse("**/inbox");
  await rail(page, 0).click();
  await expect(happened).toContainText("The first is ready");
  await expect(list(page, "News").getByRole("link")).toHaveCount(1);
  await release();
  await page.waitForResponse("**/inbox");
  await expect(happened).toContainText("The first is ready");
});

test("news leave the screen of someone who can no longer open the thread", async ({
  team: { mira, ana, workspace },
}) => {
  const { ask, agentId, workspaceId } = await research(mira, workspace);
  await ask(flag("Payroll is ready"), "complete", ana);
  await ana.goto(workspace + "/inbox");
  const happened = list(ana, "What happened");
  await expect(happened).toContainText("Payroll is ready");
  const roleId = crypto.randomUUID();
  const role = { name: "Finance", unrestricted: false, memberIds: [] };
  await callApi(mira, api.people.saveReadRole, { workspaceId, roleId }, role);
  const roles = { reads: [roleId], edits: [], base: { reads: [], edits: [] } };
  await callApi(mira, api.agents.setRoles, { workspaceId, agentId }, roles);
  await expect(ana.getByText("Nothing new here")).toBeVisible();
  await expect(happened).toHaveCount(0);
  await expect(ana.getByText("Report for May")).toHaveCount(0);
});

test("news that could not be read are news again", async ({ solo: { page, workspace } }) => {
  const { ask } = await research(page, workspace);
  const { path } = await ask(flag("The report is ready"));
  await page.route("**/conversations/*/read", (route) => route.abort());
  const failed = page.waitForEvent("requestfailed", (it) => it.url().endsWith("/read"));
  await page.goto(path);
  await failed;
  await page.getByRole("link", { name: "Company brain", exact: true }).click();
  await expect(page).toHaveURL(/\/brain/u);
  await page.waitForResponse("**/inbox");
  await rail(page, 0).click();
  await expect(list(page, "What happened")).toContainText("The report is ready");

  await page.unroute("**/conversations/*/read");
  const read = page.waitForResponse("**/conversations/*/read");
  await page.getByRole("link", { name: "Open thread" }).click();
  await read;
  await rail(page, 0).click();
  await expect(page.getByText("You are all caught up")).toBeVisible();
});

test("a result that comes in after the list was loaded is not read with the others", async ({
  solo: { page, workspace },
}) => {
  const { ask, workspaceId } = await research(page, workspace);
  const { conversationId } = await ask(flag("The first is ready"));
  await page.goto(workspace + "/inbox");
  const happened = list(page, "What happened");
  await expect(happened).toContainText("The first is ready");
  await page.route("**/inbox", (route) => route.abort());
  const message = {
    files: [],
    skills: [],
    id: crypto.randomUUID(),
    text: flag("The second is ready"),
  };
  await callApi(page, api.conversations.say, { workspaceId, conversationId }, message);
  const inbox = () => callApi(page, api.inbox.list, { workspaceId }, null);
  await expect.poll(async () => (await inbox()).news[0]?.items.length).toBe(2);
  await expect(happened).not.toContainText("The second is ready");
  await page.unroute("**/inbox");
  await page.getByRole("button", { name: "Mark as read" }).click();
  await expect(happened).toContainText("The second is ready");
  await expect(happened).not.toContainText("The first is ready");
  await page.getByRole("button", { name: "Mark as read" }).click();
  await expect(page.getByText("You are all caught up")).toBeVisible();
});

/** Questions that wait in this order, and how Ana answers one of them. */
async function several({ mira, ana, workspace }: { mira: Page; ana: Page; workspace: string }) {
  const { ask, workspaceId } = await research(mira, workspace);
  const questions = ["First?", "Second?", "Third?"];
  for (const question of questions) {
    await ask(askMonth(question));
  }
  const { waiting } = await callApi(mira, api.inbox.list, { workspaceId }, null);
  expect(waiting.map(({ card }) => card.title)).toEqual(questions);
  await mira.goto(workspace + "/inbox");
  await expect(rail(mira, 3)).toBeVisible();
  return (index: number) => {
    const target = { workspaceId, requestId: waiting[index]?.card.id ?? "" };
    return callApi(ana, api.requests.decide, target, { decision: "answer", answers: ["May"] });
  };
}

test("after a decision the next entry is one that is still open", async ({
  team: { mira, ana, workspace },
}) => {
  const answer = await several({ mira, ana, workspace });
  const june = mira.getByRole("button", { name: "June" });
  await expect(june).toBeVisible();
  // The list on the screen does not know of the other answer yet.
  await mira.route("**/inbox", (route) => route.abort());
  await answer(1);
  await mira.unroute("**/inbox");
  await june.click();
  await expect(toast(mira, "Answered. 1 left.")).toBeVisible();
  await expect(heading(mira, "Third?")).toBeFocused();
});

test("a card that a teammate decides keeps the focus and leads to the entry after it", async ({
  team: { mira, ana, workspace },
}) => {
  const answer = await several({ mira, ana, workspace });
  await mira.getByRole("link", { name: "Next" }).click();
  await expect(heading(mira, "Second?")).toBeFocused();
  await mira.getByRole("button", { name: "June" }).focus();
  await answer(1);
  const card = mira.getByRole("group", { name: "Research asks: Second?" });
  await expect(card).toContainText("Answered by Ana Rivera");
  await expect(card).toBeFocused();
  await expect(rail(mira, 2)).toBeVisible();
  await mira.getByRole("link", { name: "Next" }).click();
  await expect(heading(mira, "Third?")).toBeFocused();
});

test("a late reply does not take someone away from what they opened meanwhile", async ({
  team: { mira, ana, workspace },
}) => {
  await several({ mira, ana, workspace });
  const held = new Promise<() => Promise<void>>((resolve) => {
    void mira.route("**/requests/*", async (route) => {
      if (route.request().method() !== "POST") {
        return route.fallback();
      }
      const response = await route.fetch();
      resolve(() => route.fulfill({ response }));
    });
  });
  await mira.getByRole("button", { name: "June" }).click();
  const release = await held;
  await list(mira, "Waiting for you").getByRole("link", { name: /Third/u }).click();
  await expect(heading(mira, "Third?")).toBeFocused();
  const own = mira.getByRole("textbox", { name: "Your own answer" });
  await own.fill("In the summer");
  await release();
  // The reply reloads the list, and the load after that one comes once all of it is done.
  await mira.waitForResponse("**/inbox");
  await mira.waitForResponse("**/inbox");
  await expect(rail(mira, 2)).toBeVisible();
  await expect(list(mira, "Waiting for you").getByRole("link")).toHaveCount(2);
  await expect(own).toBeFocused();
  await expect(own).toHaveValue("In the summer");
  await expect(toast(mira, "Answered.")).toHaveCount(0);
});

test("Open thread leads to the very card, also between others", async ({
  solo: { page, workspace },
}) => {
  const { ask } = await research(page, workspace);
  const about = "More about it. ".repeat(20);
  const questions = [1, 2, 3, 4, 5, 6].map((index) => ({
    name: "ask_person",
    input: { questions: [{ question: `Pick ${index}? ${about}`, choices: ["May", "June"] }] },
  }));
  await ask("Calls: " + JSON.stringify(questions));
  await page.goto(workspace + "/inbox");
  await list(page, "Waiting for you")
    .getByRole("link", { name: /Pick 3/u })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Pick 3/u);
  await page.getByRole("link", { name: "Open thread" }).click();
  const card = page.getByRole("group", { name: /^Research asks: Pick 3/u });
  await expect(card).toBeFocused();
  await expect(card).toBeInViewport();
  await expect(page.getByRole("group", { name: /^Research asks: Pick 6/u })).not.toBeInViewport();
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

test("someone who reads the news of a thread hears about a new request in it", async ({
  solo: { page, workspace },
}) => {
  await fakeNotifications(page.context());
  const { ask, workspaceId } = await research(page, workspace);
  const { conversationId } = await ask(flag("The report is ready"));
  await page.goto(workspace + "/inbox");
  await expect(list(page, "What happened")).toContainText("The report is ready");
  await page.getByRole("button", { name: "Notify me" }).click();
  await expect(page.getByRole("button", { name: "Stop notifying me" })).toBeVisible();
  const message = {
    files: [],
    skills: [],
    id: crypto.randomUUID(),
    text: askMonth("Which invoice?"),
  };
  await callApi(page, api.conversations.say, { workspaceId, conversationId }, message);
  const question = "Research asks you something | Forma Studio";
  await expect.poll(() => logOf(page)).toContain(question);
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

  // The note covers neither the title nor anything to click on.
  await page.getByRole("button", { name: "June" }).click();
  await expect(heading(page, "Hand over a task")).toBeFocused();
  const note = toast(page, "Answered. 1 left.");
  await expect(note).toHaveAttribute("data-mounted", "true");
  const covered = async () => {
    const box = await note.boundingBox();
    const others = page.locator("main").locator("h1, a, button").filter({ visible: true });
    const boxes = await Promise.all((await others.all()).map((it) => it.boundingBox()));
    return boxes.filter((it) => it && box && it.y < box.y + box.height && it.y + it.height > box.y)
      .length;
  };
  await expect.poll(covered).toBe(0);
  await expect(page.getByRole("button", { name: "Allow once" })).toBeVisible();
});
