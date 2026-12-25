import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { linkFor } from "./mail.ts";
import {
  createWorkspace,
  heading,
  invite,
  joinAsNewAccount,
  newPerson,
  setBudget,
  signUp,
} from "./person.ts";

const MODELS = "http://127.0.0.1:" + process.env.E2E_MODEL_PORT;

async function connect(page: Page, workspace: string, model: string) {
  await page.goto(workspace + "/settings/models");
  await page.getByRole("button", { name: "Add connection" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Scripted");
  await page.getByLabel("Address").fill(MODELS + "/v1");
  await page.getByLabel("Model 1", { exact: true }).fill(model);
  await page.getByRole("button", { name: "Test and save" }).click();
  await page.getByRole("combobox", { name: "Model for Ask" }).click();
  await page.getByRole("option", { name: `${model} · Scripted` }).click();
  await expect(page.getByText(`Ask now uses ${model} · Scripted.`)).toBeVisible();
}

async function addPage(page: Page, workspace: string, title: string, text: string) {
  await page.goto(workspace + "/brain/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Text").fill(text);
  await page.getByRole("button", { name: "Save page" }).click();
  await expect(heading(page, title)).toBeVisible();
}

async function ask(page: Page, question: string) {
  await page.getByRole("link", { name: "Ask", exact: true }).click();
  await expect(page.getByLabel("Question")).toBeFocused();
  await page.keyboard.type(question);
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/brain\/ask\/[^/]+$/u);
}

/** Opens what Ask did, for each part of its work. */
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
  browser,
}) => {
  const mira = await newPerson(browser, "Mira Klein");
  const ana = await newPerson(browser, "Ana Rivera");
  await signUp(mira);
  const workspace = await createWorkspace(mira.page, "Team", "Forma Studio");
  await invite(mira.page, workspace, ana.email);
  await joinAsNewAccount(ana, await linkFor(ana.email));
  await addPage(mira.page, workspace, "Launch plan", "The launch moved because of the supplier.");

  await ana.page.goto(workspace + "/brain");
  await ana.page.getByRole("link", { name: "Ask", exact: true }).click();
  await ana.page.getByLabel("Question").fill("Why did the launch move?");
  await ana.page.getByRole("button", { name: "Send" }).click();
  await expect(ana.page.getByRole("alert")).toContainText("Mira Klein owns this workspace");
  await mira.page.goto(workspace + "/brain/ask");
  await mira.page.getByLabel("Question").fill("Why?");
  await mira.page.getByRole("button", { name: "Send" }).click();
  await mira.page.getByRole("link", { name: "Choose one in Models" }).click();
  await expect(heading(mira.page, "Models")).toBeVisible();
  await connect(mira.page, workspace, "slow-researcher");

  await ana.page.getByRole("button", { name: "Send" }).click();
  await openSteps(ana.page);
  await expect(ana.page.getByText("Searched for “launch” · 1 page")).toBeVisible();
  await expect(ana.page.getByText("Thought 2.")).toBeVisible();
  await expect(ana.page.getByRole("status")).toHaveText("Writing the answer");
  const address = ana.page.url();
  await ana.page.close();

  // Mira owns the workspace and still cannot open it.
  await mira.page.goto(address);
  await expect(heading(mira.page, "This item is unavailable")).toBeVisible();

  const returned = await ana.page.context().newPage();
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

test("Stop keeps the text so far", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const { page } = mira;
  await signUp(mira);
  const workspace = await createWorkspace(page, "Private", "Mira’s notes");
  await connect(page, workspace, "slow-researcher");
  await page.goto(workspace + "/brain");
  await ask(page, "What is slow?");
  await expect(page.getByText("Thought 3.")).toBeVisible();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByRole("status")).toContainText("You stopped this.");
  await page.reload();
  await expect(page.getByText("You stopped this", { exact: true })).toBeVisible();
  await expect(page.getByText(/Thought 3\./u)).toBeVisible();
  await expect(page.getByText("The pages do not say.")).toHaveCount(0);
});

test("a person adds messages, continues a paused question and sees what it cost", async ({
  browser,
}) => {
  const mira = await newPerson(browser, "Mira Klein");
  const { page } = mira;
  await signUp(mira);
  const workspace = await createWorkspace(page, "Private", "Mira’s notes");
  await connect(page, workspace, "steps-4-every-1500");
  const models = await page.context().newPage();
  await models.goto(workspace + "/settings/models");
  await page.goto(workspace + "/brain");
  await ask(page, "What is long?");
  await openSteps(page);
  await expect(page.getByText("Searched for “step 1”")).toBeVisible();
  await page.getByLabel("Message").fill("Only this year");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Only this year")).toBeVisible();
  await expect(page.getByLabel("Message")).toHaveValue("");

  await setBudget(models, "0.0001");
  await expect(models.getByText("The budget is saved.")).toBeVisible();
  await expect(page.getByRole("status")).toContainText("has used its model budget");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert")).toContainText("has used its model budget");
  await setBudget(models, "");
  await expect(models.getByText("Ask has no monthly budget.")).toBeVisible();
  await page.getByLabel("Message").fill("Be brief");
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

test("a long question shows every step and where a summary took over", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const { page } = mira;
  await signUp(mira);
  const workspace = await createWorkspace(page, "Private", "Mira’s notes");
  await connect(page, workspace, "notes-40-within-1200");
  await page.goto(workspace + "/brain");
  await ask(page, "What do the notes say?");
  await expect(page.getByRole("region", { name: "Answer" })).toHaveText("Done after 40 notes.", {
    timeout: 20_000,
  });
  await openSteps(page);
  await expect(page.getByText(/^Searched for/u)).toHaveCount(40);
  await page
    .getByText(/worked with a summary of the first/u)
    .first()
    .click();
  await expect(page.getByText(/Took everything up to note/u).first()).toBeVisible();
});

test("a person asks a follow-up, and finds the conversation again", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const ana = await newPerson(browser, "Ana Rivera");
  await signUp(mira);
  const workspace = await createWorkspace(mira.page, "Team", "Forma Studio");
  await invite(mira.page, workspace, ana.email);
  await joinAsNewAccount(ana, await linkFor(ana.email));
  const text = "The launch moved because of the supplier. Noor decided. ";
  await addPage(mira.page, workspace, "Launch plan", (text + "\n\n").repeat(12));
  await connect(mira.page, workspace, "researcher");

  const { page } = ana;
  await page.goto(workspace + "/brain");
  await ask(page, "Why did the launch move?");
  const answers = page.getByRole("region", { name: "Answer" });
  await expect(answers).toContainText("The launch moved because of the supplier.");
  await page.getByLabel("Message").fill("Who decided that?");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Who decided that?")).toBeInViewport();
  await expect(answers).toHaveCount(2);
  await expect(answers.last()).toContainText("Noor decided.");
  await expect(page.getByText("Used $0.000375.")).toHaveCount(2);
  await expect(page.getByText("Who decided that?")).toBeInViewport();
  await expect(page.getByLabel("Message")).toHaveValue("");
  const address = page.url();

  await page.reload();
  await expect(answers).toHaveCount(2);
  await expect(page.getByText("Who decided that?")).toBeInViewport();
  await openSteps(page);
  await expect(page.getByText("Searched for “launch” · 1 page").first()).toBeVisible();
  await page.getByRole("button", { name: "Read Launch plan" }).last().click();
  await expect(page.getByRole("listitem").getByText("Noor decided.").first()).toBeVisible();

  await page.getByRole("link", { name: "New question" }).click();
  await expect(page.getByLabel("Question")).toBeFocused();
  await expect(page.getByRole("link", { name: "Who decided that?" })).toHaveCount(0);
  await page.getByRole("link", { name: "Why did the launch move?" }).click();
  await expect(page).toHaveURL(address);

  await mira.page.goto(workspace + "/brain");
  await ask(mira.page, "Is this mine?");
  await expect(mira.page.getByRole("region", { name: "Answer" })).not.toBeEmpty();
  await mira.page.getByRole("link", { name: "New question" }).click();
  await expect(mira.page.getByRole("link", { name: "Is this mine?" })).toBeVisible();
  await expect(mira.page.getByRole("link", { name: "Why did the launch move?" })).toHaveCount(0);
});

test("text typed while Ask works is a follow-up once the answer is there", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const { page } = mira;
  await signUp(mira);
  const workspace = await createWorkspace(page, "Private", "Mira’s notes");
  await connect(page, workspace, "steps-1-every-1500");
  // The browser does not hear that the answer is there.
  await page.route(/\/conversations\/[^/]+\/stream$/u, (route) => route.abort());
  await page.route(/\/conversations\/[^/]+$/u, async (route) => {
    await (route.request().method() === "GET" ? route.abort() : route.continue());
  });
  await page.goto(workspace + "/brain");
  await ask(page, "Is it ready?");
  await page.getByLabel("Message").fill("And tomorrow?");
  await expect
    .poll(
      async () => {
        const path = new URL(page.url()).pathname.split("/").at(-1);
        const response = await page.request.get(
          `/api${workspace.replace("/w/", "/workspaces/")}/conversations/${path}`,
        );
        return JSON.stringify(await response.json());
      },
      { timeout: 15_000 },
    )
    .toContain("Done after 1 steps.");
  await page.unrouteAll();
  await page.getByRole("button", { name: "Send" }).click();
  const answers = page.getByRole("region", { name: "Answer" });
  await expect(answers).toHaveText(["Done after 1 steps.", "Done after 1 steps."], {
    timeout: 15_000,
  });
  await expect(page.getByText("And tomorrow?")).toBeVisible();
});

test("the list marks what goes on, shows more and fits a narrow screen", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const { page } = mira;
  await signUp(mira);
  const workspace = await createWorkspace(page, "Private", "Mira’s notes");
  await connect(page, workspace, "steps-0");
  const conversations = `/api${workspace.replace("/w/", "/workspaces/")}/conversations`;
  const headers = { origin: new URL(page.url()).origin };
  const oldest = `${conversations}/${crypto.randomUUID()}`;
  const first = await page.request.put(oldest, { headers, data: { question: "Oldest question" } });
  expect(first.status()).toBe(200);
  for (let number = 2; number <= 21; number += 1) {
    const data = { question: `Question ${number} ` + "W".repeat(80) };
    const path = `${conversations}/${crypto.randomUUID()}`;
    expect((await page.request.put(path, { headers, data })).status()).toBe(200);
  }
  const links = page.getByRole("navigation", { name: "Your conversations" }).getByRole("link");
  await page.goto(workspace + "/brain/ask");
  await expect(links).toHaveCount(20);
  await expect(page.getByRole("img", { name: "Working" })).toHaveCount(0);
  // Moves from the part that is not loaded to the top.
  const data = { id: crypto.randomUUID(), text: "And now?" };
  expect((await page.request.post(oldest + "/messages", { headers, data })).status()).toBe(200);
  await page.getByRole("button", { name: "Show more" }).click();
  await expect(links).toHaveCount(21, { timeout: 10_000 });
  await expect(links.first()).toContainText("Oldest question");

  await connect(page, workspace, "refuses-429-for-60");
  await page.goto(workspace + "/brain/ask");
  await page.getByLabel("Question").fill("Will it answer?");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText("Trying again");
  await page.getByRole("link", { name: "New question" }).click();
  await expect(links.first()).toContainText("Will it answer?");
  await expect(links.first()).toHaveAccessibleName(/Working/u);
  await page.reload();
  await expect(links).toHaveCount(20);
  await page.getByRole("button", { name: "Show more" }).click();
  await expect(links).toHaveCount(22);
  await expect(links.filter({ hasText: "Question 2 W" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show more" })).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test("a late response does not hide what happens now", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  await signUp(mira);
  const { page } = mira;
  const workspace = await createWorkspace(page, "Team", "Forma Studio");
  await connect(page, workspace, "refuses-429-for-60");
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
  await page.goto(workspace + "/brain");
  await ask(page, "Will it answer?");
  await expect(page.getByText("This came late.")).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Trying again");
});
