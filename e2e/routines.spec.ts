import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { newAgent } from "./desk.ts";
import { confirm, newMark, test } from "./person.ts";

const message = (page: Page) => page.getByRole("textbox", { name: "Message", exact: true });
const threads = (page: Page) => page.getByRole("complementary", { name: "Threads" });
/** Beside the chat, or over it on a phone. */
const panel = (page: Page, width: number) =>
  width < 1024
    ? page.getByRole("dialog", { name: "Routine" })
    : page.getByRole("complementary", { name: "Routine" });

const save = (...inputs: Array<object>) =>
  `Calls: ${JSON.stringify(inputs.map((input) => ({ name: "save_routine", input })))}`;
const weekly = (instruction: string) =>
  save({
    name: "Weekly summary",
    instruction,
    when: [
      {
        on: "time",
        days: { week: ["friday"] },
        times: { at: ["16:00"] },
        timeZone: "Europe/Vienna",
      },
    ],
  });

async function say(page: Page, text: string) {
  await message(page).fill(text);
  await page.keyboard.press("Enter");
}

for (const width of [1440, 390]) {
  test(`someone gets a routine in the chat and looks after it beside it, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    const cleo = await newAgent(mira, workspace, "Cleo", "public", "teammate");
    await mira.setViewportSize({ width, height: 900 });
    await mira.goto(`${workspace}/agents/${cleo}`);
    await say(mira, weekly(`Summarize the projects ${newMark()}.`));
    await expect(mira.getByText("Created routine")).toBeVisible();
    await mira.getByRole("link", { name: "Weekly summary" }).first().click();
    const routine = panel(mira, width);
    await expect(routine.getByText("Fridays at 16:00")).toBeVisible();
    await expect(routine.getByText("Vienna time")).toBeVisible();
    await expect(routine.getByText("Everyone with access to Cleo")).toBeVisible();
    await expect(routine.getByText("No runs yet")).toBeVisible();
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    // Ana sees it above the threads, and what Mira does with it. On a small laptop, the panel has room
    // beside the chat only without the threads.
    await ana.setViewportSize({ width: 1280, height: 720 });
    await ana.goto(`${workspace}/agents/${cleo}`);
    const listed = threads(ana).getByRole("region", { name: "Routines" });
    await expect(listed.getByText("Fridays at 16:00")).toBeVisible();
    await routine.getByRole("switch", { name: "Weekly summary" }).click();
    await expect(routine.getByText("Paused", { exact: true })).toBeVisible();
    await expect(listed.getByText("Paused", { exact: true })).toBeVisible();
    await listed.getByRole("switch", { name: "Weekly summary" }).click();
    await expect(routine.getByText(/^Next run: /u)).toBeVisible();

    await routine.getByRole("button", { name: "Run now" }).click();
    await expect(routine.getByText("Done", { exact: true })).toBeVisible();
    await routine.getByRole("link", { name: /^Today, .+ by hand$/u }).click();
    await expect(mira.getByText("Nothing is late.")).toBeVisible();
    await mira.getByRole("button", { name: "Started by hand" }).click();
    await expect(mira.getByText(/^Summarize the projects/u)).toBeVisible();
    // Nobody spoke up in it, so only the thread that Mira wrote is in the list.
    await expect(ana.getByRole("list", { name: "Active" }).getByRole("listitem")).toHaveCount(1);

    await mira.getByRole("link", { name: "Open routine" }).click();
    await routine.getByRole("button", { name: "Edit" }).click();
    await expect(message(mira)).toHaveValue("Edit your routine “Weekly summary”: ");
    await expect(message(mira)).toBeFocused();
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    await listed.getByRole("link", { name: /^Weekly summary/u }).click();
    await panel(ana, 1280).getByRole("button", { name: "Delete" }).click();
    await confirm(ana, "Delete routine");
    await expect(panel(ana, 1280)).toHaveCount(0);
    await expect(listed).toHaveCount(0);
    await expect(mira.getByRole("link", { name: "Open routine" })).toHaveCount(0);
  });
}

test("a routine for one person is theirs, and Edit leaves a shared thread for it", async ({
  team: { mira, ana, workspace },
}) => {
  const cleo = await newAgent(mira, workspace, "Cleo", "public", "teammate");
  await ana.setViewportSize({ width: 1440, height: 900 });
  await ana.goto(`${workspace}/agents/${cleo}?for=me`);
  await say(ana, weekly("Look at my issues."));
  await expect(ana.getByText("Created routine")).toBeVisible();
  await mira.goto(`${workspace}/agents/${cleo}`);
  await expect(threads(mira).getByText("No threads yet")).toBeVisible();
  await expect(threads(mira).getByRole("region", { name: "Routines" })).toHaveCount(0);

  await ana.goto(`${workspace}/agents/${cleo}`);
  await threads(ana).getByRole("region", { name: "Routines" }).getByRole("link").click();
  await expect(panel(ana, 1440).getByText("Only me")).toBeVisible();
  await panel(ana, 1440).getByRole("button", { name: "Edit" }).click();
  await expect(ana).toHaveURL(/\?for=me/u);
  await expect(message(ana)).toHaveValue("Edit your routine “Weekly summary”: ");
  await expect(ana.getByRole("button", { name: /Only me/u })).toBeVisible();
});

/** A routine that runs once, at the minute in which this moment is. */
const once = (instruction: string, at: Date) => ({
  name: "Look again",
  instruction,
  when: [{ on: "once", at: at.toISOString().slice(0, 16), timeZone: "UTC" }],
});
const bar = (page: Page) => page.getByText(/^Cleo comes back /u);

for (const width of [1440, 390]) {
  test(`an agent that will come back says so above the thread until someone cancels it, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    const cleo = await newAgent(mira, workspace, "Cleo", "public", "teammate");
    await mira.setViewportSize({ width, height: 900 });
    await mira.goto(`${workspace}/agents/${cleo}`);
    await say(mira, save(once("Is the invoice paid?", new Date(Date.now() + 24 * 60 * 60_000))));
    await expect(bar(mira)).toHaveText(/^Cleo comes back tomorrow, \d\d:\d\d · Look again$/u);
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await ana.goto(mira.url());
    await expect(bar(ana)).toBeVisible();

    await bar(mira).getByRole("link", { name: "Look again" }).click();
    const routine = panel(mira, width);
    await expect(routine.getByText(/^Once, on .+ at \d\d:\d\d$/u)).toBeVisible();
    await expect(
      routine.getByRole("link", { name: "The thread where someone asked for it" }),
    ).toBeVisible();
    await ana.getByRole("button", { name: "Cancel" }).click();
    await expect(bar(ana)).toHaveCount(0);
    await expect(routine.getByText("Finished", { exact: true })).toBeVisible();

    // Its time is still ahead, so a click takes that back.
    await routine.getByRole("switch", { name: "Look again" }).click();
    await expect(routine.getByText(/^Next run: Tomorrow/u)).toBeVisible();
    await expect(bar(ana)).toBeVisible();
  });
}

test("an agent comes back to the thread at its time, answers once and is finished", async ({
  team: { mira, workspace },
}) => {
  test.slow();
  const cleo = await newAgent(mira, workspace, "Cleo", "public", "teammate");
  await mira.setViewportSize({ width: 1440, height: 900 });
  await mira.goto(`${workspace}/agents/${cleo}`);
  // The next minute, or the one after when that is too near to ask before it.
  const back = once("Is the invoice paid?", new Date(Date.now() + 90_000));
  const other = { ...back, name: "Paused before", answersIn: "new_threads" };
  await say(mira, save(back, other));
  await expect(bar(mira)).toBeVisible();
  // One that is paused when its time passes has nothing left to switch on.
  const listed = threads(mira).getByRole("region", { name: "Routines" });
  await listed.getByRole("switch", { name: other.name }).click();
  await expect(listed.getByText("Paused", { exact: true })).toBeVisible();
  await expect(mira.getByText("Nothing is late.")).toBeVisible({ timeout: 120_000 });
  await expect(bar(mira)).toHaveCount(0);
  await mira.getByRole("button", { name: "Came back by itself" }).click();
  await expect(mira.getByText("Is the invoice paid?", { exact: true })).toBeVisible();

  await mira.getByRole("link", { name: "Look again", exact: true }).click();
  const routine = panel(mira, 1440);
  await expect(routine.getByText("Finished", { exact: true })).toBeVisible();
  await expect(routine.getByRole("switch")).toHaveCount(0);
  await expect(routine.getByRole("link", { name: /^Today, /u })).toHaveCount(1);
  await routine.getByRole("button", { name: "Close routine" }).click();
  // One that is over is not among those that still run.
  await expect(listed.getByRole("listitem")).toHaveCount(1);
  await expect(listed.getByText("Paused", { exact: true })).toBeVisible();
  await expect(listed.getByRole("switch")).toHaveCount(0);
});

test("a thread for one person shows without a reload that its agent came back and asks", async ({
  solo: { page, workspace },
}) => {
  test.slow();
  const cleo = await newAgent(page, workspace, "Cleo", "public", "teammate");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${workspace}/agents/${cleo}?for=me`);
  const questions = [{ question: "Which month?", choices: [] }];
  const asks = `Look.\nCalls: ${JSON.stringify([{ name: "ask_person", input: { questions } }])}`;
  await say(page, save(once(asks, new Date(Date.now() + 75_000))));
  await expect(bar(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Came back by itself" })).toBeVisible({
    timeout: 100_000,
  });
  await expect(page.getByText("Which month?", { exact: true })).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
});
