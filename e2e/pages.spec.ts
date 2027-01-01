import { expect } from "@playwright/test";
import type { Page, Route } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import {
  addPage,
  allowError,
  callApi,
  choose,
  confirm,
  createWorkspace,
  delayAnswer,
  heading,
  holdRequest,
  loseAnswer,
  newPerson,
  pickModel,
  signUp,
  test,
  workspaceIn,
} from "./person.ts";

const pageList = (page: Page) => page.getByRole("navigation", { name: "Pages" });
const inList = (page: Page, title: string) => pageList(page).getByRole("link", { name: title });
const row = (page: Page, title: string) =>
  pageList(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("link", { name: title }) });
/** A page in the list inside the row of another one. */
const below = (page: Page, parent: string, title: string) =>
  row(page, parent).getByRole("listitem").getByRole("link", { name: title });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const link = (page: Page, name: string) =>
  page.getByRole("main").getByRole("link", { name, exact: true });
/** What stands at the end of a page under this label. */
const relations = (page: Page, label: string) =>
  page.getByRole("region", { name: label }).getByRole("link");
const unavailable = (page: Page) => heading(page, "This item is unavailable");

const textOf = (page: Page) => page.getByRole("textbox", { name: "Text", exact: true });

/** What the server has of the page that is open. */
function stored(page: Page) {
  const { pathname } = new URL(page.url());
  const target = { workspaceId: workspaceIn(pathname), pageId: pathname.split("/").at(-1) ?? "" };
  return callApi(page, api.pages.read, target, null);
}

/** Adds a page from Markdown, as an agent would. Opens it and returns its address. */
async function seedPage(page: Page, title: string, body: string) {
  const workspaceId = workspaceIn(new URL(page.url()).pathname);
  const { id } = await callApi(
    page,
    api.pages.create,
    { workspaceId },
    { title, body, parentId: null, access: { kind: "everyone" } },
  );
  const address = `/w/${workspaceId}/brain/${id}`;
  await page.goto(address);
  await expect(heading(page, title)).toBeVisible();
  return address;
}

/** Puts the caret behind the last word. */
async function write(page: Page, words: string) {
  await textOf(page).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("ControlOrMeta+ArrowDown");
  await page.keyboard.type(words);
}

const pressSave = (page: Page) => page.keyboard.press("ControlOrMeta+s");

async function saveNow(page: Page) {
  await pressSave(page);
  await expect(page.getByTitle("Saved", { exact: true })).toBeVisible();
}

async function search(page: Page, query: string) {
  await button(page, "Search").click();
  await page
    .getByPlaceholder("Search pages, issues, projects, sales, routines and threads, or go to…")
    .fill(query);
}

const more = (page: Page, item: string) => choose(page, "More actions", item);

/** Opens Visibility and chooses who can read the page. */
async function share(page: Page, kind: "Everyone at Forma Studio" | "Selected roles and people") {
  const readers = page.getByRole("combobox", { name: "Who can read this page" });
  // The editor replaces the bar when it has loaded, which would close the list of choices.
  await expect(page.getByLabel("Title", { exact: true })).toBeVisible();
  if (!(await readers.isVisible())) {
    await button(page, "Visibility").click();
  }
  await readers.click();
  await page.getByRole("option", { name: kind }).click();
}

async function restrict(page: Page, address: string) {
  await page.goto(address);
  await share(page, "Selected roles and people");
}

test("a person writes a page, links to it and follows the link", async ({
  team: { mira, ana, workspace },
}) => {
  await mira.goto(workspace + "/inbox");
  await mira.getByRole("link", { name: "Company brain" }).click();
  await expect(heading(mira, "Home")).toBeVisible();
  await addPage(mira, "Refunds [2026]", "Confirm the payment first.");

  await inList(mira, "Home").click();
  await write(mira, " Start with ");
  await mira.keyboard.press("ControlOrMeta+Shift+k");
  await mira.getByPlaceholder("Find a page, or enter a web address…").fill("refunds");
  await mira.keyboard.press("Enter");
  await expect(textOf(mira)).toBeFocused();
  await saveNow(mira);

  await ana.goto(workspace + "/brain");
  await textOf(ana).getByRole("link", { name: "Refunds [2026]" }).click();
  await expect(heading(ana, "Refunds [2026]")).toBeVisible();
  await expect(ana.getByText(/^Everyone at Forma Studio · Edited by Mira Klein/u)).toBeVisible();
});

test("restricting a page hides it from others, and opening it brings it back once", async ({
  team: { mira, ana, workspace },
}) => {
  await mira.goto(workspace + "/brain");
  const salaries = await seedPage(mira, "Salaries", "Everyone earns the same.");
  await ana.goto(salaries);
  await expect(heading(ana, "Salaries")).toBeVisible();
  const home = workspace + "/brain";

  await restrict(mira, salaries);
  await expect(mira.getByText(/^Only Mira Klein · Edited by/u)).toBeVisible();
  await inList(ana, "Home").click();
  await expect(heading(ana, "Home")).toBeVisible();
  await expect(inList(ana, "Salaries")).toHaveCount(0);
  await expect(ana.getByRole("main")).not.toContainText("Salaries");
  await ana.goto(salaries);
  await expect(unavailable(ana)).toBeVisible();
  await expect(ana.getByRole("main")).not.toContainText("Salaries");

  // A new page below it starts with the same readers.
  await mira.keyboard.press("Escape");
  await addPage(mira, "Bonuses", "Once a year.", "Salaries");
  await expect(mira.getByText(/^Only Mira Klein · Edited by/u)).toBeVisible();

  await mira.goto(salaries);
  await more(mira, "Visibility");
  await mira.getByRole("option", { name: /Ana Rivera/u }).click();
  await expect(mira.getByText(/^Only .*Ana Rivera/u)).toBeVisible();
  await ana.goto(home);
  await expect(inList(ana, "Salaries")).toHaveCount(1);
});

test("losing access empties the screen and the page list without a reload", async ({
  team: { mira, ana, workspace },
}) => {
  await mira.goto(workspace + "/brain");
  const salaries = await seedPage(mira, "Salaries", "Everyone earns the same.");
  const pay = await addPage(mira, "Pay rises", "In spring.");
  await ana.goto(salaries);
  await expect(textOf(ana)).toHaveText("Everyone earns the same.");

  await restrict(mira, salaries);
  await expect(mira.getByText(/^Only Mira Klein · Edited by/u)).toBeVisible();
  // Coming back to the window asks for the page again.
  await ana.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  await expect(unavailable(ana)).toBeVisible();
  await expect(ana.getByText("Everyone earns the same.")).toHaveCount(0);

  await ana.getByRole("link", { name: "Trash" }).click();
  await expect(heading(ana, "Trash")).toBeVisible();
  await expect(inList(ana, "Salaries")).toHaveCount(0);
  await expect(inList(ana, "Pay rises")).toBeVisible();
  await restrict(mira, pay);
  await expect(mira.getByText(/^Only Mira Klein · Edited by/u)).toBeVisible();
  await search(ana, "spring");
  await expect(ana.getByText("Nothing found for “spring”.")).toBeVisible();
  await ana.keyboard.press("Escape");
  await inList(ana, "Home").click();
  await expect(heading(ana, "Home")).toBeVisible();
  await expect(inList(ana, "Pay rises")).toHaveCount(0);
});

test("choosing readers after someone else did shows their choice first", async ({
  team: { mira, ana, workspace },
}) => {
  await ana.goto(workspace + "/brain");
  const salaries = await seedPage(ana, "Salaries", "Everyone earns the same.");
  await mira.goto(salaries);
  await button(mira, "Visibility").click();
  await restrict(ana, salaries);
  await expect(ana.getByText(/^Only Ana Rivera and Mira Klein/u)).toBeVisible();

  await share(mira, "Selected roles and people");
  await expect(mira.getByRole("alert")).toContainText("Someone else just changed this.");
  await expect(mira.getByRole("option", { name: /Ana Rivera/u, checked: true })).toBeVisible();
  await share(mira, "Everyone at Forma Studio");
  await expect(mira.getByText(/^Everyone at Forma Studio · Edited by/u)).toBeVisible();
  await expect(mira.getByRole("alert")).toHaveCount(0);
});

test("a role opens a page to its people until they leave it", async ({
  team: { mira, ana, workspace },
}) => {
  await mira.goto(workspace + "/brain");
  const salaries = await seedPage(mira, "Salaries", "Everyone earns the same.");
  await mira.goto(workspace + "/settings/roles");
  await button(mira, "New role").click();
  const dialog = (name: string) => mira.getByRole("dialog", { name });
  await dialog("New role").getByLabel("Name").fill("Finance");
  await dialog("New role")
    .getByRole("option", { name: /Ana Rivera/u })
    .click();
  await button(mira, "Create role").click();
  await expect(mira.getByText("Finance is ready to use.")).toBeVisible();
  await restrict(mira, salaries);
  await mira.getByRole("option", { name: /^Finance/u }).click();
  await expect(mira.getByText(/^Only Finance and Mira Klein · Edited by/u)).toBeVisible();
  await expect(mira.getByRole("option", { name: /^Finance/u, checked: true })).toBeVisible();
  await expect(mira.getByRole("option", { name: /Ana Rivera/u, checked: false })).toBeVisible();

  await ana.goto(salaries);
  await expect(textOf(ana)).toHaveText("Everyone earns the same.");
  await expect(button(ana, "Visibility")).toHaveCount(0);
  await ana.goto(workspace + "/settings/members");
  await expect(ana.getByRole("row", { name: /Ana Rivera/u })).toContainText("Member, Finance");
  await ana.getByRole("link", { name: "Roles" }).click();
  await expect(ana.getByText("Only the owner can change roles.")).toBeVisible();
  await expect(button(ana, "New role")).toHaveCount(0);

  await mira.goto(workspace + "/settings/roles");
  await choose(mira, "Actions for Finance", "Edit");
  await dialog("Edit role")
    .getByRole("option", { name: /Ana Rivera/u, checked: true })
    .click();
  await dialog("Edit role").getByLabel("Name").fill("Accounting");
  await button(mira, "Save").click();
  await expect(
    mira.getByRole("main").getByRole("listitem").filter({ hasText: "Accounting" }),
  ).toContainText("Nobody yet");
  await ana.goto(salaries);
  await expect(unavailable(ana)).toBeVisible();

  await button(mira, "New role").click();
  await dialog("New role").getByLabel("Name").fill("accounting");
  await button(mira, "Create role").click();
  await expect(dialog("New role").getByRole("alert")).toContainText("already has this name");
  await button(mira, "Cancel").click();
  await choose(mira, "Actions for Accounting", "Delete");
  await confirm(mira, "Delete role");
  await expect(mira.getByText("No roles yet")).toBeVisible();
  await mira.goto(salaries);
  await expect(mira.getByText(/^Only Mira Klein · Edited by/u)).toBeVisible();
});

test("a person formats a page with the keyboard and finds it the same after a reload", async ({
  solo: { page, workspace },
}) => {
  await page.goto(workspace + "/brain");
  await addPage(page, "Plan", "");
  const { keyboard } = page;
  await textOf(page).click();
  await keyboard.type("## What changed\nWe **moved** the *launch*.\n- [ ] Tell support\n\n");
  await keyboard.type("/quo");
  await expect(page.getByRole("option", { name: /^Quote/u })).toBeVisible();
  await keyboard.press("Enter");
  await keyboard.type("Better late\n\n/call");
  await expect(page.getByRole("listbox", { name: "Insert" })).toBeVisible();
  await keyboard.press("Enter");
  await keyboard.type("Mind the date\n\n");

  await keyboard.type("/table");
  await keyboard.press("Enter");
  // The dialog is there a moment before it has the keyboard.
  const sizes = page.getByRole("dialog", { name: "Insert a table" });
  await expect(sizes.locator(":focus")).toHaveCount(1);
  await keyboard.press("ArrowLeft");
  await keyboard.press("ArrowUp");
  await keyboard.press("Enter");
  // The editor gets the caret back a moment after the dialog has closed.
  const inFirstCell = () =>
    page.evaluate(() => getSelection()?.anchorNode?.parentElement?.closest("th") !== null);
  await expect(textOf(page)).toBeFocused();
  await expect.poll(inFirstCell).toBe(true);
  for (const words of ["Step", "Days", "Letters", "2"]) {
    await keyboard.type(words);
    await keyboard.press("Tab");
  }
  await keyboard.type("Import");
  await page
    .getByRole("toolbar", { name: "Table" })
    .getByRole("button", { name: "Columns" })
    .click();
  await page.getByRole("menuitem", { name: "Sort by column (A → Z)" }).click();
  await saveNow(page);

  const body = [
    "## What changed",
    "We **moved** the *launch*.",
    "- [ ] Tell support",
    "> Better late",
    "> [!NOTE]\n> Mind the date",
    "| Step | Days |\n| - | - |\n| Import | |\n| Letters | 2 |",
  ].join("\n\n");
  expect((await stored(page)).body).toBe(body);
  await page.reload();
  await expect(page.getByRole("heading", { level: 3, name: "What changed" })).toBeVisible();
  await expect(textOf(page).getByRole("cell")).toHaveText(["Import", "", "Letters", "2"]);
  await textOf(page).getByRole("checkbox").check();
  await saveNow(page);
  expect((await stored(page)).body).toBe(body.replace("[ ]", "[x]"));

  const paste = (type: "text/plain" | "text/html", words: string) =>
    textOf(page).evaluate(
      (box, copied) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData(copied.type, copied.words);
        box.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true }));
      },
      { type, words },
    );
  await addPage(page, "Pasted", "");
  await textOf(page).click();
  await paste("text/plain", "Name\tDays\nAna\t3");
  await textOf(page).getByRole("cell", { name: "3" }).click();
  await paste("text/plain", " or\n4");
  await keyboard.press("ControlOrMeta+Enter");
  await paste("text/plain", "## From Markdown\n\nWith **bold** words");
  await keyboard.press("Enter");
  await paste("text/html", '<b id="docs-internal-guid-1"><p>From <i>Docs</i></p></b>');
  await saveNow(page);
  expect((await stored(page)).body).toBe(
    "| Name | Days |\n| - | - |\n| Ana | 3 or 4 |\n\n## From Markdown\n\nWith **bold** words\n\nFrom *Docs*",
  );
});

test("writing saves by itself, and a selection can be found, replaced and formatted", async ({
  solo: { page, workspace },
}) => {
  await page.goto(workspace + "/brain");
  await seedPage(page, "Notes", "Ana checks the import.");
  await write(page, " Ana writes it down.");
  await expect(page.getByTitle("Saved", { exact: true })).toBeVisible();
  expect((await stored(page)).body).toBe("Ana checks the import. Ana writes it down.");

  await page.keyboard.press("ControlOrMeta+f");
  await page.getByLabel("Find", { exact: true }).fill("ana");
  await expect(page.getByText("1 of 2")).toBeVisible();
  await button(page, "Replace").click();
  await page.getByLabel("Replace with").fill("Noor");
  await button(page, "Replace all").click();
  await page.keyboard.press("Escape");
  await expect(textOf(page)).toHaveText("Noor checks the import. Noor writes it down.");

  await textOf(page)
    .getByText("Noor checks")
    .dblclick({ position: { x: 5, y: 10 } });
  await page
    .getByRole("toolbar", { name: "Selection" })
    .getByRole("button", { name: "Bold" })
    .click();
  await page.getByLabel("Title", { exact: true }).fill("Renamed");
  await saveNow(page);
  expect(await stored(page)).toMatchObject({
    title: "Renamed",
    body: "**Noor** checks the import. Noor writes it down.",
  });
  await expect(inList(page, "Renamed")).toBeVisible();
});

test("text that would break the browser stays Markdown and can be repaired", async ({
  team: { mira, ana, workspace },
}) => {
  await mira.goto(workspace + "/brain");
  await expect(heading(mira, "Home")).toBeVisible();
  const asWritten = "The formatting of this text is too complex to show";
  // Quick to read, but nested too deeply to show.
  const body = "*a _b ".repeat(1000) + "x" + " b_ a*".repeat(1000);
  const home = { workspaceId: workspaceIn(workspace), pageId: workspaceIn(workspace) };
  // Ana's, so that the repair does not take the place of this version.
  await callApi(ana, api.pages.save, home, { title: "Home", body, baseRevision: 1 });
  allowError(mira, "Error: This text is nested too deeply");
  await mira.goto(workspace + "/brain");
  // Finding out that it is too deep takes the machines of GitHub some seconds.
  await expect(mira.getByText(asWritten)).toBeVisible({ timeout: 20_000 });
  await expect(textOf(mira)).toHaveValue(body);
  await expect(mira.getByRole("link", { name: "Inbox" })).toBeVisible();
  await textOf(mira).fill("Welcome **back**");
  await saveNow(mira);
  await more(mira, "History");
  await link(mira, "Version 2").click();
  await expect(mira.getByText(asWritten)).toBeVisible();
  await mira.goto(workspace + "/brain");
  await expect(textOf(mira).getByRole("strong")).toHaveText("back");
});

test("a screen that fails leaves everything around it", async ({ solo: { page, workspace } }) => {
  await page.goto(workspace + "/brain");
  await expect(heading(page, "Home")).toBeVisible();
  const breakDates = (isBroken: boolean) =>
    page.evaluate((broken) => {
      const { prototype } = Intl.DateTimeFormat;
      if (broken) {
        Object.defineProperty(prototype, "formatBefore", {
          ...Object.getOwnPropertyDescriptor(prototype, "format"),
        });
      }
      Object.defineProperty(prototype, "format", {
        configurable: true,
        ...(broken
          ? {
              get: () => {
                throw new Error("Broken on purpose");
              },
            }
          : Object.getOwnPropertyDescriptor(prototype, "formatBefore")),
      });
    }, isBroken);
  await more(page, "History");
  await expect(heading(page, "History")).toBeVisible();
  await page.getByRole("link", { name: "Inbox" }).click();
  await expect(heading(page, "Inbox")).toBeVisible();
  await breakDates(true);
  allowError(page, "Error: Broken on purpose");
  await page.goBack();
  const broken = heading(page, "This screen stopped working");
  await expect(broken).toBeVisible();
  await expect(inList(page, "Home")).toBeVisible();
  await page.getByRole("link", { name: "Inbox" }).click();
  await expect(heading(page, "Inbox")).toBeVisible();
  await page.goBack();
  await expect(broken).toBeVisible();
  await breakDates(false);
  await button(page, "Try again").click();
  await expect(heading(page, "History")).toBeVisible();
});

test("a save that meets a newer version keeps the draft until its writer decides", async ({
  team: { mira, ana, workspace },
}) => {
  await mira.goto(workspace + "/brain");
  const plan = await seedPage(mira, "Plan", "We launch on May 4.");
  await ana.goto(plan);
  await expect(textOf(ana)).toHaveText("We launch on May 4.");

  await textOf(mira).fill("We launch in June.");
  await saveNow(mira);
  await textOf(ana).fill("We launch on May 11.");
  await pressSave(ana);

  const alert = ana.getByRole("alert");
  await expect(alert).toContainText("Mira Klein saved version 2");
  await write(ana, " Or 12.");
  await expect(textOf(ana)).toHaveText("We launch on May 11. Or 12.");
  const opened = ana.waitForEvent("popup");
  await alert.getByRole("link", { name: /Open the newer version/u }).click();
  await expect((await opened).getByText("We launch in June.")).toBeVisible();
  await alert.getByRole("button", { name: "Save over version 2" }).click();
  await expect(alert).toHaveCount(0);
  await expect(ana.getByTitle("Saved", { exact: true })).toBeVisible();
  expect((await stored(ana)).body).toBe("We launch on May 11. Or 12.");

  await more(ana, "History");
  await expect(ana.getByRole("row", { name: /^Version \d/u })).toHaveCount(3);
  await link(ana, "Version 2").click();
  await expect(ana.getByText(/^This is version 2, not the current one\./u)).toBeVisible();
  await expect(ana.getByText("We launch in June.")).toBeVisible();
  await expect(textOf(ana)).toHaveCount(0);

  await ana.goto(plan);
  await write(ana, " Maybe.");
  await saveNow(ana);
  await textOf(mira).fill("We never launch.");
  await pressSave(mira);
  await expect(mira.getByRole("alert")).toContainText("Ana Rivera saved version");
  await button(mira, "Discard my changes").click();
  await expect(textOf(mira)).toHaveText("We launch on May 11. Or 12. Maybe.");
});

/** Coming back to a window loads what it shows again. */
const comeBack = (page: Page) =>
  page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  });

test("a save that is answered late never hides a newer version", async ({
  team: { mira, ana, workspace },
}) => {
  await mira.goto(workspace + "/brain");
  const plan = await seedPage(mira, "Plan", "We launch on May 4.");
  const url = `**/pages/${plan.split("/").at(-1)}`;
  await ana.goto(plan);
  await expect(textOf(ana)).toHaveText("We launch on May 4.");
  const save = await delayAnswer(ana, "PATCH", url);
  await textOf(ana).fill("We launch in June.");
  await pressSave(ana);
  await save.arrived;
  await mira.goto(plan);
  await expect(textOf(mira)).toHaveText("We launch in June.");
  await mira.getByLabel("Title", { exact: true }).fill("Launch plan");
  await textOf(mira).fill("We launch in July.");
  await saveNow(mira);

  // The newer version has arrived when the save ends, and nothing repairs what its answer does.
  await comeBack(ana);
  await expect(heading(ana, "Launch plan")).toBeVisible();
  const reload = await delayAnswer(ana, "GET", url);
  save.release();
  await reload.arrived;
  await expect(heading(ana, "Launch plan")).toBeVisible();
  reload.release();
  await expect(textOf(ana)).toHaveText("We launch in July.");

  // A read that was answered before a save can also arrive after it.
  const old = await delayAnswer(ana, "GET", url);
  await comeBack(ana);
  await old.arrived;
  const answered = ana.waitForResponse((answer) => answer.request().method() === "PATCH");
  await ana.getByLabel("Title", { exact: true }).fill("Autumn plan");
  await pressSave(ana);
  await answered;
  old.release();
  // The save may have cancelled that read, so its answer need not arrive in the window.
  await old.delivered;
  // Long enough to show it.
  await ana.waitForTimeout(200);
  await expect(heading(ana, "Autumn plan")).toBeVisible();
});

test("a save that is answered late brings no page back from Trash", async ({
  team: { mira, ana, workspace },
}) => {
  await mira.goto(workspace + "/brain");
  const plan = await seedPage(mira, "Plan", "We launch on May 4.");
  const pageId = plan.split("/").at(-1) ?? "";
  await ana.goto(plan);
  const save = await delayAnswer(ana, "PATCH", `**/pages/${pageId}`);
  await textOf(ana).fill("We launch in June.");
  await pressSave(ana);
  await save.arrived;
  await callApi(mira, api.pages.trash, { workspaceId: workspaceIn(workspace), pageId }, null);
  const gone = ana.waitForResponse(
    (answer) => answer.url().endsWith(pageId) && answer.status() === 404,
  );
  await comeBack(ana);
  await (await gone).finished();
  save.release();
  await expect(unavailable(ana)).toBeVisible();
});

test("leaving a page saves it first, and asks only when that fails", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const { page } = mira;
  await signUp(mira);
  const workspace = await createWorkspace(page, "Forma Studio");
  const workspaceId = workspaceIn(workspace);
  const plan = await callApi(
    page,
    api.pages.create,
    { workspaceId },
    { title: "Plan", body: "", parentId: null, access: { kind: "everyone" } },
  );
  await page.goto(workspace + "/inbox");
  await page.getByRole("link", { name: "Company brain" }).click();
  await textOf(page).fill("Written in a hurry");
  await page.getByRole("link", { name: "Inbox" }).click();
  await expect(heading(page, "Inbox")).toBeVisible();
  await page.goBack();
  await expect(textOf(page)).toHaveText("Written in a hurry");
  expect((await stored(page)).body).toBe("Written in a hurry");

  await page.route("**/api/workspaces/*/pages/*", (route) =>
    route.request().method() === "PATCH" ? route.abort() : route.continue(),
  );
  await textOf(page).fill("A long draft");
  const dialog = page.getByRole("alertdialog", { name: "Leave without saving?" });
  const stay = async () => {
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Keep editing" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(textOf(page)).toHaveText("A long draft");
  };
  await page.getByRole("link", { name: "Inbox" }).click();
  await stay();
  await page.goBack();
  await stay();
  await choose(page, mira.name, "Sign out");
  await stay();

  const warned = page.waitForEvent("dialog");
  const closing = page.close({ runBeforeUnload: true });
  const warning = await warned;
  expect(warning.type()).toBe("beforeunload");
  await warning.dismiss();
  await closing;
  await expect(textOf(page)).toHaveText("A long draft");

  // The draft was given up, so it does not stand in the way of what the next page has to say.
  await callApi(page, api.pages.trash, { workspaceId, pageId: plan.id }, null);
  await inList(page, "Plan").click();
  await button(page, "Leave without saving").click();
  await expect(unavailable(page)).toBeVisible();

  await inList(page, "Home").click();
  await textOf(page).fill("A long draft");
  await choose(page, mira.name, "Sign out");
  await button(page, "Leave without saving").click();
  await expect(heading(page, "Sign in")).toBeVisible();
});

test("a new page is there at once and waits for its title", async ({
  solo: { page, workspace },
}) => {
  await page.goto(workspace + "/brain");
  await search(page, "new page");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Untitled");
  await expect(page.getByLabel("Title", { exact: true })).toBeFocused();
  await expect(inList(page, "Untitled")).toBeVisible();
  await page.keyboard.type("Ideas");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Sell **umbrellas**");
  await page.getByRole("link", { name: "Inbox" }).click();
  await expect(heading(page, "Inbox")).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Ideas");
  await expect(textOf(page).getByRole("strong")).toHaveText("umbrellas");
  await expect(inList(page, "Untitled")).toHaveCount(0);

  await search(page, "new page");
  // This time the panel has faded out in the very moment in which the page opens.
  await page.evaluate(() => {
    const push = history.pushState.bind(history);
    const opened = new Promise<void>((resolve) => {
      history.pushState = (...entry) => {
        push(...entry);
        resolve();
      };
    });
    const { getAnimations } = Element.prototype;
    Element.prototype.getAnimations = function untilOpened() {
      return getAnimations
        .call(this)
        .map((animation) => Object.defineProperty(animation, "finished", { value: opened }));
    };
  });
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Untitled");
  await expect(page.getByLabel("Title", { exact: true })).toBeFocused();
});

test("a page added with / links to itself by its current title", async ({
  team: { mira, ana, workspace },
}) => {
  await mira.goto(workspace + "/brain");
  const handbook = await addPage(mira, "Handbook", "Read this first:");
  await write(mira, " /page");
  await mira.keyboard.press("Enter");
  await expect(mira.getByLabel("Title", { exact: true })).toHaveValue("Untitled");
  await mira.getByLabel("Title", { exact: true }).fill("Refunds");
  await saveNow(mira);
  await expect(below(mira, "Handbook", "Refunds")).toBeVisible();

  const { pathname } = new URL(mira.url());
  await inList(mira, "Handbook").click();
  await expect(heading(mira, "Handbook")).toBeVisible();
  await expect(textOf(mira)).toHaveText(/^Read this first: Refunds/u);
  await expect(relations(mira, "Related pages")).toHaveText(["Refunds"]);
  await expect(relations(mira, "Parent page")).toHaveCount(0);
  await relations(mira, "Related pages").click();
  await expect(heading(mira, "Refunds")).toBeVisible();
  await expect(relations(mira, "Parent page")).toHaveText(["Handbook"]);
  await expect(relations(mira, "Related pages")).toHaveCount(0);
  await relations(mira, "Parent page").click();
  await expect(heading(mira, "Handbook")).toBeVisible();
  const id = pathname.split("/").at(-1);
  expect((await stored(mira)).body.trim()).toBe(`Read this first: <page:${id}>`);

  await ana.goto(workspace + "/brain");
  await inList(ana, "Refunds").click();
  await ana.getByLabel("Title", { exact: true }).fill("Refunds and credit");
  await saveNow(ana);
  await ana.goto(handbook);
  await textOf(ana).getByText("Read this first").click();
  await textOf(ana).getByRole("link", { name: "Refunds and credit" }).click();
  await expect(heading(ana, "Refunds and credit")).toBeVisible();

  await restrict(mira, pathname);
  await expect(mira.getByText(/^Only Mira Klein · Edited by/u)).toBeVisible();
  await ana.goto(handbook);
  await expect(link(ana, "A page you cannot open")).toBeVisible();
  await expect(relations(ana, "Related pages")).toHaveCount(0);
});

test("pages are ordered and nested by dragging, or from their menu", async ({
  team: { mira, ana, workspace },
}) => {
  await mira.goto(workspace + "/brain");
  for (const title of ["Alpha", "Beta", "Gamma"]) {
    await addPage(mira, title, "");
  }
  const titles = pageList(mira).getByRole("link");
  await expect(titles).toHaveText(["Home", "Alpha", "Beta", "Gamma"]);
  /** Drops one row on another, `at` this part of its height. */
  const drop = async (title: string, target: string, at: number) => {
    const { height = 0 } = (await inList(mira, target).boundingBox()) ?? {};
    const moved = mira.waitForResponse((answer) => answer.url().endsWith("/place"));
    await inList(mira, title).dragTo(inList(mira, target), {
      targetPosition: { x: 40, y: height * at },
    });
    expect((await moved).status()).toBe(200);
  };

  await drop("Gamma", "Alpha", 0.1);
  await expect(titles).toHaveText(["Home", "Gamma", "Alpha", "Beta"]);
  await drop("Alpha", "Beta", 0.5);
  await expect(titles).toHaveText(["Home", "Gamma", "Beta", "Alpha"]);
  await expect(below(mira, "Beta", "Alpha")).toBeVisible();
  await drop("Gamma", "Beta", 0.9);
  await expect(below(mira, "Beta", "Gamma")).toBeVisible();
  await expect(titles).toHaveText(["Home", "Beta", "Gamma", "Alpha"]);

  await inList(mira, "Alpha").click();
  await expect(heading(mira, "Alpha")).toBeVisible();
  await more(mira, "Move to…");
  await expect(mira.getByRole("option", { name: "Alpha" })).toHaveCount(0);
  await mira.getByPlaceholder("Move below…").fill("gam");
  await mira.keyboard.press("Enter");
  await expect(mira.getByText("Alpha is below Gamma now.")).toBeVisible();
  await expect(below(mira, "Gamma", "Alpha")).toBeVisible();
  await expect(mira.getByRole("navigation", { name: "Breadcrumb" })).toHaveText("BetaGammaAlpha");

  // Dropped into the text, a page becomes a link that follows its title.
  await inList(mira, "Beta").dragTo(textOf(mira));
  await expect(textOf(mira).getByRole("link", { name: "Beta" })).toBeVisible();
  await saveNow(mira);
  expect((await stored(mira)).body).toMatch(/^<page:[^>]+>/u);

  await ana.goto(workspace + "/brain");
  await expect(pageList(ana).getByRole("link")).toHaveText(["Home", "Beta", "Gamma", "Alpha"]);
  await expect(below(ana, "Gamma", "Alpha")).toBeVisible();
});

test("a page comes back from Trash with its links and the page below it", async ({
  team: { mira, ana, workspace },
}) => {
  await mira.goto(workspace + "/brain");
  const handbook = await addPage(mira, "Finance handbook", "Payment terms");
  await addPage(mira, "Invoicing", "Send a purchase order number.", "Finance handbook");
  await expect(mira.getByRole("navigation", { name: "Breadcrumb" })).toHaveText(
    "Finance handbookInvoicing",
  );

  await ana.goto(handbook);
  await more(ana, "Move to Trash");
  await confirm(ana, "Move to Trash");
  await expect(heading(ana, "Trash")).toBeVisible();
  await expect(ana.getByText("30 days left")).toBeVisible();
  await expect(inList(ana, "Finance handbook")).toHaveCount(0);
  await expect(inList(ana, "Invoicing")).toBeVisible();
  await mira.goto(handbook);
  await expect(unavailable(mira)).toBeVisible();

  await ana.getByRole("button", { name: "Restore Finance handbook" }).click();
  await expect(ana.getByText("Finance handbook is back in the page list.")).toBeVisible();
  await expect(ana.getByText("Trash is empty")).toBeVisible();
  await mira.goto(handbook);
  await expect(below(mira, "Finance handbook", "Invoicing")).toBeVisible();
  await mira.goto(workspace + "/brain");
  await expect(heading(mira, "Home")).toBeVisible();
  await button(mira, "More actions").click();
  await expect(mira.getByRole("menuitem", { name: "History" })).toBeVisible();
  await expect(mira.getByRole("menuitem", { name: "Move to Trash" })).toHaveCount(0);
});

test("moving a page to Trash saves its text first, or leaves it where it is", async ({
  solo: { page, workspace },
}) => {
  await page.goto(workspace + "/brain");
  const plan = await seedPage(page, "Plan", "We launch on May 4.");
  const url = `**/pages/${plan.split("/").at(-1) ?? ""}`;
  await page.route(url, (route) =>
    route.request().method() === "PATCH" ? route.abort() : route.fallback(),
  );
  await textOf(page).fill("We launch in June.");
  await more(page, "Move to Trash");
  await expect(page.getByText("Plan stays here, because its text is not saved.")).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);

  await page.unroute(url);
  const save = await holdRequest(page, "PATCH", url);
  await textOf(page).fill("We launch in July.");
  await pressSave(page);
  await save.sent;
  await more(page, "Move to Trash");
  await expect(page.getByRole("menuitem", { name: "Move to Trash" })).toHaveCount(0);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  save.release();
  await confirm(page, "Move to Trash");
  await expect(heading(page, "Trash")).toBeVisible();
  await button(page, "Restore Plan").click();
  await expect(page.getByText("Plan is back in the page list.")).toBeVisible();
  await page.goto(plan);
  await expect(textOf(page)).toHaveText("We launch in July.");
});

test("a page goes to Trash with the readers that someone just chose", async ({
  solo: { page, workspace },
}) => {
  await page.goto(workspace + "/brain");
  const plan = await seedPage(page, "Plan", "We launch on May 4.");
  const choice = await holdRequest(page, "PUT", "**/access");
  await share(page, "Selected roles and people");
  await choice.sent;
  await page.keyboard.press("Escape");
  await more(page, "Move to Trash");
  await confirm(page, "Move to Trash");
  await expect(button(page, "Cancel")).toBeDisabled();
  choice.release();
  await expect(heading(page, "Trash")).toBeVisible();
  await button(page, "Restore Plan").click();
  await expect(page.getByText("Plan is back in the page list.")).toBeVisible();
  await page.goto(plan);
  expect((await stored(page)).access.kind).toBe("selected");
});

test("search opens a page from the keyboard", async ({ solo: { page: mira, workspace } }) => {
  await mira.goto(workspace + "/brain");
  await seedPage(mira, "Checkout retries", "We **launched** a fix.");
  await inList(mira, "Home").click();
  await expect(heading(mira, "Home")).toBeVisible();
  await mira.keyboard.press("ControlOrMeta+k");
  await expect(
    mira.getByPlaceholder("Search pages, issues, projects, sales, routines and threads, or go to…"),
  ).toBeFocused();
  await mira.keyboard.type("launching");
  await expect(mira.locator("mark")).toHaveText("launched");
  await mira.keyboard.press("Enter");
  await expect(heading(mira, "Checkout retries")).toBeVisible();
});

test("search keeps the keyboard when the editor loads behind it", async ({
  solo: { page, workspace },
}) => {
  const held: Array<Route> = [];
  await page.route(/page-editor[^/]*\.js$/u, (route) => {
    held.push(route);
  });
  await page.goto(workspace + "/brain");
  await expect(heading(page, "Home")).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  const box = page.getByPlaceholder(
    "Search pages, issues, projects, sales, routines and threads, or go to…",
  );
  await expect(box).toBeFocused();
  await expect.poll(() => held.length).toBeGreaterThan(0);
  await Promise.all(held.map((route) => route.continue()));
  await expect(page.getByLabel("Title", { exact: true })).toBeAttached();
  await page.keyboard.type("home");
  await expect(box).toHaveValue("home");
});

test("a page asks no other site for anything", async ({ solo: { page, workspace } }) => {
  await page.goto(workspace + "/brain");
  const hosts = new Set<string>();
  page.on("request", (request) => hosts.add(new URL(request.url()).host));
  await seedPage(
    page,
    "Pictures",
    "![Chart](https://tracker.example/x.png)\n\n<img src=https://tracker.example/y.png>\n\n[bad](javascript:alert(1))",
  );
  await expect(link(page, "Image: Chart")).toHaveAttribute("href", "https://tracker.example/x.png");
  await expect(page.getByRole("main").getByRole("img")).toHaveCount(0);
  await expect(link(page, "bad")).toHaveCount(0);
  await write(page, " More.");
  await saveNow(page);
  await more(page, "History");
  await link(page, "Version 1").click();
  await expect(link(page, "Image: Chart")).toHaveAttribute("href", "https://tracker.example/x.png");
  await expect(page.getByRole("main").getByRole("img")).toHaveCount(0);
  await expect(link(page, "bad")).toHaveCount(0);
  expect([...hosts]).toEqual([new URL(page.url()).host]);
});

test("a lost answer never saves a change twice", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const { page } = mira;
  await signUp(mira);
  await page.goto((await createWorkspace(page, "Forma Studio")) + "/brain");
  await seedPage(page, "Ideas", "");
  await loseAnswer(page, "**/api/workspaces/*/pages/*");
  await textOf(page).fill("One");
  await pressSave(page);
  await expect(page.getByRole("alert")).toBeVisible();
  await saveNow(page);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(await stored(page)).toMatchObject({ body: "One", revision: 2 });

  // The editor goes away while an answer is on its way and newer text waits behind it.
  const sent: Array<string | null> = [];
  const answers: Array<() => Promise<void>> = [];
  await page.route("**/api/workspaces/*/pages/*", async (route) => {
    sent.push(route.request().postData());
    const response = await route.fetch();
    answers.push(() => route.fulfill({ response }));
  });
  await textOf(page).fill("Two");
  await page.keyboard.press("ControlOrMeta+s");
  await expect.poll(() => answers.length).toBe(1);
  await textOf(page).fill("Three");
  const secondWindow = await page.context().newPage();
  await secondWindow.goto("/workspaces");
  await choose(secondWindow, mira.name, "Sign out");
  await expect(heading(page, "Sign in")).toBeVisible();
  const answered = page.waitForEvent("requestfinished");
  await answers[0]?.();
  await answered;
  await page.reload();
  expect(sent).toHaveLength(1);
});

test("AI goes on with a sentence and changes a selection once someone accepts it", async ({
  team: { mira, ana, workspace },
}) => {
  await mira.goto(workspace + "/brain");
  await seedPage(mira, "Launch", "A very late **very** big launch.");
  await ana.goto(mira.url());

  const passage = textOf(ana).getByText("big launch.");
  const askAi = ana.getByRole("group", { name: "Ask AI" });
  await passage.click({ clickCount: 3 });
  await button(ana, "Ask AI").click();
  await expect(ana.getByLabel("Instruction")).toBeFocused();
  await ana.keyboard.type("Make it shorter");
  await ana.keyboard.press("ControlOrMeta+Enter");
  await expect(askAi.getByRole("alert")).toContainText("There is no default model yet.");
  await ana.keyboard.press("Escape");
  await expect(askAi).toBeHidden();

  const { connectionId } = await pickModel(mira, workspace, "writer");
  const proposal = ana.getByRole("group", { name: "AI proposal" });
  await passage.click({ clickCount: 3 });
  await ana.keyboard.press("ControlOrMeta+.");
  await button(ana, "Make shorter").click();
  await expect(proposal.getByRole("insertion")).toHaveText("A late **very** big launch.");
  await button(ana, "Discard").click();
  await expect(textOf(ana)).toHaveText("A very late very big launch.");

  await ana.keyboard.press("ControlOrMeta+.");
  await button(ana, "Make shorter").click();
  await button(ana, "Accept").click();
  await expect(textOf(ana)).toHaveText("A late very big launch.");

  const provider = { workspaceId: workspaceIn(workspace), connectionId };
  await callApi(mira, api.models.setBudget, provider, { budget: { unit: "usd", amount: 0.0001 } });
  await ana.keyboard.press("ControlOrMeta+.");
  await button(ana, "Make shorter").click();
  await expect(askAi.getByRole("alert")).toContainText("Scripted has used its budget");
  await ana.keyboard.press("Escape");
  await callApi(mira, api.models.setBudget, provider, { budget: null });

  const { id: userId } = (await callApi(ana, api.accounts.me, {}, null)).user;
  const person = { workspaceId: provider.workspaceId, userId };
  const cent = { unit: "usd" as const, amount: 0.0001 };
  await callApi(mira, api.spending.setPersonBudget, person, { budget: cent });
  await ana.keyboard.press("ControlOrMeta+.");
  await button(ana, "Make shorter").click();
  await expect(askAi.getByRole("alert")).toContainText("Ana Rivera has used their budget");
  await ana.keyboard.press("Escape");
  await callApi(mira, api.spending.setPersonBudget, person, { budget: null });

  await write(ana, " It moved");
  await expect(ana.getByText("because the supplier was late.")).toBeVisible();
  await ana.keyboard.press("Tab");
  await saveNow(ana);
  expect((await stored(ana)).body).toBe(
    "A late **very** big launch. It moved because the supplier was late.",
  );

  await button(ana, "AI on").click();
  await expect(button(ana, "AI off")).toBeVisible();
});
