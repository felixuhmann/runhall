import { expect, test } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";
import { linkFor } from "./mail.ts";
import {
  createWorkspace,
  heading,
  invite,
  joinAsNewAccount,
  loseAnswer,
  newPerson,
  signUp,
} from "./person.ts";

/** Mira owns a team workspace. Ana joined it as a member. */
async function teamOfTwo(browser: Browser) {
  const mira = await newPerson(browser, "Mira Klein");
  const ana = await newPerson(browser, "Ana Rivera");
  await signUp(mira);
  const workspace = await createWorkspace(mira.page, "Team", "Forma Studio");
  await invite(mira.page, workspace, ana.email);
  await joinAsNewAccount(ana, await linkFor(ana.email));
  return { mira: mira.page, ana: ana.page, workspace };
}

const pageList = (page: Page) => page.getByRole("navigation", { name: "Pages" });
const inList = (page: Page, title: string) => pageList(page).getByRole("link", { name: title });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const link = (page: Page, name: string) =>
  page.getByRole("main").getByRole("link", { name, exact: true });
const unavailable = (page: Page) => heading(page, "This item is unavailable");

/** Adds a page below the one that is open, and returns its address. */
async function addPage(page: Page, title: string, text: string) {
  await pageList(page).getByRole("link", { name: "New page" }).click();
  await expect(heading(page, "New page")).toBeVisible();
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Text").fill(text);
  await button(page, "Save page").click();
  await expect(heading(page, title)).toBeVisible();
  return new URL(page.url()).pathname;
}

async function search(page: Page, query: string) {
  const box = page.getByRole("searchbox", { name: "Search pages" });
  await box.fill(query);
  // The heading takes focus when the page loads, so press the key in the box.
  await box.press("Enter");
  await expect(page.getByText(new RegExp(`mentions? “${query}”`, "u"))).toBeVisible();
}

async function restrict(page: Page, address: string) {
  await page.goto(address);
  await link(page, "Access").click();
  await page.getByRole("radio", { name: "Selected people" }).check();
  await button(page, "Save access").click();
}

test("a person writes a page, links to it and follows the link", async ({ browser }) => {
  const { mira, ana, workspace } = await teamOfTwo(browser);
  await mira.getByRole("link", { name: "Company brain" }).click();
  await expect(heading(mira, "Home")).toBeVisible();
  await addPage(mira, "Refunds [2026]", "## Issuing a credit\n\nConfirm the *payment* first.");
  await expect(mira.getByRole("heading", { level: 3, name: "Issuing a credit" })).toBeVisible();

  await inList(mira, "Home").click();
  await expect(link(mira, "Refunds [2026]")).toBeVisible();
  await link(mira, "Edit").click();
  await mira.getByLabel("Text").fill("Start with ");
  await mira.getByLabel("Link a page").selectOption({ label: "Refunds [2026]" });
  await button(mira, "Insert link").click();
  await expect(mira.getByLabel("Text")).toBeFocused();
  await button(mira, "Save page").click();

  await ana.goto(workspace + "/brain");
  await ana.getByRole("paragraph").getByRole("link", { name: "Refunds [2026]" }).click();
  await expect(heading(ana, "Refunds [2026]")).toBeVisible();
  await expect(ana.getByText(/^Everyone at Forma Studio · Edited by Mira Klein/u)).toBeVisible();
});

test("a private workspace keeps pages without choosing readers", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const { page } = mira;
  await signUp(mira);
  await createWorkspace(page, "Private", "Personal");
  await page.getByRole("link", { name: "Brain", exact: true }).click();
  await expect(heading(page, "Home")).toBeVisible();
  await addPage(page, "Ideas", "One");
  await expect(page.getByText(/^Only you · Edited by Mira Klein/u)).toBeVisible();
  await expect(link(page, "Access")).toHaveCount(0);
});

test("restricting a page hides it from others, and opening it brings it back once", async ({
  browser,
}) => {
  const { mira, ana, workspace } = await teamOfTwo(browser);
  await mira.goto(workspace + "/brain");
  const salaries = await addPage(mira, "Salaries", "Everyone earns the same.");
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
  await ana.goto(salaries + "/history/1");
  await expect(unavailable(ana)).toBeVisible();
  await search(ana, "earns");
  await expect(ana.getByText("No page mentions “earns”.")).toBeVisible();

  // A new page below it starts with the same readers, and says so before it is saved.
  await pageList(mira).getByRole("link", { name: "New page" }).click();
  await expect(mira.getByRole("radio", { name: "Selected people" })).toBeChecked();
  await expect(mira.getByRole("checkbox", { name: /Ana Rivera/u })).not.toBeChecked();

  await mira.goto(salaries);
  await link(mira, "Access").click();
  await mira.getByRole("checkbox", { name: /Ana Rivera/u }).check();
  await button(mira, "Save access").click();
  await expect(mira.getByText(/^Only .*Ana Rivera/u)).toBeVisible();
  await ana.goto(home);
  await expect(inList(ana, "Salaries")).toHaveCount(1);
  await search(ana, "earns");
  await expect(link(ana, "Salaries")).toHaveCount(1);
});

test("losing access empties the screen and the page list without a reload", async ({ browser }) => {
  const { mira, ana, workspace } = await teamOfTwo(browser);
  await mira.goto(workspace + "/brain");
  const salaries = await addPage(mira, "Salaries", "Everyone earns the same.");
  const pay = await addPage(mira, "Pay rises", "In spring.");
  await ana.goto(salaries);
  await expect(ana.getByText("Everyone earns the same.")).toBeVisible();

  await restrict(mira, salaries);
  await expect(mira.getByText(/^Only Mira Klein · Edited by/u)).toBeVisible();
  // Coming back to the window asks for the page again.
  await ana.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  await expect(unavailable(ana)).toBeVisible();
  await expect(ana.getByText("Everyone earns the same.")).toHaveCount(0);

  await inList(ana, "Trash").click();
  await expect(heading(ana, "Trash")).toBeVisible();
  await expect(inList(ana, "Salaries")).toHaveCount(0);
  await expect(inList(ana, "Pay rises")).toBeVisible();
  await restrict(mira, pay);
  await expect(mira.getByText(/^Only Mira Klein · Edited by/u)).toBeVisible();
  await search(ana, "spring");
  await expect(inList(ana, "Pay rises")).toHaveCount(0);
});

test("choosing readers after someone else did shows their choice first", async ({ browser }) => {
  const { mira, ana, workspace } = await teamOfTwo(browser);
  await ana.goto(workspace + "/brain");
  const salaries = await addPage(ana, "Salaries", "Everyone earns the same.");
  await mira.goto(salaries + "/access");
  await mira.getByRole("radio", { name: "Selected people" }).check();
  await mira.getByRole("checkbox", { name: /Ana Rivera/u }).check();
  const widening = mira.getByText(/New readers can also open every earlier version/u);
  await expect(widening).toHaveCount(0);

  await restrict(ana, salaries);
  await expect(ana.getByText(/^Only Ana Rivera and Mira Klein/u)).toBeVisible();
  await button(mira, "Save access").click();
  const alert = mira.getByRole("alert");
  await expect(alert).toContainText("Someone else changed who can read this page");
  await expect(alert).toContainText("Only Ana Rivera and Mira Klein");
  await alert.getByRole("button", { name: "Start again from the current access" }).click();
  await expect(alert).toHaveCount(0);
  await expect(mira.getByRole("radio", { name: "Selected people" })).toBeChecked();
  await expect(widening).toHaveCount(0);

  await mira.getByRole("radio", { name: "Everyone at Forma Studio" }).check();
  await expect(widening).toBeVisible();
  await button(mira, "Save access").click();
  await expect(mira.getByText(/^Everyone at Forma Studio · Edited by/u)).toBeVisible();
});

test("text that would break the browser shows as written and can be repaired", async ({
  browser,
}) => {
  const { mira, ana, workspace } = await teamOfTwo(browser);
  await ana.goto(workspace + "/brain");
  const asWritten = "The formatting of this text is too complex to show";
  // The first overflows the stack, the second never ends, and the third is too deep to show.
  const texts = [
    ">".repeat(5000) + " x",
    "*".repeat(50_000) + "a" + "*".repeat(49_999),
    "*a _b ".repeat(1000) + "x" + " b_ a*".repeat(1000),
  ];
  for (const text of texts) {
    await link(ana, "Edit").click();
    await ana.getByLabel("Text").fill(text);
    await button(ana, "Save page").click();
    await expect(ana.getByText(asWritten)).toBeVisible();
    await mira.goto(workspace + "/brain");
    await expect(heading(mira, "Home")).toBeVisible();
    await expect(mira.getByText(asWritten)).toBeVisible();
    await expect(mira.getByRole("main")).toContainText(text);
    await expect(mira.getByRole("link", { name: "Inbox" })).toBeVisible();
  }
  await link(mira, "Edit").click();
  await mira.getByLabel("Text").fill("Welcome **back**");
  await button(mira, "Save page").click();
  await expect(mira.getByRole("strong")).toHaveText("back");
  for (const version of ["Version 2", "Version 3", "Version 4"]) {
    await link(mira, "History").click();
    await link(mira, version).click();
    await expect(mira.getByText(asWritten)).toBeVisible();
  }
});

test("a screen that fails leaves everything around it", async ({ browser }) => {
  const { page, ...mira } = await newPerson(browser, "Mira Klein");
  await signUp({ page, ...mira });
  await page.goto((await createWorkspace(page, "Private", "Personal")) + "/brain");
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
  await breakDates(true);
  await link(page, "History").click();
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
  browser,
}) => {
  const { mira, ana, workspace } = await teamOfTwo(browser);
  await mira.goto(workspace + "/brain");
  const plan = await addPage(mira, "Plan", "We launch on May 4.");
  await ana.goto(plan + "/edit");
  await ana.getByLabel("Text").fill("We launch on May 11.");

  await link(mira, "Edit").click();
  await mira.getByLabel("Text").fill("We launch in June.");
  await button(mira, "Save page").click();
  await expect(mira.getByText("We launch in June.")).toBeVisible();

  await ana.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  await button(ana, "Save page").click();
  const alert = ana.getByRole("alert");
  await expect(alert).toContainText("Mira Klein saved version 2");
  await expect(ana.getByLabel("Text")).toHaveValue("We launch on May 11.");
  const opened = ana.waitForEvent("popup");
  await alert.getByRole("link", { name: /Open the newer version/u }).click();
  await expect((await opened).getByText("We launch in June.")).toBeVisible();
  await alert.getByRole("button", { name: "Save over version 2" }).click();
  await expect(heading(ana, "Plan")).toBeVisible();
  await expect(ana.getByText("We launch on May 11.")).toBeVisible();

  await link(ana, "History").click();
  await expect(ana.getByRole("listitem").filter({ hasText: /^Version/u })).toHaveCount(3);
  await link(ana, "Version 2").click();
  await expect(ana.getByText("This is version 2, not the current one.")).toBeVisible();
  await expect(ana.getByText("We launch in June.")).toBeVisible();
  await expect(link(ana, "Edit")).toHaveCount(0);
});

test("leaving an unsaved draft asks first", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const { page } = mira;
  await signUp(mira);
  const workspace = await createWorkspace(page, "Team", "Forma Studio");
  await page.goto(workspace + "/brain");
  await link(page, "Edit").click();
  const text = page.getByLabel("Text");
  await text.fill("A long draft");
  const dialog = page.getByRole("dialog", { name: "Leave without saving?" });
  const stay = async () => {
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Keep editing" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(text).toHaveValue("A long draft");
  };

  await page.getByRole("link", { name: "Inbox" }).click();
  await stay();
  await page.goBack();
  await stay();
  await page.getByRole("button", { name: "Sign out" }).click();
  await stay();
  await pageList(page).getByRole("link", { name: "New page" }).click();
  await stay();

  const warned = page.waitForEvent("dialog");
  const closing = page.close({ runBeforeUnload: true });
  const warning = await warned;
  expect(warning.type()).toBe("beforeunload");
  await warning.dismiss();
  await closing;
  await expect(text).toHaveValue("A long draft");

  await link(page, "Cancel").click();
  await dialog.getByRole("button", { name: "Leave without saving" }).click();
  await expect(heading(page, "Home")).toBeVisible();
  await expect(page.getByText("A long draft")).toHaveCount(0);
  await expect(page.getByText(/^Start here/u)).toBeVisible();

  await link(page, "Edit").click();
  await page.getByLabel("Text").fill("Another draft");
  await page.getByRole("button", { name: "Sign out" }).click();
  await dialog.getByRole("button", { name: "Leave without saving" }).click();
  await expect(heading(page, "Sign in")).toBeVisible();
});

test("a page comes back from Trash with its links and the page below it", async ({ browser }) => {
  const { mira, ana, workspace } = await teamOfTwo(browser);
  await mira.goto(workspace + "/brain");
  const handbook = await addPage(mira, "Finance handbook", "Payment terms");
  await addPage(mira, "Invoicing", "Send a purchase order number.");
  await expect(mira.getByRole("navigation", { name: "Breadcrumb" })).toHaveText(
    "Forma Studio/ Home/ Finance handbook/ Invoicing",
  );

  await ana.goto(handbook);
  await button(ana, "Move to Trash").click();
  await ana.getByRole("dialog").getByRole("button", { name: "Move to Trash" }).click();
  await expect(heading(ana, "Trash")).toBeVisible();
  await expect(ana.getByText("30 days left")).toBeVisible();
  await expect(inList(ana, "Finance handbook")).toHaveCount(0);
  await expect(inList(ana, "Invoicing")).toBeVisible();
  await mira.goto(handbook);
  await expect(unavailable(mira)).toBeVisible();
  await search(mira, "payment terms");
  await expect(mira.getByText("No page mentions “payment terms”.")).toBeVisible();

  await ana.getByRole("button", { name: "Restore Finance handbook" }).click();
  await expect(ana.getByText("Finance handbook is back in the page list.")).toBeVisible();
  await expect(ana.getByText("Trash is empty.")).toBeVisible();
  await mira.goto(handbook);
  await expect(link(mira, "Invoicing")).toBeVisible();
  await mira.goto(workspace + "/brain");
  await expect(heading(mira, "Home")).toBeVisible();
  await expect(button(mira, "Move to Trash")).toHaveCount(0);
});

test("search finds codes and word forms, and its address can be shared", async ({ browser }) => {
  const { mira, ana, workspace } = await teamOfTwo(browser);
  await mira.goto(workspace + "/brain");
  await addPage(mira, "Checkout retries", "Tracked as BIL-42. We **launched** a fix.");
  await inList(mira, "Home").click();
  await addPage(mira, "Other ticket", "BIL-421 is something else.");
  await search(mira, "BIL-42");
  await expect(mira.getByText("1 page mentions “BIL-42”.")).toBeVisible();
  await expect(mira.locator("mark").first()).toHaveText(/BIL/u);

  await search(mira, "launching");
  await expect(mira.locator("mark")).toHaveText("launched");
  await ana.goto(mira.url());
  await expect(ana.getByRole("searchbox", { name: "Search pages" })).toHaveValue("launching");
  await link(ana, "Checkout retries").click();
  await expect(heading(ana, "Checkout retries")).toBeVisible();
});

test("a page asks no other site for anything", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const { page } = mira;
  await signUp(mira);
  await page.goto((await createWorkspace(page, "Private", "Personal")) + "/brain");
  const hosts = new Set<string>();
  page.on("request", (request) => hosts.add(new URL(request.url()).host));
  await addPage(
    page,
    "Pictures",
    "![Chart](https://tracker.example/x.png)\n\n<img src=https://tracker.example/y.png>\n\n[bad](javascript:alert(1))",
  );
  await expect(link(page, "Image: Chart")).toHaveAttribute("href", "https://tracker.example/x.png");
  await expect(page.getByRole("main").getByRole("img")).toHaveCount(0);
  await expect(link(page, "bad")).toHaveCount(0);
  await page.reload();
  await expect(heading(page, "Pictures")).toBeVisible();
  expect([...hosts]).toEqual([new URL(page.url()).host]);
});

test("a lost answer never saves a page twice", async ({ browser }) => {
  const mira = await newPerson(browser, "Mira Klein");
  const { page } = mira;
  await signUp(mira);
  await page.goto((await createWorkspace(page, "Private", "Personal")) + "/brain");
  await pageList(page).getByRole("link", { name: "New page" }).click();
  await page.getByLabel("Title").fill("Ideas");
  await loseAnswer(page, "**/api/workspaces/*/pages");
  await button(page, "Save page").click();
  await expect(page.getByRole("alert")).toBeVisible();
  await button(page, "Save page").click();
  await expect(heading(page, "Ideas")).toBeVisible();
  await expect(inList(page, "Ideas")).toHaveCount(1);

  await link(page, "Edit").click();
  await page.getByLabel("Text").fill("One");
  await loseAnswer(page, "**/api/workspaces/*/pages/*");
  await button(page, "Save page").click();
  await expect(page.getByRole("alert")).toBeVisible();
  await button(page, "Save page").click();
  await expect(heading(page, "Ideas")).toBeVisible();
  await link(page, "History").click();
  await expect(link(page, "Version 2")).toBeVisible();
  await expect(link(page, "Version 3")).toHaveCount(0);
});
