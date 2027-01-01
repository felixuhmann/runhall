import { EventEmitter, once } from "node:events";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api, isUnderWay } from "../packages/shared/src/index.ts";
import {
  MODELS,
  addAgent,
  allowError,
  addPage,
  callApi,
  confirm,
  heading,
  holdAnswer,
  newMark,
  pickModel,
  setBudget,
  test,
  workspaceIn,
} from "./person.ts";

const message = (page: Page) => page.getByRole("textbox", { name: "Message", exact: true });

/** Starts a thread with the agent on this path. */
async function ask(page: Page, agent: string, question: string) {
  await page.goto(agent);
  await expect(message(page)).toBeFocused();
  await page.keyboard.type(question);
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/threads\/[^/]+$/u);
}

/** Opens what the agent did, for each part of its work. */
async function openSteps(page: Page) {
  const lines = page.getByRole("button", {
    name: /^(?:Thinking|Searching|Writing|Searched (?:once|\d+ times)|Read \d+ page|Worked)/u,
  });
  await expect(lines.first()).toBeVisible();
  for (const line of await lines.all()) {
    await line.click();
  }
}

test("a member asks, leaves, returns to the answer and opens the page it names", async ({
  team: { mira, ana, workspace },
}) => {
  const question = `Why did the launch move? ${newMark()}`;
  await mira.goto(workspace + "/brain");
  await addPage(mira, "Launch plan", "The launch moved because of the supplier.");

  await ana.goto(await addAgent(ana, workspace, "Helper", null));
  await expect(ana.getByRole("alert")).toContainText("Mira Klein owns this workspace");
  await message(ana).fill(question);
  await mira.goto(await addAgent(mira, workspace, "Helper", null));
  await mira.getByRole("link", { name: "Choose one in Models" }).click();
  await expect(heading(mira, "Models")).toBeVisible();
  await mira.getByRole("button", { name: "Add connection" }).click();
  await mira.getByLabel("Name", { exact: true }).fill("Scripted");
  await mira.getByLabel("Endpoint").fill(MODELS + "/v1");
  await mira.getByRole("dialog").getByRole("button", { name: "Add connection" }).click();
  await mira.getByRole("combobox", { name: "Models" }).fill("slow-researcher");
  await mira.getByRole("option", { name: "slow-researcher" }).first().click();
  await expect(mira.getByText("slow-researcher passed its test and is added.")).toBeVisible();

  // Her open window learns of the new model when she sends, and keeps what she typed.
  await ana.getByRole("button", { name: "Send" }).click();
  await ana.getByRole("button", { name: "Pick a model" }).click();
  await ana.getByRole("option", { name: "slow-researcher" }).click();
  await expect(message(ana)).toHaveValue(question);
  const held = await holdAnswer(question, { until: "Thought 2." });
  await ana.getByRole("button", { name: "Send" }).click();
  await openSteps(ana);
  await expect(ana.getByText("Searched for “launch” · 1 page")).toBeVisible();
  await expect(ana.getByText("Thought 2.")).toBeVisible();
  await expect(ana.getByRole("status")).toHaveText("Writing the answer");
  const address = ana.url();
  await ana.close();
  await held.release();

  // Mira owns the workspace and still cannot open it.
  await mira.goto(address);
  await expect(heading(mira, "This item is unavailable")).toBeVisible();

  const returned = await ana.context().newPage();
  await returned.goto(address);
  await openSteps(returned);
  await expect(returned.getByText("Searched for “launch” · 1 page")).toBeVisible();
  await returned.getByRole("button", { name: "Read Launch plan" }).click();
  await expect(
    returned.getByRole("listitem").getByText("The launch moved because of the supplier."),
  ).toBeVisible();
  const answer = returned.getByRole("region", { name: "Answer" });
  await expect(answer).toContainText("The launch moved because of the supplier.", {
    timeout: 20_000,
  });
  await expect(returned.getByRole("button", { name: "Stop" })).toHaveCount(0);
  await answer.getByRole("link", { name: "Launch plan" }).click();
  await expect(heading(returned, "Launch plan")).toBeVisible();
});

test("a member starts a thread on another endpoint, and picks again once its model is removed", async ({
  team: { mira, ana, workspace },
}) => {
  const model = await pickModel(mira, workspace, "researcher");
  const target = { workspaceId: workspaceIn(workspace), connectionId: crypto.randomUUID() };
  const second = { name: "Second", address: MODELS + "/second", key: null };
  await callApi(mira, api.models.saveConnection, target, second);
  await callApi(mira, api.models.add, target, { name: "steps-0" });

  await ana.goto(await addAgent(ana, workspace, "Helper", model));
  await ana.getByRole("button", { name: "Model: researcher" }).click();
  await expect(ana.getByRole("option", { name: /researcher\s*Default/u })).toBeVisible();
  await ana.keyboard.type("steps");
  await expect(ana.getByRole("option", { name: /^Second/u })).toBeVisible();
  await expect(ana.getByRole("option", { name: /^Scripted/u })).toHaveCount(0);
  await ana.keyboard.press("Enter");
  await message(ana).fill("Which endpoint answers?");
  await ana.keyboard.press("Enter");
  await expect(ana.getByRole("region", { name: "Answer" })).toHaveText("Done after 0 steps.");
  await expect(ana.getByRole("button", { name: /^Model:/u })).toHaveCount(0);
  await expect(ana.getByText("steps-0 · Second", { exact: true })).toBeVisible();

  await mira.goto(workspace + "/settings/models");
  await mira.getByRole("button", { name: "Remove steps-0" }).click();
  await confirm(mira, "Remove model");
  await expect(mira.getByText("steps-0 was removed.")).toBeVisible();

  // The open window learns it from the refusal, and keeps what was typed.
  await message(ana).fill("And who decided?");
  await ana.keyboard.press("Enter");
  await expect(
    ana.getByText("The model of this thread was removed, or its device was disconnected."),
  ).toBeVisible();
  await expect(message(ana)).toHaveValue("And who decided?");
  await ana.getByRole("button", { name: "Pick a model" }).click();
  await ana.getByRole("option", { name: /researcher/u }).click();
  await message(ana).focus();
  await ana.keyboard.press("Enter");
  await expect(ana.getByRole("region", { name: "Answer" }).last()).toHaveText(
    "The pages do not say.",
  );
  await expect(ana.getByText("researcher", { exact: true })).toBeVisible();

  await mira.getByRole("button", { name: "Remove researcher" }).click();
  await confirm(mira, "Remove model");
  await expect(mira.getByText("researcher was removed.")).toBeVisible();
  await message(ana).fill("And then?");
  await ana.keyboard.press("Enter");
  await expect(ana.getByText("Mira Klein owns this workspace and can add one")).toBeVisible();
});

test("a run whose model is removed pauses, and continues with the one picked next", async ({
  team: { mira, ana, workspace },
}) => {
  const model = await pickModel(mira, workspace, "researcher");
  const target = { workspaceId: workspaceIn(workspace), connectionId: crypto.randomUUID() };
  const second = { name: "Second", address: MODELS + "/second", key: null };
  await callApi(mira, api.models.saveConnection, target, second);
  await callApi(mira, api.models.add, target, { name: "steps-2" });

  await ana.goto(await addAgent(ana, workspace, "Helper", model));
  await ana.getByRole("button", { name: "Model: researcher" }).click();
  await ana.keyboard.type("steps");
  await ana.keyboard.press("Enter");
  const question = `How long? ${newMark()}`;
  const held = await holdAnswer(question, { until: "step 1" });
  await message(ana).fill(question);
  await ana.keyboard.press("Enter");
  await expect(ana.getByRole("button", { name: "Stop" })).toBeVisible();
  await callApi(mira, api.models.removeConnection, target, null);
  await held.release();
  await expect(ana.getByRole("status")).toContainText(
    "The model of this thread was removed, or its device was disconnected.",
  );
  await ana.getByRole("button", { name: "Pick a model" }).click();
  await ana.getByRole("option", { name: /researcher/u }).click();
  await ana.getByRole("button", { name: "Continue" }).click();
  await expect(ana.getByText("researcher", { exact: true })).toBeVisible();
  await expect(ana.getByRole("region", { name: "Answer" })).toHaveText("The pages do not say.");
});

test("Stop keeps the text so far", async ({ solo: { page, workspace } }) => {
  const model = await pickModel(page, workspace, "slow-researcher");
  const helper = await addAgent(page, workspace, "Helper", model);
  const question = `What is slow? ${newMark()}`;
  await holdAnswer(question, { until: "Thought 3." });
  await ask(page, helper, question);
  await expect(page.getByText("Thought 3.")).toBeVisible();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByRole("status")).toContainText("Stopped.");
  await page.reload();
  await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
  await expect(page.getByText(/Thought 3\./u)).toBeVisible();
  await expect(page.getByText("The pages do not say.")).toHaveCount(0);
});

test("a person adds messages, continues a paused question and sees what it cost", async ({
  solo: { page, workspace },
}) => {
  const model = await pickModel(page, workspace, "steps-4");
  const helper = await addAgent(page, workspace, "Helper", model);
  const models = await page.context().newPage();
  await models.goto(workspace + "/settings/models");
  const question = `What is long? ${newMark()}`;
  const held = await holdAnswer(question, { until: "step 2" });
  await ask(page, helper, question);
  await openSteps(page);
  // Once the step is saved. Until the next one begins, its line can be there twice for a moment.
  await expect(page.getByText("Searched for “step 1” · no pages")).toBeVisible();
  await message(page).fill("Only this year");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Only this year")).toBeVisible();
  await expect(message(page)).toHaveValue("");

  await setBudget(models, "0.0001");
  await expect(models.getByText("The budget of Scripted is saved.")).toBeVisible();
  await held.release();
  await expect(page.getByRole("status")).toContainText("Scripted has used its budget");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert")).toContainText("Scripted has used its budget");
  await setBudget(models, "");
  await expect(models.getByText("Scripted has no budget now.")).toBeVisible();
  await message(page).fill("Be brief");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Answer" })).toHaveText("Done after 4 steps.", {
    timeout: 20_000,
  });
  await expect(page.getByText("Used $0.000625.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue" })).toHaveCount(0);

  await page.reload();
  await openSteps(page);
  await expect(page.getByText(/^Searched for/u)).toHaveCount(4);
  await expect(page.getByText("Only this year")).toBeVisible();
  await expect(page.getByText(/You continued\./u)).toBeVisible();
  await expect(page.getByText("Be brief")).toBeVisible();
});

test("a question paused for one provider goes on with a model of another one", async ({
  solo: { page, workspace },
}) => {
  await pickModel(page, workspace, "steps-2", "Local");
  const hosted = await pickModel(page, workspace, "steps-2", "Hosted");
  const helper = await addAgent(page, workspace, "Helper", hosted);
  const target = {
    workspaceId: workspaceIn(workspace),
    connectionId: hosted.connectionId,
  };
  const question = `How far? ${newMark()}`;
  const held = await holdAnswer(question, { until: "step 1" });
  await ask(page, helper, question);
  await expect(page.getByText("steps-2 · Hosted")).toBeVisible();
  // The thread keeps its model as long as nothing is wrong with it.
  await expect(page.getByRole("button", { name: /^Model: /u })).toHaveCount(0);
  await callApi(page, api.models.setBudget, target, { budget: { unit: "usd", amount: 0.0001 } });
  await held.release();
  await expect(page.getByRole("status")).toContainText(
    "Hosted has used its budget for this month. The owner can raise it in Models. If another provider is available, you can pick one of its models.",
  );

  const picker = page.getByRole("button", { name: "Model: steps-2 · Hosted" });
  await picker.press("Enter");
  await page.getByRole("combobox").fill("local");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Model: steps-2 · Local" })).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).press("Enter");
  await expect(page.getByRole("region", { name: "Answer" })).toHaveText("Done after 2 steps.", {
    timeout: 20_000,
  });
  await expect(page.getByText("steps-2 · Local")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Model: /u })).toHaveCount(0);
  await expect(page.getByText(/^Hosted has used its budget.* You continued\.$/u)).toBeVisible();
});

test("the long names of a provider and a model fit a phone once the budget is used up", async ({
  solo: { page, workspace },
}) => {
  const long = "EuropeanProductionInferenceEndpointNorthernRegionPrimaryDeployment";
  const unpriced = `steps-${"0".repeat(60)}1-unpriced`;
  const model = await pickModel(page, workspace, "steps-2", long);
  const target = { workspaceId: workspaceIn(workspace), connectionId: model.connectionId };
  await callApi(page, api.models.setBudget, target, { budget: { unit: "usd", amount: 0.0001 } });
  await callApi(page, api.models.add, target, { name: unpriced });
  const helper = await addAgent(page, workspace, "Helper", model);
  await page.setViewportSize({ width: 390, height: 844 });
  // What only a screen reader gets is one pixel wide.
  const cutOff = () =>
    page
      .locator("p, [role=alert], [role=note]")
      .evaluateAll((all) =>
        all.flatMap(({ clientWidth, scrollWidth, textContent }) =>
          clientWidth > 1 && scrollWidth > clientWidth ? [textContent] : [],
        ),
      );

  await ask(page, helper, "Do this work");
  await expect(page.getByRole("status")).toContainText(`${long} has used its budget`);
  expect.soft(await cutOff()).toEqual([]);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(`${long} has used its budget`);
  expect.soft(await cutOff()).toEqual([]);
  await page.goto(workspace + "/settings/models");
  await expect(page.getByRole("note")).toContainText(unpriced);
  expect.soft(await cutOff()).toEqual([]);
  await expect(page.getByText("Used up", { exact: true })).toBeInViewport({ ratio: 1 });
});

test("a long question shows every step and where a summary took over", async ({
  solo: { page, workspace },
}) => {
  const model = await pickModel(page, workspace, "notes-20-within-1700");
  await ask(page, await addAgent(page, workspace, "Helper", model), "What do the notes say?");
  // The model is asked 26 times, and the worker looks at everything again before each. On a busy
  // computer that is a second each time.
  await expect(page.getByRole("region", { name: "Answer" })).toHaveText("Done after 20 notes.", {
    timeout: 60_000,
  });
  await openSteps(page);
  await expect(page.getByText(/^Searched for/u)).toHaveCount(20);
  await page
    .getByText(/worked with a summary of the first/u)
    .first()
    .click();
  await expect(page.getByText(/Took everything up to note/u).first()).toBeVisible();
});

test("a person asks a follow-up, and finds the conversation again", async ({
  team: { mira, ana, workspace },
}) => {
  const text = "The launch moved because of the supplier. Noor decided. ";
  await mira.goto(workspace + "/brain");
  await addPage(mira, "Launch plan", (text + "\n\n").repeat(12));
  const model = await pickModel(mira, workspace, "researcher");

  const page = ana;
  await ask(page, await addAgent(ana, workspace, "Helper", model), "Why did the launch move?");
  const answers = page.getByRole("region", { name: "Answer" });
  await expect(answers).toContainText("The launch moved because of the supplier.");
  await message(page).fill("Who decided that?");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Who decided that?")).toBeInViewport();
  await expect(answers).toHaveCount(2);
  await expect(answers.last()).toContainText("Noor decided.");
  await expect(page.getByText("Used $0.000375.")).toHaveCount(2);
  await expect(page.getByText("Who decided that?")).toBeInViewport();
  await expect(message(page)).toHaveValue("");
  const address = page.url();

  await page.reload();
  await expect(answers).toHaveCount(2);
  await expect(page.getByText("Who decided that?")).toBeInViewport();
  await openSteps(page);
  await expect(page.getByText("Searched for “launch” · 1 page").first()).toBeVisible();
  await page.getByRole("button", { name: "Read Launch plan" }).last().click();
  await expect(page.getByRole("listitem").getByText("Noor decided.").first()).toBeVisible();

  await page.getByRole("link", { name: "New message" }).click();
  await expect(message(page)).toBeFocused();
  await expect(page.getByRole("link", { name: "Why did the launch move?" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Who decided that?" })).toHaveCount(0);
  await page.getByRole("link", { name: "Why did the launch move?" }).click();
  await expect(page).toHaveURL(address);
});

test("the list marks what goes on, shows more and fits a narrow screen", async ({
  solo: { page, workspace },
}) => {
  const model = await pickModel(page, workspace, "steps-0");
  const helper = await addAgent(page, workspace, "Helper", model);
  const workspaceId = workspaceIn(workspace);
  const agentId = helper.split("/").at(-1) ?? "";
  const askNew = async (question: string) => {
    const target = { workspaceId, conversationId: crypto.randomUUID() };
    await callApi(page, api.conversations.ask, target, {
      agentId,
      shared: false,
      question,
      files: [],
      skills: [],
    });
    return target;
  };
  const oldest = await askNew("Oldest question");
  for (let number = 2; number <= 21; number += 1) {
    await askNew(`Question ${number} ` + "W".repeat(80));
  }
  const isWorking = async () => {
    const { conversations } = await callApi(
      page,
      api.threads.list,
      { workspaceId },
      { agentId, place: "active", after: null },
    );
    return conversations.some(({ status }) => isUnderWay(status));
  };
  // The list on the screen asks again only every five seconds.
  await expect.poll(isWorking).toBe(false);
  const links = page.getByRole("navigation", { name: "Threads" }).getByRole("link");
  await page.goto(helper);
  await expect(links).toHaveCount(20);
  await expect(links.filter({ hasText: "Working" })).toHaveCount(0);
  // Moves from the part that is not loaded to the top.
  await callApi(page, api.conversations.say, oldest, {
    id: crypto.randomUUID(),
    text: "And now?",
    files: [],
    skills: [],
  });
  await page.getByRole("button", { name: "Show more" }).click();
  await expect(links).toHaveCount(21, { timeout: 10_000 });
  // No row moves while the pointer is on the list.
  await message(page).hover();
  await expect(links.first()).toContainText("Oldest question");

  await pickModel(page, workspace, "refuses-429-for-60");
  await page.goto(helper);
  await page.getByRole("button", { name: "Model: steps-0" }).click();
  await page.keyboard.type("refuses");
  await page.getByRole("option", { name: /^refuses-429-for-60/u }).click();
  await message(page).fill("Will it answer?");
  await message(page).press("Enter");
  await expect(page.getByRole("status")).toContainText("Trying again");
  await page.getByRole("link", { name: "New message" }).click();
  await expect(links.first()).toContainText("Will it answer?");
  await expect(links.first()).toHaveAccessibleDescription(/Working/u);
  await page.reload();
  await expect(links).toHaveCount(20);
  await page.getByRole("button", { name: "Show more" }).click();
  await expect(links).toHaveCount(22);
  await expect(links.filter({ hasText: "Question 2 W" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show more" })).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test("a late response does not hide what happens now", async ({ solo: { page, workspace } }) => {
  const model = await pickModel(page, workspace, "refuses-429-for-60");
  const helper = await addAgent(page, workspace, "Helper", model);
  // The screen loads the question again when it opens. That gets what the API said at first, late.
  let body = "";
  await page.route(/\/conversations\/[^/]+$/u, async (route) => {
    if (route.request().method() === "PUT") {
      const response = await route.fetch();
      body = await response.text();
      await route.fulfill({ response, body });
      return;
    }
    await expect(page.getByRole("status")).toContainText("Trying again");
    await route.fulfill({
      contentType: "application/json",
      body: body.replace("Will it answer?", "This came late."),
    });
  });
  await ask(page, helper, "Will it answer?");
  await expect(page.getByText("This came late.")).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Trying again");
});

/** The browser of a test shows every window at once, so this tells a page what hiding it would. */
const turn = (page: Page, state: "hidden" | "visible") =>
  page.evaluate((visibilityState) => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: visibilityState,
    });
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  }, state);

test("windows that nobody sees take no connection from the others, and catch up once seen", async ({
  solo: { page, workspace },
}) => {
  test.slow();
  const model = await pickModel(page, workspace, "teammate");
  const helper = await addAgent(page, workspace, "Helper", model);
  await ask(page, helper, "Hello. Continue.");
  await expect(page.getByText("Continued.", { exact: true })).toHaveCount(1);
  // With that of the page itself, one more than a browser opens to one address.
  const others: Array<Page> = [];
  for (let count = 0; count < 6; count += 1) {
    const other = await page.context().newPage();
    const followed = other.waitForResponse((it) => it.url().endsWith("/stream") && it.ok());
    await other.goto(page.url());
    await followed;
    await turn(other, "hidden");
    others.push(other);
  }
  const say = async (words: string, count: number) => {
    await message(page).fill(words);
    await page.keyboard.press("Enter");
    await expect(page.getByText("Continued.", { exact: true })).toHaveCount(count);
  };
  await say("Again. Continue.", 2);
  const [other = page] = others;
  await expect(other.getByText("Continued.", { exact: true })).toHaveCount(1);

  await turn(other, "visible");
  await expect(other.getByText("Continued.", { exact: true })).toHaveCount(2);
  // It follows the thread from here on.
  await say("Once more. Continue.", 3);
  await expect(other.getByText("Continued.", { exact: true })).toHaveCount(3);
});

const isStream = (url: string) => url.endsWith("/stream");

test("a thread is followed again after an error, and each run has a stream of its own", async ({
  solo: { page, workspace },
}) => {
  const model = await pickModel(page, workspace, "teammate");
  const helper = await addAgent(page, workspace, "Helper", model);
  await ask(page, helper, "Hello. Continue.");
  const continued = page.getByText("Continued.", { exact: true });
  await expect(continued).toHaveCount(1);
  const { pathname } = new URL(page.url());
  const conversationId = pathname.split("/").at(-1) ?? "";
  const target = { workspaceId: workspaceIn(workspace), conversationId };
  // A browser does not connect again by itself after an error status.
  const streamPath = `/api/workspaces/${target.workspaceId}/conversations/${conversationId}/stream`;
  allowError(page, `503 (Service Unavailable) at ${streamPath}`);
  await page.route("**/stream", (route) => route.fulfill({ status: 503 }), { times: 1 });
  const isOpen = page.waitForResponse((it) => isStream(it.url()) && it.ok());
  await page.reload();
  await isOpen;

  // What is said elsewhere comes only with the stream, and the next run opens one more.
  const ofNext = page.waitForRequest((it) => isStream(it.url()));
  const words = { id: crypto.randomUUID(), text: "Again. Continue.", files: [], skills: [] };
  await callApi(page, api.conversations.say, target, words);
  await ofNext;
  await expect(continued).toHaveCount(2);
});

test("a stream that breaks off in an answer goes on with all of it", async ({
  solo: { page, workspace },
}) => {
  const model = await pickModel(page, workspace, "slow-researcher");
  const helper = await addAgent(page, workspace, "Helper", model);
  const question = `What is slow? ${newMark()}`;
  const held = await holdAnswer(question, { until: "Thought 3." });
  await ask(page, helper, question);
  const thought = page.getByText(/Thought 3\./u);
  await expect(thought).toBeVisible();
  const conversationId = new URL(page.url()).pathname.split("/").at(-1) ?? "";
  const target = { workspaceId: workspaceIn(workspace), conversationId };
  const now = await callApi(page, api.conversations.read, target, null);
  // It says what there is so far, and then the connection is gone.
  await page.route(
    "**/stream",
    (route) =>
      route.fulfill({
        contentType: "text/event-stream",
        body: `retry: 100\n\ndata: ${JSON.stringify(now)}\n\n`,
      }),
    { times: 1 },
  );
  let streams = 0;
  const again = page.waitForResponse((it) => {
    streams += isStream(it.url()) && it.ok() ? 1 : 0;
    return streams === 2;
  });
  await page.reload();
  await again;
  await expect(thought).toHaveCount(1);
  await held.release();
  await expect(page.getByText("The pages do not say.")).toHaveCount(1);
  await expect(page.getByRole("status")).toContainText("The answer is ready.");
});

/**
 * As if the workspace offered only these models. The answers to what comes after `hold` wait for
 * `release` and then name `next`.
 */
async function offer(page: Page, workspace: string, ...models: Array<string>) {
  const workspaceId = workspaceIn(workspace);
  const choices = await callApi(page, api.models.listChoices, { workspaceId }, null);
  const signals = new EventEmitter();
  const released = once(signals, "released");
  let next: Array<string> | undefined;
  await page.route("**/model-choices", async (route) => {
    const offered = next ?? models;
    if (next) {
      await released;
    }
    const endpoints = choices.endpoints.map((it) => ({ ...it, models: offered }));
    await route.fulfill({ json: { ...choices, default: null, endpoints } });
  });
  return {
    hold: (...names: Array<string>) => {
      next = names;
    },
    release: () => {
      signals.emit("released");
    },
  };
}

const refusal = (page: Page) =>
  page.getByText("This model is not offered now. Pick another one.", { exact: true });

/** The API refuses what this page sends to `url`, because the model is gone. */
async function refuseModel(page: Page, method: "PUT" | "POST", url: string) {
  await page.route(url, async (route) => {
    await (route.request().method() === method
      ? route.fulfill({ status: 409, json: { error: "model_removed" } })
      : route.fallback());
  });
}

test("the refusal of a model is never said about one that was picked since", async ({
  solo: { page, workspace },
}) => {
  const first = await pickModel(page, workspace, "teammate");
  const helper = await addAgent(page, workspace, "Helper", first);
  await ask(page, helper, "Hello. Continue.");
  await expect(page.getByText("Continued.", { exact: true })).toBeVisible();
  await pickModel(page, workspace, "steps-0");
  const { connectionId } = first;
  const ofFirst = { workspaceId: workspaceIn(workspace), connectionId };
  await callApi(page, api.models.removeConnection, ofFirst, null);
  const models = await offer(page, workspace, "first", "second");
  await page.reload();
  const gone = page.getByText(/^The model of this thread was removed/u);
  await expect(gone).toBeVisible();
  const pickButton = page.getByRole("button", { name: "Pick a model" });
  await pickButton.click();
  await page.getByRole("option", { name: "first", exact: true }).click();
  await refuseModel(page, "POST", "**/conversations/*/messages");
  models.hold("second");
  await message(page).fill("Is it there?");
  await page.keyboard.press("Enter");

  // The words are back at once, and nothing that is added to them is lost when the list has loaded.
  await expect(gone).toBeVisible();
  await expect(message(page)).toHaveValue("Is it there?");
  await message(page).press("End");
  await page.keyboard.type(" Please.");
  // Until then it still offers the one that is gone.
  await pickButton.click();
  await expect(page.getByRole("option", { name: "first", exact: true })).toBeVisible();
  await page.getByRole("option", { name: "second", exact: true }).click();
  const picked = page.getByRole("button", { name: "Model: second" });
  await expect(picked).toBeVisible();
  const loaded = page.waitForResponse("**/model-choices");
  models.release();
  await loaded;
  // With only one left there is nothing to choose, so the picker is its name.
  await expect(picked).toHaveCount(0);
  await expect(page.getByTitle("second", { exact: true })).toBeVisible();
  await expect(refusal(page)).toHaveCount(0);
  await expect(message(page)).toHaveValue("Is it there? Please.");
});

test("the refusal of a first message is said at once and goes with the next pick", async ({
  solo: { page, workspace },
}) => {
  const helper = await addAgent(
    page,
    workspace,
    "Helper",
    await pickModel(page, workspace, "teammate"),
  );
  const models = await offer(page, workspace, "first", "second", "third");
  await page.goto(helper);
  const picker = page.getByRole("button", { name: /^(?:Pick a model$|Model: )/u });
  await picker.click();
  await page.getByRole("option", { name: "first", exact: true }).click();
  await refuseModel(page, "PUT", "**/conversations/*");
  models.hold("second", "third");
  await message(page).fill("Is it there?");
  await page.keyboard.press("Enter");
  await expect(refusal(page)).toBeVisible();
  await expect(message(page)).toHaveValue("Is it there?");
  await expect(message(page)).toBeEnabled();
  await picker.click();
  await page.getByRole("option", { name: "second", exact: true }).click();
  await expect(refusal(page)).toHaveCount(0);
  const loaded = page.waitForResponse("**/model-choices");
  models.release();
  await loaded;
  await picker.click();
  await expect(page.getByRole("option", { name: "first", exact: true })).toHaveCount(0);
  await expect(page.getByRole("option", { name: "third", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Model: second" })).toBeVisible();
  await expect(refusal(page)).toHaveCount(0);
  await expect(message(page)).toHaveValue("Is it there?");
});

test("the old addresses of Ask lead nowhere", async ({ solo: { page, workspace } }) => {
  for (const path of ["/brain/ask", `/brain/ask/${crypto.randomUUID()}`]) {
    await page.goto(workspace + path);
    await expect(heading(page, "This item is unavailable")).toBeVisible();
  }
  await page.goto(workspace + "/inbox");
  await expect(page.getByRole("link", { name: "Agents", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Ask/u })).toHaveCount(0);
});
