import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api, endpoints } from "../packages/shared/src/index.ts";
import {
  addCompany,
  addContact,
  addDeal,
  addIssue,
  addProject,
  callApi,
  choose,
  confirm,
  heading,
  test,
  workspaceIn,
} from "./person.ts";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const link = (page: Page, name: string) => page.getByRole("link", { name, exact: true });
const main = (page: Page) => page.getByRole("main");
const region = (page: Page, name: string) => main(page).getByRole("region", { name, exact: true });
const item = (page: Page, words: string) =>
  main(page).getByRole("listitem").filter({ hasText: words });
const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });
const dialog = (page: Page) => page.getByRole("dialog");
const activity = (page: Page) => region(page, "Activity");
const NONE = "No follow-up";
const WITHOUT = "Open deals without a follow-up";

/** So many days from today, where the workspace is. */
const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

const meOf = async (page: Page) => (await callApi(page, api.accounts.me, {}, null)).user.id;

async function pick(page: Page, menu: string, name: string) {
  await button(page, menu).click();
  await page.getByRole("menuitemradio", { name, exact: true }).click();
}
async function setDeal(page: Page, from: string, to: string) {
  await button(page, `Deal: ${from}`).click();
  await page.getByRole("option", { name: to }).click();
}

/** Two customers with a deal each. */
async function setUp(page: Page, workspace: string) {
  const northstar = await addCompany(page, workspace);
  const halden = await addCompany(page, workspace, { name: "Halden Studio" });
  const portal = await addDeal(page, workspace, { companyId: northstar.id });
  const spring = await addDeal(page, workspace, { name: "Spring campaign", companyId: halden.id });
  return {
    northstar,
    halden,
    portal,
    spring,
    pageOf: ({ id }: { id: string }) => `${workspace}/sales/deals/${id}`,
  };
}

test("a follow-up is added with a title, a day and Enter, and is one issue everywhere", async ({
  team: { mira, ana, workspace },
}) => {
  const { spring, pageOf } = await setUp(mira, workspace);
  await ana.goto(`${workspace}/sales/deals`);
  await expect(item(ana, "Spring campaign")).toContainText(NONE);
  await mira.goto(pageOf(spring));
  const followUps = region(mira, "Follow-ups");
  await expect(followUps).toContainText(NONE);
  await mira.getByLabel("What to do next").fill("Send the contract");
  await mira.getByLabel("Due day").fill(day(1));
  await mira.keyboard.press("Enter");
  await expect(followUps.getByRole("listitem")).toHaveCount(1);
  await expect(mira.getByLabel("What to do next")).toHaveValue("");
  await expect(followUps).not.toContainText(NONE);
  await expect(followUps.getByRole("listitem").getByRole("button")).toHaveText([
    /^\d+ [A-Z]/u,
    /Mira Klein/u,
  ]);
  await expect(item(ana, "Spring campaign")).toContainText("Send the contract");

  // It is hers, stands with the customer and the deal, and in the list of Sales.
  await mira.goto(`${workspace}/issues?view=mine`);
  await expect(item(mira, "Send the contract")).toContainText("Halden Studio · Spring campaign");
  await link(mira, "Sales").click();
  await mira.getByRole("link", { name: "My follow-ups" }).click();
  await expect(heading(mira, "My follow-ups")).toBeVisible();
  await expect(region(mira, "Tomorrow")).toContainText("Send the contract");
  await region(mira, "Tomorrow").getByRole("link").click();
  await expect(button(mira, "Deal: Spring campaign")).toBeVisible();
  await expect(main(mira).getByTitle("The customer of its deal")).toHaveText("Halden Studio");
  await pick(mira, "Status: To do", "Done");
  // Closing it anywhere marks the deal.
  await expect(item(ana, "Spring campaign")).toContainText(NONE);
  await mira.getByRole("navigation", { name: "breadcrumb" }).getByText("My follow-ups").click();
  await expect(main(mira)).toContainText("No follow-ups");
});

test("the card shows what is due first, and a late one looks late", async ({
  team: { mira, ana, workspace },
}) => {
  const { spring, pageOf } = await setUp(mira, workspace);
  await addIssue(mira, workspace, { title: "Call them", dealId: spring.id, dueOn: day(7) });
  await addIssue(mira, workspace, { title: "Ask for the logo", dealId: spring.id });
  await ana.goto(`${workspace}/sales/deals`);
  const card = item(ana, "Spring campaign");
  await expect(card).toContainText("Call them");
  await mira.goto(pageOf(spring));
  const lines = region(mira, "Follow-ups").getByRole("listitem");
  await expect(lines).toHaveText([/Call them/u, /Ask for the logo/u]);

  // Day and assignee change in place, and so does finishing it.
  await lines.nth(1).getByRole("button", { name: "Due: No due day" }).click();
  await mira.getByLabel("Due day").last().fill(day(-1));
  await button(mira, "Set day").click();
  await expect(lines).toHaveText([/Ask for the logo/u, /Call them/u]);
  await expect(card).toContainText("Ask for the logo");
  await expect(card.getByText("Overdue since")).toBeAttached();
  await lines.nth(0).getByRole("button", { name: "Assignee: No assignee" }).click();
  await mira.getByRole("menuitemradio", { name: "Ana Rivera" }).click();
  await expect(lines.nth(0)).toContainText("Ana Rivera");

  await ana.goto(`${workspace}/sales/deals?layout=table&order=followUp`);
  await expect(ana.getByRole("row")).toHaveText([/Name/u, /Spring campaign/u, /Customer portal/u]);
  await expect(row(ana, "Customer portal")).toContainText(NONE);
  await button(ana, "Filter").click();
  await ana.getByRole("menuitem", { name: "Follow-up" }).click();
  await ana.getByRole("menuitemcheckbox", { name: "Overdue" }).click();
  await expect(row(ana, "Customer portal")).toHaveCount(0);
  await expect(row(ana, "Spring campaign")).toBeVisible();

  await mira.getByRole("checkbox", { name: "Finish Ask for the logo" }).click();
  await expect(lines).toHaveText([/Call them/u]);
  // It stays there, folded away, and can be opened again.
  await expect(row(ana, "Spring campaign")).toHaveCount(0);
  await button(mira, "1 finished").click();
  await mira.getByRole("checkbox", { name: "Open Ask for the logo again" }).click();
  await expect(button(mira, "1 finished")).toHaveCount(0);
  await expect(lines).toHaveCount(2);
});

for (const width of [1280, 390]) {
  test(`Follow-ups stand by their day, with the deals that have none, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    const { portal, spring } = await setUp(mira, workspace);
    const late = await addIssue(mira, workspace, {
      title: "Send the offer",
      dealId: spring.id,
      dueOn: day(-2),
    });
    await addIssue(mira, workspace, { title: "Not of a deal", dueOn: day(-2) });
    await mira.setViewportSize({ width, height: 820 });
    await mira.goto(`${workspace}/sales/follow-ups?view=all&group=due&order=due`);
    await expect(heading(mira, "Follow-ups")).toBeVisible();
    await expect(region(mira, "Overdue")).toContainText("Send the offer");
    await expect(region(mira, "Overdue")).toContainText("Halden Studio · Spring campaign");
    await expect(main(mira)).not.toContainText("Not of a deal");
    const without = region(mira, WITHOUT);
    await expect(without).toContainText("Customer portal");
    await expect(without).toContainText("Northstar · Lead · no contact yet");

    await button(mira, "Add follow-up to Customer portal").click();
    await expect(dialog(mira)).toContainText("New follow-up");
    await dialog(mira).getByLabel("Title").fill("Call them");
    await expect(button(mira, "Deal: Customer portal")).toBeVisible();
    await expect(button(mira, "Assignee: Mira Klein")).toBeVisible();
    await expect(dialog(mira).getByTitle("The customer of its deal")).toHaveText("Northstar");
    await button(mira, "Create follow-up").click();
    await expect(region(mira, "No day")).toContainText("Call them");
    await expect(without).toHaveCount(0);

    // One without a deal is none.
    await button(mira, "New follow-up").click();
    await dialog(mira).getByLabel("Title").fill("Lost");
    await button(mira, "Create follow-up").click();
    await expect(dialog(mira).getByRole("alert")).toHaveText(
      "Choose the deal that this follows up.",
    );
    await mira.keyboard.press("Escape");
    await button(mira, "Leave without saving").click();

    // An own one of somebody else, and a deal that nobody owns, are not Ana's.
    await ana.goto(`${workspace}/sales/follow-ups?view=mine&group=due&order=due`);
    await expect(main(ana)).toContainText("No follow-ups");
    await callApi(
      ana,
      api.issues.change,
      { workspaceId: workspaceIn(workspace), number: late.split("/").at(-1) ?? "" },
      { property: "assignee", from: null, to: await meOf(ana) },
    );
    await expect(region(ana, "Overdue")).toContainText("Send the offer");
    await callApi(
      mira,
      endpoints.trashDeal,
      { workspaceId: workspaceIn(workspace), dealId: portal.id },
      null,
    );
    await expect(main(mira)).not.toContainText("Call them");
  });
}

test("dragging to a day sets it, and a group of several days takes none", async ({
  team: { mira, workspace },
}) => {
  await addIssue(mira, workspace, { title: "Write the offer", dueOn: day(-1) });
  await addIssue(mira, workspace, { title: "Read the offer", dueOn: day(30) });
  await mira.setViewportSize({ width: 2000, height: 900 });
  await mira.goto(`${workspace}/issues?group=due&layout=board`);
  await expect(region(mira, "Overdue")).toContainText("Write the offer");
  await expect(button(mira, "New issue in Overdue")).toHaveCount(0);
  await expect(button(mira, "New issue in Tomorrow")).toBeVisible();
  await item(mira, "Write the offer").dragTo(region(mira, "Later"));
  await item(mira, "Write the offer").dragTo(region(mira, "Tomorrow"));
  await expect(region(mira, "Tomorrow")).toContainText("Write the offer");
  await expect(region(mira, "Overdue")).toHaveCount(0);
  await item(mira, "Read the offer").dragTo(region(mira, "No day"));
  await expect(region(mira, "No day")).toContainText("Read the offer");
  await button(mira, "New issue in Tomorrow").click();
  await expect(dialog(mira).getByRole("button", { name: /^Due: \d/u })).toBeVisible();
});

test("an issue cannot be in a project and a deal of two customers", async ({
  team: { mira, ana, workspace },
}) => {
  const { northstar, spring, portal } = await setUp(mira, workspace);
  const pilot = await addProject(mira, workspace, {
    name: "Northstar pilot",
    companyId: northstar.id,
  });
  const why =
    "The project Northstar pilot belongs to Northstar and the deal Spring campaign to Halden Studio, so an issue cannot be in both.";
  const path = await addIssue(mira, workspace, { title: "Send the offer", dealId: spring.id });
  await addIssue(mira, workspace, { title: "Fits", dealId: portal.id });
  await addIssue(mira, workspace, {
    title: "Build it",
    assignment: { projectId: pilot.id, milestoneId: null },
  });
  await mira.goto(path);
  await pick(mira, "Project: No project", "Northstar pilot");
  await expect(region(mira, "Properties")).toContainText(why);
  await expect(button(mira, "Project: No project")).toBeVisible();

  // Dragging says it too, and nothing moves.
  await mira.goto(`${workspace}/issues?group=project&layout=board`);
  await item(mira, "Send the offer").dragTo(region(mira, "Northstar pilot"));
  await expect(mira.getByText(why)).toBeVisible();
  await expect(region(mira, "No project")).toContainText("Send the offer");
  await mira.reload();

  // Of several at once only the one that clashes stays.
  await mira.goto(`${workspace}/issues`);
  for (const key of ["FOR-1", "FOR-2"]) {
    await item(mira, key).hover();
    await mira.getByRole("checkbox", { name: `Select ${key}` }).click();
  }
  await mira.keyboard.press("Shift+P");
  await mira.getByRole("option", { name: "Northstar pilot" }).click();
  await expect(mira.getByText("1 of 2 saved")).toBeVisible();
  await expect(mira.getByText(why)).toBeVisible();

  // The other way around, on an issue that is in the project.
  await ana.goto(`${workspace}/issues/3`);
  await setDeal(ana, "No deal", "Spring campaign");
  await expect(region(ana, "Properties")).toContainText(why);
  await setDeal(ana, "No deal", "Customer portal");
  await expect(button(ana, "Deal: Customer portal")).toBeVisible();
  await expect(main(ana).getByTitle("The customer of its project")).toHaveText("Northstar");
  await expect(activity(ana)).toContainText("added it to the deal Customer portal");
});

test("the deal of an issue is chosen, filtered and saved, and goes to Trash and back", async ({
  team: { mira, ana, workspace },
}) => {
  const { halden, spring, pageOf } = await setUp(mira, workspace);
  const ren = await addContact(mira, workspace, { company: { kind: "known", id: halden.id } });
  await callApi(
    mira,
    endpoints.changeDeal,
    { workspaceId: workspaceIn(workspace), dealId: spring.id },
    { property: "contact", contactId: ren.id, isOn: true },
  );
  await addIssue(mira, workspace, { title: "Send the offer" });
  await addIssue(mira, workspace, { title: "Alone" });
  await mira.goto(`${workspace}/issues`);
  await item(mira, "FOR-1").getByRole("link").focus();
  await mira.keyboard.press("Shift+D");
  await mira.keyboard.type("Spring");
  await expect(mira.getByRole("option")).toHaveText(["Spring campaign · Halden Studio"]);
  await mira.keyboard.press("Enter");
  await expect(item(mira, "FOR-1")).toContainText("Spring campaign");
  await button(mira, "Filter").click();
  await mira.getByRole("menuitem", { name: "Deal" }).click();
  await mira.getByRole("option", { name: "Any deal" }).click();
  await mira.keyboard.press("Escape");
  await mira.keyboard.press("Escape");
  await expect(item(mira, "FOR-2")).toHaveCount(0);
  await expect(item(mira, "FOR-1")).toBeVisible();
  await button(mira, "Save view").last().click();
  await dialog(mira).getByLabel("Name").fill("With a deal");
  await dialog(mira).getByRole("button", { name: "Save view" }).click();
  await expect(heading(mira, "With a deal")).toBeVisible();
  await ana.goto(`${workspace}/issues`);
  await ana.getByRole("link", { name: "With a deal" }).click();
  await expect(item(ana, "FOR-1")).toBeVisible();
  await expect(item(ana, "FOR-2")).toHaveCount(0);

  await item(ana, "FOR-1").getByRole("link").click();
  await expect(region(ana, "Contacts of the deal")).toContainText("Ren Ito");
  // One below it is of the same deal.
  await button(ana, "Add sub-issue").click();
  await expect(dialog(ana).getByRole("button", { name: "Deal: Spring campaign" })).toBeVisible();
  await ana.keyboard.press("Escape");
  await mira.goto(`${workspace}/sales/companies/${halden.id}`);
  await expect(region(mira, "Open issues")).toContainText("Send the offer");

  await mira.goto(pageOf(spring));
  await choose(mira, "More actions", "Move to Trash");
  await expect(mira.getByRole("alertdialog")).toContainText("Its follow-ups stay");
  await confirm(mira, "Move to Trash");
  await expect(button(ana, "Deal: No deal")).toBeVisible();
  await expect(button(ana, "Customer: No customer")).toBeVisible();
  await callApi(
    mira,
    endpoints.restoreDeal,
    { workspaceId: workspaceIn(workspace), dealId: spring.id },
    null,
  );
  await expect(button(ana, "Deal: Spring campaign")).toBeVisible();
  await expect(main(ana).getByTitle("The customer of its deal")).toHaveText("Halden Studio");
});
