import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import { newAgent } from "./desk.ts";
import { callApi, confirm, test, workspaceIn } from "./person.ts";
import { act, add, connectMail, row } from "./routines.ts";

const sheet = (page: Page, title: "New routine" | "Edit routine") =>
  page.getByRole("dialog", { name: title });
const message = (page: Page) => page.getByRole("textbox", { name: "Message", exact: true });
/** Beside the chat, or over it on a phone. */
const panel = (page: Page, width: number) =>
  page.getByRole(width < 1024 ? "dialog" : "complementary", { name: "Routine", exact: true });

async function pick(page: Page, name: string, option: string | RegExp) {
  await page.getByRole("combobox", { name, exact: true }).click();
  await page.getByRole("option", { name: option }).click();
}
/** Opens the page of a routine and its form there. */
async function edit(page: Page, name: string) {
  await page.getByRole("link", { name, exact: true }).first().click();
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(sheet(page, "Edit routine").getByLabel("Name")).toHaveValue(name);
  return sheet(page, "Edit routine");
}

for (const width of [1440, 390]) {
  test(`someone adds a routine in a form and a teammate edits it, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    test.slow();
    await newAgent(mira, workspace, "Cleo", "public", "teammate");
    const label = { id: randomUUID(), name: "Bug" };
    await callApi(mira, api.labels.create, { workspaceId: workspaceIn(workspace) }, label);
    await mira.setViewportSize({ width, height: 900 });
    await mira.goto(`${workspace}/agents/routines`);
    await mira.getByRole("button", { name: "New routine" }).click();
    const form = sheet(mira, "New routine");
    await expect(form.getByRole("combobox", { name: "Agent" })).toContainText("Cleo");
    await expect(form.getByRole("status")).toHaveText(/^Weekdays at 09:00, .+ First run .+\.$/u);

    // What is missing is said at its field, and the first of them has the focus.
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form.getByLabel("Name")).toBeFocused();
    await expect(form.getByText("Enter a name.")).toBeVisible();
    await expect(form.getByText("Say what to do.")).toBeVisible();
    await form.getByLabel("Name").fill("Bug watch");
    await form.getByLabel("Instruction").fill("Look at the projects.");

    // The sentence and the refusals are those of the API.
    await form.getByRole("button", { name: "Add a time" }).click();
    await expect(form.getByLabel("Time 2", { exact: true })).toBeFocused();
    await form.getByLabel("Time 2", { exact: true }).fill("09:10");
    await expect(form.getByText("Leave at least 15 minutes between two starts.")).toBeVisible();
    await form.getByLabel("Time 2", { exact: true }).fill("14:30");
    await expect(form.getByRole("status")).toContainText("Weekdays at 09:00 and 14:30");
    await form.getByRole("button", { name: "Add another" }).click();
    const second = form.getByRole("group", { name: "Start 2" });
    await second.getByRole("button", { name: "monday" }).click();
    await expect(second.getByText("Choose a day.")).toBeVisible();
    await second.getByRole("combobox", { name: "How it starts" }).click();
    await mira.getByRole("option", { name: "When something happens" }).click();
    await pick(mira, "What happens", "When an issue gets a label");
    await pick(mira, "Label", "Bug");
    await expect(form.getByRole("status")).toContainText("When an issue gets the label Bug");
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    await pick(mira, "Who can use it", /^Everyone/u);
    await form.getByRole("button", { name: /^More/u }).click();
    await form.getByLabel("Number of runs").fill("0");
    await expect(form.getByText("Give a number from 1 to 1000.")).toBeVisible();
    await form.getByLabel("Number of runs").fill("20");
    await form.getByRole("option", { name: /Ana Rivera/u }).click();
    await form.getByRole("button", { name: "Save" }).click();
    await expect(mira).toHaveURL(/\/routines\/[\w-]+$/u);
    await expect(mira.getByRole("heading", { name: "Bug watch", level: 1 })).toBeVisible();
    await expect(mira.getByText("When an issue gets the label Bug")).toBeVisible();
    await expect(mira.getByText("20 runs left")).toBeVisible();
    await expect(mira.getByText(/^(?:You and Ana Rivera|Ana Rivera and You)$/u)).toBeVisible();

    // Ana hears about it, so its runs are hers too. She changes it, and nobody changes whom it is for.
    await ana.setViewportSize({ width, height: 900 });
    await ana.goto(`${workspace}/agents/routines`);
    const edited = await edit(ana, "Bug watch");
    await expect(edited.getByText("Everyone with access to Cleo")).toBeVisible();
    await expect(edited.getByText("A new thread for each run")).toBeVisible();
    await expect(edited.getByRole("combobox", { name: "Who can use it" })).toHaveCount(0);
    await edited.getByLabel("Name").fill("Bugs of the week");
    await edited.getByRole("button", { name: "Save" }).click();
    await expect(edited).toHaveCount(0);
    await expect(ana.getByRole("heading", { name: "Bugs of the week", level: 1 })).toBeVisible();
    await expect(mira.getByRole("heading", { name: "Bugs of the week", level: 1 })).toBeVisible();
  });

  test(`what someone wrote in the form goes along into the chat, at ${width}px`, async ({
    team: { mira, workspace },
  }) => {
    const cleo = await newAgent(mira, workspace, "Cleo", "public", "teammate");
    await newAgent(mira, workspace, "Atlas", "public", "teammate");
    await mira.setViewportSize({ width, height: 900 });
    await mira.goto(`${workspace}/agents/routines`);
    await mira.getByRole("button", { name: "New routine" }).click();
    const form = sheet(mira, "New routine");
    await form.getByRole("button", { name: "Create in chat" }).click();
    await expect(form.getByText("Choose an agent.")).toBeVisible();
    await pick(mira, "Agent", "Cleo");
    await form.getByLabel("Name").fill("Brief");
    await form.getByRole("button", { name: "Create in chat" }).click();
    // Nobody is asked whether to leave, because nothing is lost.
    await expect(mira).toHaveURL(new RegExp(`${cleo}\\?for=me`, "u"));
    await expect(message(mira)).toHaveValue("Create a routine.\nName: Brief");
    await expect(message(mira)).toBeFocused();

    await add(mira, `${workspace}/agents/${cleo}`, [{ name: "Figures" }]);
    await mira.getByRole("link", { name: "Figures", exact: true }).first().click();
    await panel(mira, width).getByRole("button", { name: "Edit" }).click();
    const edited = sheet(mira, "Edit routine");
    await edited.getByLabel("Instruction").fill("Look twice.");
    await edited.getByRole("button", { name: "Change in chat" }).click();
    await expect(edited).toHaveCount(0);
    await expect(message(mira)).toHaveValue(
      "Change your routine “Figures”:\nInstruction: Look twice.",
    );
    await expect(message(mira)).toBeFocused();
  });
}

test("someone chooses in the form what a routine looks at", async ({
  team: { mira, ana, workspace },
}) => {
  test.slow();
  const agentId = await newAgent(mira, workspace, "Cleo", "public", "teammate");
  await connectMail(mira, { workspace, agentId }, [
    { id: "mail-1", from: "Ada", subject: "Invoice" },
  ]);
  await mira.setViewportSize({ width: 390, height: 900 });
  await mira.goto(`${workspace}/agents/routines`);
  await mira.getByRole("button", { name: "New routine" }).click();
  const form = sheet(mira, "New routine");
  await form.getByLabel("Name").fill("New emails");
  await form.getByLabel("Instruction").fill("Sort them.");
  await pick(mira, "How it starts", "When a tool shows something new");
  await expect(form.getByText("Choose what to look at.")).toBeVisible();
  // The one that sends is not among them, because Runhall looks alone.
  await mira.getByRole("combobox", { name: "Tool to look with" }).click();
  await expect(mira.getByRole("option")).toHaveText(["Mail · read"]);
  await mira.getByRole("option", { name: "Mail · read" }).click();
  await expect(form.getByRole("status")).toHaveText(
    "When Mail · read shows something new, every hour.",
  );

  await expect(form.getByText("Fill in Subject.")).toBeVisible();
  await form.getByLabel("Subject").fill("Invoice");
  await pick(mira, "How often", "Every 30 minutes");
  await pick(mira, "Who can use it", /^Everyone/u);
  expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await form.getByRole("button", { name: "Save" }).click();
  // Runhall looks twice at the server before it saves.
  await expect(mira.getByRole("heading", { name: "New emails", level: 1 })).toBeVisible({
    timeout: 45_000,
  });
  const starts = "When Mail · read shows something new, every 30 minutes";
  await expect(mira.getByText(starts)).toBeVisible();
  await expect(mira.getByText("subject: Invoice")).toBeVisible();

  // Ana sees in Edit what it is asked, and her words for it go along into the chat.
  await ana.goto(`${workspace}/agents/routines`);
  const edited = await edit(ana, "New emails");
  await expect(edited.getByLabel("Subject")).toHaveValue("Invoice");
  await edited.getByLabel("Subject").fill("Offer");
  await edited.getByRole("button", { name: "Change in chat" }).click();
  await expect(message(ana)).toHaveValue(
    `Change your routine “New emails”:\nWhen to run: ${starts}, subject: Offer`,
  );
});

test("two people who edit a routine at once lose nothing that they wrote", async ({
  team: { mira, ana, workspace },
}) => {
  test.slow();
  const cleo = await newAgent(mira, workspace, "Cleo", "public", "teammate");
  await add(mira, `${workspace}/agents/${cleo}`, [{ name: "Figures" }]);
  await mira.goto(`${workspace}/agents/routines`);
  const mine = await edit(mira, "Figures");
  await mine.getByLabel("Name").fill("Figures of the week");

  await ana.goto(`${workspace}/agents/routines`);
  await act(ana, "Figures", "Edit");
  const theirs = sheet(ana, "Edit routine");
  await theirs.getByLabel("Instruction").fill("Look twice.");
  await theirs.getByRole("button", { name: "Save" }).click();
  await expect(theirs).toHaveCount(0);

  const changed = mine.getByText("Someone else changed this routine");
  await expect(changed).toBeVisible();
  await expect(mine.getByLabel("Name")).toHaveValue("Figures of the week");
  await expect(mine.getByLabel("Instruction")).toHaveValue("Look twice.");
  await expect(mine.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await mine.getByRole("button", { name: "Save over it" }).click();
  await expect(mine).toHaveCount(0);
  await expect(row(ana, "Figures of the week")).toBeVisible();
  await expect(mira.getByText("Look twice.")).toBeVisible();

  // Closing asks first, and a routine that went to Trash leaves the words to copy.
  await mira.getByRole("button", { name: "Edit" }).click();
  await mine.getByLabel("Instruction").fill("Look three times.");
  await mira.keyboard.press("Escape");
  await expect(mira.getByText("Leave without saving?")).toBeVisible();
  await mira.getByRole("button", { name: "Keep editing" }).click();
  await act(ana, "Figures of the week", "Move to Trash");
  await confirm(ana, "Move to Trash");
  await expect(mine.getByText("This routine is gone", { exact: false })).toBeVisible();
  await expect(mine.getByLabel("Instruction")).toHaveValue("Look three times.");
  await expect(mine.getByRole("button", { name: "Save" })).toHaveCount(0);
  await mine.getByRole("button", { name: "Cancel" }).click();
  await mira.getByRole("button", { name: "Leave without saving" }).click();
  await expect(mine).toHaveCount(0);
  await expect(mira.getByRole("button", { name: "Restore" })).toBeVisible();
});

test("words that someone changed after a lost answer are not lost", async ({
  solo: { page, workspace },
}) => {
  await newAgent(page, workspace, "Cleo", "private", "teammate");
  await page.goto(`${workspace}/agents/routines`);
  await page.getByRole("button", { name: "New routine" }).click();
  const form = sheet(page, "New routine");
  await form.getByLabel("Name").fill("Brief");
  await form.getByLabel("Instruction").fill("Look.");
  await page.route(
    /\/routines$/u,
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  await form.getByLabel("Instruction").fill("Look twice.");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("An earlier try already created “Brief”")).toBeVisible();
  await expect(form.getByLabel("Instruction")).toHaveValue("Look twice.");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Brief", level: 1 })).toBeVisible();
  await expect(page.getByText("Look twice.")).toBeVisible();
});

test("the form works with the keyboard alone", async ({ solo: { page, workspace } }) => {
  await newAgent(page, workspace, "Cleo", "private", "teammate");
  await page.goto(`${workspace}/agents/routines`);
  await page.getByRole("button", { name: "New routine" }).focus();
  const { keyboard } = page;
  await keyboard.press("Enter");
  const form = sheet(page, "New routine");
  await expect(form.getByText("Only me")).toBeVisible();
  await form.getByRole("combobox", { name: "Agent" }).focus();
  await keyboard.press("Tab");
  await keyboard.type("Brief");
  await keyboard.press("Tab");
  await keyboard.type("Look.");
  await keyboard.press("Tab");
  await expect(form.getByRole("combobox", { name: "How it starts" })).toBeFocused();
  await keyboard.press("Enter");
  await expect(page.getByRole("option", { name: "Weekdays", exact: true })).toBeFocused();
  await keyboard.type("Certain");
  await keyboard.press("Enter");
  await expect(form.getByRole("group", { name: "Weekdays" })).toBeVisible();
  await form.getByRole("button", { name: "monday" }).focus();
  await keyboard.press("ArrowRight");
  await keyboard.press("Space");
  await expect(form.getByRole("status")).toContainText("Mondays and Tuesdays at 09:00");
  await form.getByLabel("Name").focus();
  await keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Brief", level: 1 })).toBeVisible();
});
