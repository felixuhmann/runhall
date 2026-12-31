import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import { callApi, heading, test, workspaceIn } from "./person.ts";

const textOf = (page: Page) => page.getByRole("textbox", { name: "Text", exact: true });
const linkIn = (page: Page, name: string) => textOf(page).getByRole("link", { name });

async function addIssue(page: Page, workspace: string, title: string, body = "") {
  const { number } = await callApi(
    page,
    api.issues.create,
    { workspaceId: workspaceIn(workspace) },
    {
      id: randomUUID(),
      title,
      body,
      status: "todo",
      priority: "none",
      assigneeId: null,
      dueOn: null,
      parent: null,
      labelIds: [],
      assignment: null,
      dealId: null,
      companyId: null,
    },
  );
  return number;
}

async function addPage(page: Page, workspace: string, title: string, body: string) {
  const { id } = await callApi(
    page,
    api.pages.create,
    { workspaceId: workspaceIn(workspace) },
    { title, body, parentId: null, access: { kind: "everyone" } },
  );
  return `${workspace}/brain/${id}`;
}

const paste = (page: Page, words: string) =>
  textOf(page).evaluate((box, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    box.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true }));
  }, words);

async function openSearch(page: Page) {
  await page.keyboard.press("ControlOrMeta+k");
  await expect(
    page.getByPlaceholder("Search pages, issues, projects, sales, routines and threads, or go to…"),
  ).toBeFocused();
}

for (const width of [1280, 390]) {
  test(`search opens an issue by its number with the keyboard at ${width}px`, async ({
    solo: { page, workspace },
  }) => {
    await addIssue(page, workspace, "The checkout is late", "The provider answers slowly.");
    await addIssue(page, workspace, "Tell the customers");
    for (const title of ["Monday", "Tuesday", "Wednesday"]) {
      await addPage(page, workspace, title, "We talked about FOR-1.");
    }
    await page.setViewportSize({ width, height: 820 });
    await page.goto(workspace + "/inbox");
    await expect(heading(page, "Inbox")).toBeVisible();
    await openSearch(page);
    const options = page.getByRole("option");
    await page.keyboard.type("for-1");
    await expect(options.first()).toContainText("FOR-1 The checkout is late");
    await expect(options.first()).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("option", { name: /Monday/u })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    // Someone who types on and presses Enter at once does not mean what stood there before.
    await page.keyboard.press("Backspace");
    await page.keyboard.type("2");
    await page.keyboard.press("Enter");
    await expect(options.first()).toContainText("FOR-2 Tell the customers");
    await page.keyboard.press("Enter");
    await expect(heading(page, "FOR-2")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await openSearch(page);
    await page.keyboard.type("provider");
    await expect(page.getByRole("group", { name: "Issues" }).locator("mark")).toHaveText(
      "provider",
    );
  });
}

test("a pasted address of an issue becomes a link that says how it stands now", async ({
  team: { mira, ana, workspace },
}) => {
  const number = await addIssue(ana, workspace, "The checkout is late");
  const target = { workspaceId: workspaceIn(workspace), number: String(number) };
  await mira.goto(await addPage(mira, workspace, "Plan", "First:"));
  const address = `${new URL(mira.url()).origin}${workspace}/issues/${number}?view=all`;
  await textOf(mira).click();
  await mira.keyboard.press("ControlOrMeta+End");
  await mira.keyboard.type(" ");
  await paste(mira, address);
  await expect(linkIn(mira, "To do FOR-1 The checkout is late")).toBeVisible();
  await mira.keyboard.press("ControlOrMeta+s");
  await expect(mira.getByTitle("Saved", { exact: true })).toBeVisible();
  await mira.reload();

  // It follows what a teammate does, without a reload.
  await callApi(ana, api.issues.saveText, target, {
    title: "The checkout was late",
    body: "",
    baseRevision: 1,
  });
  await callApi(ana, api.issues.change, target, {
    property: "status",
    from: "todo",
    to: "done",
  });
  await expect(linkIn(mira, "Done FOR-1 The checkout was late")).toBeVisible();
  await linkIn(mira, "Done FOR-1").click();
  await expect(heading(mira, "FOR-1")).toBeVisible();

  // The text of an issue takes one too, also while someone writes there.
  const other = await addIssue(ana, workspace, "Tell the customers");
  await textOf(mira).click();
  await paste(mira, address.replace(`/issues/${number}`, `/issues/${other}`));
  await expect(linkIn(mira, "To do FOR-2 Tell the customers")).toBeVisible();

  // Links and results carry the prefix of now, also where the tab knows an older one.
  await callApi(mira, api.workspaces.edit, target, {
    name: "Forma Studio",
    timeZone: "UTC",
    issuePrefix: "FRM",
  });
  await expect(linkIn(mira, "To do FRM-2 Tell the customers")).toBeVisible();
  await openSearch(mira);
  await mira.keyboard.type("frm-2");
  await expect(mira.getByRole("option").first()).toContainText("FRM-2 Tell the customers");
  await mira.keyboard.press("Escape");
  await callApi(ana, api.issues.trash, { ...target, number: String(other) }, null);
  await expect(linkIn(mira, "An issue that is gone")).toBeVisible();
});

test("a pasted address of a page becomes a link with its title, on a page and in an issue", async ({
  solo: { page, workspace },
}) => {
  const plan = await addPage(page, workspace, "Plan", "First:");
  const number = await addIssue(page, workspace, "The checkout is late");
  for (const place of [
    await addPage(page, workspace, "Notes", "See"),
    `${workspace}/issues/${number}`,
  ]) {
    await page.goto(place);
    await textOf(page).click();
    await paste(page, `${new URL(page.url()).origin}${plan}`);
    await expect(linkIn(page, "Plan")).toBeVisible();
    await page.keyboard.press("ControlOrMeta+s");
    await expect(page.getByTitle("Saved", { exact: true })).toBeVisible();
    await page.reload();
    await linkIn(page, "Plan").click();
    await expect(heading(page, "Plan")).toBeVisible();
  }
});

test("a selected link to an issue opens with the keyboard, and an address pasted over words keeps them", async ({
  solo: { page, workspace },
}) => {
  const late = await addIssue(page, workspace, "The checkout is late");
  const tell = await addIssue(page, workspace, "Tell the customers");
  await page.goto(await addPage(page, workspace, "Plan", "First:"));
  const addressOf = (number: number) =>
    `${new URL(page.url()).origin}${workspace}/issues/${number}`;
  const openPasted = async (number: number, name: string) => {
    await textOf(page).click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(" ");
    await paste(page, addressOf(number));
    await expect(linkIn(page, name)).toBeVisible();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Alt+Enter");
  };
  await openPasted(late, "To do FOR-1 The checkout is late");
  await expect(heading(page, "FOR-1")).toBeVisible();
  await openPasted(tell, "To do FOR-2 Tell the customers");
  await expect(heading(page, "FOR-2")).toBeVisible();

  await textOf(page).click();
  await page.keyboard.type("the reason");
  await page.keyboard.press("ControlOrMeta+a");
  await paste(page, addressOf(late));
  await expect(linkIn(page, "the reason")).toHaveAttribute("href", addressOf(late));
});

test("many links to issues on one screen ask one question", async ({
  solo: { page, workspace },
}) => {
  const number = await addIssue(page, workspace, "The checkout is late");
  const address = await addPage(page, workspace, "Plan", `<issue:${number}> `.repeat(30));
  let asked = 0;
  page.on("request", (request) => {
    asked += request.url().endsWith("/issues/list") ? 1 : 0;
  });
  await page.clock.install();
  await page.goto(address);
  await expect(linkIn(page, "To do FOR-1 The checkout is late")).toHaveCount(30);
  const before = asked;
  await page.clock.runFor(5000);
  await expect.poll(() => asked).toBeGreaterThan(before);
  expect(asked).toBeLessThanOrEqual(before + 2);

  // Links that come later ask nothing of their own.
  const known = asked;
  // A click in the middle of so many links could open one.
  await textOf(page).focus();
  await page.keyboard.press("ControlOrMeta+End");
  for (let count = 31; count <= 36; count += 1) {
    await paste(page, `${new URL(page.url()).origin}${workspace}/issues/${number}`);
    await expect(linkIn(page, "To do FOR-1 The checkout is late")).toHaveCount(count);
  }
  expect(asked).toBeLessThanOrEqual(known + 2);
});
