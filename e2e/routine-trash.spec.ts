import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import { newAgent } from "./desk.ts";
import { addIssue, callApi, confirm, heading, test, workspaceIn } from "./person.ts";
import { act, add, row } from "./routines.ts";

const main = (page: Page) => page.getByRole("main");
const linkIn = (page: Page, name: string) => main(page).getByRole("link", { name, exact: true });

/** The ID of a routine that this person sees. */
async function idOf(page: Page, workspace: string, name: string) {
  const all = await callApi(
    page,
    endpoints.routines,
    { workspaceId: workspaceIn(workspace) },
    null,
  );
  return all.find((routine) => routine.name === name)?.id ?? "";
}

const addPage = async (page: Page, workspace: string, body: string) => {
  const { id } = await callApi(
    page,
    endpoints.createPage,
    { workspaceId: workspaceIn(workspace) },
    { title: "Handbook", body, parentId: null, access: { kind: "everyone" } },
  );
  return `${workspace}/brain/${id}`;
};

const search = async (page: Page, words: string) => {
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder(/^Search pages, issues/u).fill(words);
};

for (const width of [1440, 390]) {
  test(`a routine goes to Trash and comes back paused with its history, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    test.slow();
    const cleo = await newAgent(mira, workspace, "Cleo", "public", "teammate");
    for (const page of [mira, ana]) {
      await page.setViewportSize({ width, height: 900 });
    }
    await add(mira, `${workspace}/agents/${cleo}`, [{ name: "Figures" }]);
    await add(mira, `${workspace}/agents/${cleo}?for=me`, [{ name: "Brief" }]);
    await mira.goto(`${workspace}/agents/routines`);
    await act(mira, "Figures", "Run now");
    await expect(row(mira, "Figures")).toContainText("Done");
    for (const name of ["Figures", "Brief"]) {
      await act(mira, name, "Move to Trash");
      await expect(mira.getByRole("alertdialog")).toContainText("30 days");
      await confirm(mira, "Move to Trash");
      await expect(row(mira, name)).toHaveCount(0);
    }

    await linkIn(mira, "Trash").click();
    await expect(heading(mira, "Trash")).toBeVisible();
    const trashed = main(mira).getByRole("row");
    await expect(trashed).toHaveCount(3);
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    // Only what she could delete is there for Ana, and what she brings back is back for Mira too.
    await ana.goto(`${workspace}/agents/routines/trash`);
    await expect(main(ana).getByRole("row")).toHaveCount(2);
    await ana.getByRole("button", { name: "Restore Figures" }).click();
    await expect(ana.getByText("Trash is empty")).toBeVisible();
    await expect(trashed).toHaveCount(2);
    await mira.goto(`${workspace}/agents/routines`);
    await expect(
      mira.getByRole("region", { name: "Paused", exact: true }).getByRole("listitem"),
    ).toHaveCount(1);
    await row(mira, "Figures").getByRole("link").click();
    await expect(mira.getByRole("list", { name: "Runs" }).getByRole("listitem")).toHaveCount(1);
  });

  test(`people find a routine by a link and by the search, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    test.slow();
    const cleo = await newAgent(mira, workspace, "Cleo", "public", "teammate");
    for (const page of [mira, ana]) {
      await page.setViewportSize({ width, height: 900 });
    }
    await add(mira, `${workspace}/agents/${cleo}`, [
      { name: "Figures", instruction: "Collect the turnover of the bakery." },
    ]);
    await add(mira, `${workspace}/agents/${cleo}?for=me`, [{ name: "Brief" }]);
    const [figures, brief] = [
      await idOf(mira, workspace, "Figures"),
      await idOf(mira, workspace, "Brief"),
    ];
    const text = `See <routine:${figures}> and <routine:${brief}>.`;
    const handbook = await addPage(mira, workspace, text);
    const issue = await addIssue(mira, workspace, { title: "Check", body: text });
    await callApi(
      mira,
      endpoints.createComment,
      { workspaceId: workspaceIn(workspace), number: issue.split("/").at(-1) ?? "" },
      { id: randomUUID(), parentId: null, body: text },
    );

    // Each reads the names of what they can open, wherever it is written.
    for (const [address, count] of [
      [handbook, 1],
      [issue, 2],
    ] as const) {
      await mira.goto(address);
      await expect(linkIn(mira, "Brief")).toHaveCount(count);
      await ana.goto(address);
      await expect(linkIn(ana, "Figures")).toHaveCount(count);
      await expect(linkIn(ana, "A routine you cannot open")).toHaveCount(count);
      await expect(ana.getByText("Brief")).toHaveCount(0);
    }
    await linkIn(ana, "A routine you cannot open").first().click();
    await expect(ana.getByText("This routine is not here")).toBeVisible();

    await search(ana, "turnover");
    const options = ana.getByRole("group", { name: "Routines" }).getByRole("option");
    await expect(options).toHaveCount(1);
    await expect(options.first()).toContainText("Figures");
    await expect(options.locator("mark")).toHaveText("turnover");
    await options.first().click();
    await expect(heading(ana, "Figures")).toBeVisible();

    // The link leads to one in Trash, which whoever could delete it brings back there.
    await act(ana, "Figures", "Move to Trash");
    await confirm(ana, "Move to Trash");
    await mira.goto(issue);
    await expect(linkIn(mira, "A routine you cannot open")).toHaveCount(2);
    await linkIn(mira, "A routine you cannot open").first().click();
    await expect(mira.getByText("Figures is in Trash")).toBeVisible();
    await mira.getByRole("button", { name: "Restore Figures" }).click();
    await expect(heading(mira, "Figures")).toBeVisible();
    await expect(mira.getByText("Paused by Ana Rivera")).toBeVisible();
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test("a pasted address of a routine is a link that follows its name", async ({
  team: { mira, ana, workspace },
}) => {
  const cleo = await newAgent(mira, workspace, "Cleo", "public", "teammate");
  await add(mira, `${workspace}/agents/${cleo}`, [{ name: "Figures" }]);
  const id = await idOf(mira, workspace, "Figures");
  const target = { workspaceId: workspaceIn(workspace), routineId: id };
  const address = `${new URL(mira.url()).origin}${workspace}/agents/routines/${id}`;
  await mira.goto(await addPage(mira, workspace, "Read this"));
  const editor = mira.getByRole("textbox", { name: "Text", exact: true });
  await editor.click();
  await editor.evaluate((box, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    box.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true }));
  }, address);
  await expect(linkIn(mira, "Figures")).toBeVisible();

  await ana.goto(`${workspace}/agents/${cleo}`);
  const rename = [{ name: "save_routine", input: { routineId: id, name: "Turnover" } }];
  await ana
    .getByRole("textbox", { name: "Message", exact: true })
    .fill(`Calls: ${JSON.stringify(rename)}`);
  await ana.keyboard.press("Enter");
  await expect(linkIn(mira, "Turnover")).toBeVisible();
  await callApi(ana, endpoints.trashRoutine, target, null);
  await expect(linkIn(mira, "A routine you cannot open")).toBeVisible();
  await callApi(ana, endpoints.restoreRoutine, target, null);
  await expect(linkIn(mira, "Turnover")).toBeVisible();
});

test("a link to a routine in the chat opens the panel beside it", async ({
  solo: { page, workspace },
}) => {
  const cleo = await newAgent(page, workspace, "Cleo", "public", "teammate");
  await page.setViewportSize({ width: 1440, height: 900 });
  await add(page, `${workspace}/agents/${cleo}`, [{ name: "Figures" }]);
  const id = await idOf(page, workspace, "Figures");
  await page.goto(`${workspace}/agents/${cleo}`);
  const message = page.getByRole("textbox", { name: "Message", exact: true });
  await message.fill(`Why is <routine:${id}> late?`);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/threads\//u);
  const thread = page.url();
  await linkIn(page, "Figures").first().click();
  const panel = page.getByRole("complementary", { name: "Routine" });
  await expect(panel.getByText("Fridays at 16:00")).toBeVisible();
  await expect(page).toHaveURL(`${thread}?routine=${id}`);

  await panel.getByRole("button", { name: "Move to Trash" }).click();
  await confirm(page, "Move to Trash");
  await expect(page.getByText("Figures is in Trash.")).toBeVisible();
  await page.goto(`${thread}?routine=${id}`);
  await panel.getByRole("button", { name: "Restore Figures" }).click();
  await expect(panel.getByText("Paused by you")).toBeVisible();
});
