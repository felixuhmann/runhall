import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import { say, withDesk } from "./desk.ts";
import {
  actOn,
  addCompany,
  addContact,
  addDeal,
  callApi,
  choose,
  confirm,
  delayAnswer,
  heading,
  loseAnswer,
  loseReloads,
  test,
  workspaceIn,
} from "./person.ts";

const dialog = (page: Page) => page.getByRole("dialog");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const column = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const card = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name });
const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });
const link = (page: Page, name: string) => page.getByRole("link", { name, exact: true });
const activity = (page: Page) => page.getByRole("region", { name: "Activity" });
const pick = (page: Page, name: string) =>
  page.getByRole("menuitemradio", { name, exact: true }).click();

async function setAmount(page: Page, label: string, from: string, to: string) {
  await button(page, `${label}: ${from}`).click();
  await page.getByRole("textbox", { name: `${label} in` }).fill(to);
  await page.keyboard.press("Enter");
}

/** The stages of a new workspace, by name. */
async function stagesOf(page: Page, workspace: string) {
  const { stages } = await callApi(
    page,
    api.deals.list,
    { workspaceId: workspaceIn(workspace) },
    null,
  );
  return (name: string) => stages.find((stage) => stage.name === name)?.id ?? "";
}

for (const width of [1280, 390]) {
  test(`a deal is added, valued and moved along the board at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    await mira.setViewportSize({ width, height: 820 });
    const company = await addCompany(mira, workspace);
    const ren = await addContact(mira, workspace, { company: { kind: "known", id: company.id } });
    await callApi(
      mira,
      api.companies.change,
      { workspaceId: workspaceIn(workspace), companyId: company.id },
      { property: "mainContact", from: null, to: ren.id },
    );
    await mira.goto(`${workspace}/sales`);
    await expect(mira.getByText("No deals yet")).toBeVisible();
    await mira.keyboard.press("c");
    await dialog(mira).getByLabel("Name").fill("Customer portal");
    await button(mira, "Create deal").click();
    await expect(dialog(mira).getByRole("alert")).toHaveText(
      "Choose the customer. A deal always has one.",
    );
    await button(mira, "Customer: Choose a customer").click();
    await mira.getByRole("option", { name: "Northstar" }).click();
    await expect(button(mira, "Main contact: Ren Ito")).toBeVisible();
    await setAmount(mira, "Once", "None", "24.000");
    await setAmount(mira, "Monthly", "None", "1,800.50");
    // The answer gets lost, and trying again makes no second one.
    await loseAnswer(mira, "**/deals");
    await button(mira, "Create deal").click();
    await expect(dialog(mira).getByRole("alert")).toBeVisible();
    await button(mira, "Create deal").click();
    await expect(dialog(mira)).toHaveCount(0);
    const value = "€24,000 + €1,800.50 a month";
    await expect(card(mira, "Customer portal")).toHaveCount(1);
    await expect(column(mira, "Lead")).toContainText(value);
    await expect(
      mira.getByText("€24,000 once and €1,800.50 a month in 1 deal", { exact: true }),
    ).toBeVisible();
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    // Wide enough for all four columns, because nothing scrolls while someone drags.
    await ana.setViewportSize({ width: 1800, height: 820 });
    await ana.goto(`${workspace}/sales/deals`);
    await expect(column(ana, "Lead")).toContainText("Customer portal");
    await button(mira, "Actions for Customer portal").click();
    await mira.getByRole("menuitem", { name: "Move to stage" }).click();
    await pick(mira, "Qualified");
    await expect(column(ana, "Qualified")).toContainText("Customer portal");
    await card(ana, "Customer portal").dragTo(column(ana, "Negotiation"));
    await expect(column(ana, "Negotiation")).toContainText(value);
    await card(ana, "Customer portal").getByRole("link").click();
    await expect(heading(ana, "Customer portal")).toBeVisible();
    await expect(activity(ana)).toContainText("Mira Klein added this deal");
    await expect(activity(ana)).toContainText("Mira Klein moved it from Lead to Qualified");
    await expect(activity(ana)).toContainText("Ana Rivera moved it from Qualified to Negotiation");
    await expect(ana.getByRole("region", { name: "Contacts" })).toContainText("Main");
  });
}

test("two people change the same deal, and the second one sees what the first one did", async ({
  team: { mira, ana, workspace },
}) => {
  const company = await addCompany(mira, workspace);
  const stage = await stagesOf(mira, workspace);
  const deal = await addDeal(mira, workspace, { companyId: company.id });
  const target = { workspaceId: workspaceIn(workspace), dealId: deal.id };
  await mira.goto(`${workspace}/sales/deals/${deal.id}`);
  await ana.goto(`${workspace}/sales/deals/${deal.id}`);
  await button(ana, "Stage: Lead").click();
  await callApi(mira, api.deals.change, target, {
    property: "stage",
    from: stage("Lead"),
    to: stage("Proposal"),
  });
  await pick(ana, "Negotiation");
  await expect(ana.getByRole("alert")).toHaveText(
    "Mira Klein moved it from Lead to Proposal. Your change was not saved.",
  );
  await expect(button(ana, "Stage: Proposal")).toBeVisible();
  await expect(activity(ana).getByText(/moved it/u)).toHaveCount(1);

  // The same in a list, where a notice says so.
  await ana.goto(`${workspace}/sales/deals?layout=table`);
  await button(ana, "Stage: Proposal").click();
  await callApi(mira, api.deals.change, target, {
    property: "stage",
    from: stage("Proposal"),
    to: stage("Qualified"),
  });
  await pick(ana, "Negotiation");
  await expect(
    ana.getByText(
      "Customer portal: Mira Klein moved it from Proposal to Qualified. Your change was not saved.",
    ),
  ).toBeVisible();
  await expect(button(ana, "Stage: Qualified")).toBeVisible();

  // Nobody loses a text either.
  await button(mira, "Add description").click();
  await dialog(mira).getByRole("textbox").fill("Invoices **and** tickets");
  await callApi(ana, api.deals.change, target, {
    property: "description",
    from: "",
    to: "Only invoices",
  });
  await button(mira, "Save").click();
  await expect(dialog(mira).getByRole("alert")).toContainText(
    "Ana Rivera changed the description. Your change was not saved.",
  );
  await button(mira, "Save").click();
  await expect(dialog(mira)).toHaveCount(0);
  await expect(mira.getByText("Invoices and tickets")).toBeVisible();
});

test("everything about a deal is changed on its page", async ({
  team: { mira, ana, workspace },
}) => {
  const northstar = await addCompany(mira, workspace);
  await addContact(mira, workspace, { company: { kind: "known", id: northstar.id } });
  await addContact(mira, workspace, { name: "Kai Moreno" });
  const deal = await addDeal(mira, workspace, { companyId: northstar.id, once: 50_000 });
  await ana.goto(`${workspace}/sales/deals/${deal.id}`);
  await mira.goto(`${workspace}/sales/deals/${deal.id}`);
  await setAmount(mira, "Once", "€500", "a lot");
  await expect(mira.getByText("Enter an amount such as 1800 or 1800.50.")).toBeVisible();
  await mira.getByRole("textbox", { name: "Once in" }).fill("18500");
  await mira.keyboard.press("Enter");
  await expect(button(ana, "Once: €18,500")).toBeVisible();
  await button(mira, "Closing: No closing day").click();
  await mira.getByRole("textbox", { name: "Closing day" }).fill("2031-01-29");
  await button(mira, "Set day").click();
  await expect(button(ana, "Closing: 29 Jan 2031")).toBeVisible();
  await button(mira, "Source: No source").click();
  await pick(mira, "Referral");
  await button(mira, "Sent by: Nobody").click();
  await mira.getByRole("option", { name: "Kai Moreno" }).click();
  await expect(button(ana, "Sent by: Kai Moreno")).toBeVisible();
  await button(mira, "Labels: No label").click();
  await mira.getByRole("combobox").fill("Freight");
  await mira.keyboard.press("Enter");
  await expect(button(ana, "Labels: Freight")).toBeVisible();
  await mira.keyboard.press("Escape");
  await button(mira, "Customer: Northstar").click();
  await mira.getByRole("combobox", { name: "Companies" }).fill("Blue Heron");
  await mira.getByRole("option", { name: "Create company “Blue Heron”" }).click();
  await expect(button(ana, "Customer: Blue Heron")).toBeVisible();

  const contacts = mira.getByRole("region", { name: "Contacts" });
  await contacts.getByRole("button", { name: "Add contact" }).click();
  await mira.getByRole("option", { name: /^Ren Ito/u }).click();
  await expect(contacts.getByRole("listitem")).toHaveCount(1);
  await contacts.getByRole("button", { name: "Add contact" }).click();
  await mira.getByRole("option", { name: "New contact at Blue Heron" }).click();
  await dialog(mira).getByLabel("Name").fill("Lea Brandt");
  await button(mira, "Create contact").click();
  await expect(contacts.getByRole("listitem")).toHaveCount(2);
  await choose(mira, "Actions for Lea Brandt", "Make main contact");
  await expect(contacts.getByRole("listitem").filter({ hasText: "Main" })).toContainText(
    "Lea Brandt",
  );
  await choose(mira, "Actions for Lea Brandt", "Remove from this deal");
  await expect(contacts.getByRole("listitem")).toHaveCount(1);
  await expect(contacts.getByText("Main", { exact: true })).toHaveCount(0);

  await choose(mira, "More actions", "Move to Trash");
  await confirm(mira, "Move to Trash");
  await expect(mira.getByText("No deals yet")).toBeVisible();
  await expect(heading(ana, "Customer portal is in Trash")).toBeVisible();
  await button(ana, "Restore Customer portal").click();
  await expect(heading(ana, "Customer portal")).toBeVisible();
});

test("a new deal says that its customer still loads, and does not ask for another", async ({
  solo: { page, workspace },
}) => {
  const { id } = await addCompany(page, workspace);
  const ren = await addContact(page, workspace, { company: { kind: "known", id } });
  await callApi(
    page,
    api.companies.change,
    { workspaceId: workspaceIn(workspace), companyId: id },
    { property: "mainContact", from: null, to: ren.id },
  );
  await page.goto(`${workspace}/settings`);
  const companies = await delayAnswer(page, "GET", "**/companies");
  const contacts = await delayAnswer(page, "GET", "**/contacts");
  await page.goto(`${workspace}/sales/deals?company=${id}`);
  await button(page, "New deal").first().click();
  await dialog(page).getByLabel("Name").fill("Customer portal");
  await expect(button(page, "Customer: Loading companies…")).toBeVisible();
  await button(page, "Create deal").click();
  await expect(dialog(page).getByRole("alert")).toContainText("still loading");
  companies.release();
  await expect(button(page, "Customer: Northstar")).toBeVisible();
  await expect(button(page, "Main contact: Loading contacts…")).toBeVisible();
  contacts.release();
  await expect(button(page, "Main contact: Ren Ito")).toBeVisible();
  await button(page, "Create deal").click();
  // The message about it is an entry of a list too.
  await expect(
    page.getByRole("link", { name: "Northstar Mira Klein Customer portal", exact: false }),
  ).toHaveCount(1);
});

test("a new deal without a customer asks for it, also while the companies load", async ({
  solo: { page, workspace },
}) => {
  const companies = await delayAnswer(page, "GET", "**/companies");
  await page.goto(`${workspace}/sales/deals`);
  await companies.arrived;
  await button(page, "New deal").first().click();
  await dialog(page).getByLabel("Name").fill("Customer portal");
  await button(page, "Create deal").click();
  await expect(dialog(page).getByRole("alert")).toHaveText(
    "Choose the customer. A deal always has one.",
  );
});

test("a new deal needs no list that only gives names", async ({ solo: { page, workspace } }) => {
  const workspaceId = workspaceIn(workspace);
  const { id } = await addCompany(page, workspace);
  const ren = await addContact(page, workspace, { company: { kind: "known", id } });
  await callApi(
    page,
    api.companies.change,
    { workspaceId, companyId: id },
    { property: "mainContact", from: null, to: ren.id },
  );
  const label = { id: randomUUID(), name: "Partner" };
  await callApi(page, api.labels.create, { workspaceId }, label);
  await loseReloads(page, "**/contacts");
  await loseReloads(page, "**/labels");
  await loseReloads(page, "**/companies");
  await page.goto(`${workspace}/sales/deals?company=${id}&label=${label.id}`);
  await button(page, "New deal").first().click();
  await dialog(page).getByLabel("Name").fill("Customer portal");
  await expect(button(page, "Customer: The companies did not load")).toBeVisible();
  await button(page, "Create deal").click();
  await expect(dialog(page).getByRole("alert")).toContainText("The companies did not load");
  await page.unroute("**/companies");
  await expect(button(page, "Customer: Northstar")).toBeVisible();
  await expect(button(page, "Main contact: The contacts did not load")).toBeVisible();
  await button(page, "Create deal").click();
  await expect(dialog(page)).toHaveCount(0);
  const { deals } = await callApi(page, api.deals.list, { workspaceId }, null);
  expect(deals).toMatchObject([{ name: "Customer portal", labels: [label] }]);
  const made = { workspaceId, dealId: deals[0]?.id ?? "" };
  const { mainContact } = await callApi(page, api.deals.read, made, null);
  expect(mainContact?.id).toBe(ren.id);
});

test("an amount that someone types stays when somebody else moves the deal to Trash", async ({
  team: { mira, ana, workspace },
}) => {
  const { id: companyId } = await addCompany(mira, workspace);
  const { id: dealId } = await addDeal(mira, workspace, { companyId, once: 100_000 });
  await ana.goto(`${workspace}/sales/deals/${dealId}`);
  await button(ana, "Once: €1,000").click();
  const amount = ana.getByRole("textbox", { name: "Once in" });
  await amount.fill("2,500");
  let refusals = 0;
  ana.on("response", (answer) => {
    refusals += answer.url().endsWith(`/deals/${dealId}`) && answer.status() === 404 ? 1 : 0;
  });
  await callApi(mira, api.deals.trash, { workspaceId: workspaceIn(workspace), dealId }, null);
  // The page asks again some seconds after it has shown what the first refusal means.
  await expect.poll(() => refusals).toBeGreaterThan(1);
  await expect(amount).toHaveValue("2,500");
  await ana.keyboard.press("Escape");
  await expect(heading(ana, "Customer portal is in Trash")).toBeVisible();
});

test("whoever goes on while a deal is saved stays where they are", async ({
  solo: { page, workspace },
}) => {
  const { id: companyId } = await addCompany(page, workspace);
  const { id: dealId } = await addDeal(page, workspace, { companyId });
  const customer = `${workspace}/sales/companies/${companyId}`;
  await page.goto(customer);
  // Going back to it later stays in the app, where the deletion goes on.
  await page.getByRole("region", { name: "Deals" }).getByRole("link").first().click();
  await expect(heading(page, "Customer portal")).toBeVisible();

  const title = page.getByRole("textbox", { name: "What to do next" });
  const added = await delayAnswer(page, "POST", "**/issues");
  await title.fill("Ask Ren about the board");
  await page.keyboard.press("Enter");
  await added.arrived;
  await button(page, "Add description").focus();
  added.release();
  await expect(title).toHaveValue("");
  await expect(button(page, "Add description")).toBeFocused();

  const trashed = await delayAnswer(page, "DELETE", `**/deals/${dealId}`);
  await choose(page, "More actions", "Move to Trash");
  await confirm(page, "Move to Trash");
  await trashed.arrived;
  await page.goBack();
  await expect(page).toHaveURL(customer);
  trashed.release();
  await expect(page.getByText("Customer portal is in Trash.")).toBeVisible();
  await expect(page).toHaveURL(customer);
});

test("removing a link waits for the change before it", async ({ solo: { page, workspace } }) => {
  const { id: companyId } = await addCompany(page, workspace);
  const { id: dealId } = await addDeal(page, workspace, { companyId });
  await callApi(
    page,
    api.deals.change,
    { workspaceId: workspaceIn(workspace), dealId },
    { property: "link", to: { kind: "web", url: "https://northstar.example", title: "Brief" } },
  );
  await page.goto(`${workspace}/sales/deals/${dealId}`);
  const sent: Array<unknown> = [];
  page.on("request", (request) => {
    if (request.method() === "PATCH" && request.url().endsWith(`/deals/${dealId}`)) {
      sent.push(request.postDataJSON());
    }
  });
  const answer = await delayAnswer(page, "PATCH", `**/deals/${dealId}`);
  await setAmount(page, "Once", "None", "100");
  await answer.arrived;
  await button(page, "Remove the link Brief").click();
  await confirm(page, "Remove link");
  await expect(
    page.getByRole("alertdialog").getByRole("button", { name: "Remove link" }),
  ).toBeDisabled();
  expect(sent).toHaveLength(1);
  answer.release();
  // Behind the dialog nothing has a role, so the link is looked for once it is closed.
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(link(page, "Brief")).toHaveCount(0);
  expect(sent).toHaveLength(2);
});

test("board and table show the same deals and the same sum, with the keyboard too", async ({
  team: { mira, ana, workspace },
}) => {
  const { user } = await callApi(ana, api.accounts.me, {}, null);
  const stage = await stagesOf(mira, workspace);
  const { id: companyId } = await addCompany(mira, workspace);
  const his = { companyId, ownerId: user.id };
  await addDeal(mira, workspace, { ...his, name: "Website", once: 1_850_000, monthly: 45_000 });
  await addDeal(mira, workspace, {
    ...his,
    name: "Shop",
    once: 1_200_050,
    stageId: stage("Proposal"),
  });
  await addDeal(mira, workspace, { ...his, name: "Care plan", monthly: 240_000 });
  const halden = await addCompany(mira, workspace, { name: "Halden Studio" });
  await addDeal(mira, workspace, { companyId: halden.id, name: "Not hers", once: 100 });
  await ana.goto(`${workspace}/sales/deals`);
  await expect(ana.getByText(/in 4 deals$/u)).toBeVisible();
  await ana.keyboard.press("f");
  await ana.getByRole("menuitem", { name: "Owner" }).click();
  await ana.getByRole("menuitemcheckbox", { name: "Ana Rivera" }).click();
  await ana.keyboard.press("Escape");
  await ana.keyboard.press("Escape");
  await button(ana, "Order: Closing day").click();
  await pick(ana, "Value");
  const sum = "€30,500.50 once and €2,850 a month in 3 deals";
  await expect(ana.getByText(sum, { exact: true })).toBeVisible();
  await expect(column(ana, "Lead")).toContainText("€18,500 + €2,850 a month");
  await expect(column(ana, "Lead").getByRole("listitem")).toHaveText([/Care plan/u, /Website/u]);
  await ana.keyboard.press("v");
  await expect(ana.getByText(sum, { exact: true })).toBeVisible();
  await expect(ana.getByRole("row")).toHaveText([/Name/u, /Care plan/u, /Website/u, /Shop/u]);
  await ana.keyboard.press("j");
  await ana.keyboard.press("j");
  await expect(link(ana, "Website")).toBeFocused();
  await ana.keyboard.press("Enter");
  await expect(heading(ana, "Website")).toBeVisible();
  await expect(ana.getByText("2 of 3", { exact: true })).toBeVisible();
  await ana.keyboard.press("j");
  await expect(heading(ana, "Shop")).toBeVisible();
  await ana
    .getByRole("navigation", { name: "breadcrumb" })
    .getByRole("link", { name: "Deals" })
    .click();
  await expect(ana.getByText(sum, { exact: true })).toBeVisible();

  await setAmount(ana, "Once", "€12,000.50", "");
  await expect(ana.getByText("€18,500 once and €2,850 a month in 3 deals")).toBeVisible();
  await link(ana, "My deals").click();
  await expect(heading(ana, "My deals")).toBeVisible();
  await expect(ana.getByText(/in 3 deals$/u)).toBeVisible();
  await mira.goto(`${workspace}/sales/deals?view=mine`);
  await expect(mira.getByText("You own no deal")).toBeVisible();

  // A customer is found by name.
  await mira.goto(`${workspace}/sales/deals`);
  await expect(mira.getByText(/in 4 deals$/u)).toBeVisible();
  await mira.keyboard.press("f");
  await mira.getByRole("menuitem", { name: "Customer" }).click();
  await expect(mira.getByRole("combobox", { name: "Customer" })).toBeFocused();
  await mira.keyboard.type("hal");
  await expect(mira.getByRole("option")).toHaveText(["Halden Studio"]);
  await mira.keyboard.press("Enter");
  await mira.keyboard.press("Escape");
  await mira.keyboard.press("Escape");
  await expect(mira.getByText("€1 once in 1 deal", { exact: true })).toBeVisible();
});

test("a company shows its deals and takes them to Trash", async ({
  team: { mira, ana, workspace },
}) => {
  const { id } = await addCompany(mira, workspace);
  await addContact(mira, workspace, { company: { kind: "known", id } });
  const deal = await addDeal(mira, workspace, { companyId: id, once: 950_000 });
  await ana.goto(`${workspace}/sales/deals/${deal.id}`);
  await mira.goto(`${workspace}/sales/companies/${id}`);
  const deals = mira.getByRole("region", { name: "Deals" });
  await expect(deals.getByRole("listitem")).toHaveText(/Customer portal.*Lead.*€9,500/u);
  await deals.getByRole("button", { name: "New deal" }).click();
  await expect(button(mira, "Customer: Northstar")).toBeVisible();
  await dialog(mira).getByLabel("Name").fill("Care plan");
  await button(mira, "Create deal").click();
  await expect(deals.getByRole("listitem")).toHaveCount(2);
  await mira.getByRole("tab", { name: "Deals" }).click();
  await expect(mira.getByText("€9,500 once in 2 deals")).toBeVisible();
  // Whose they are stands above them.
  await expect(row(mira, "Customer portal")).not.toContainText("Northstar");
  await mira.getByRole("tab", { name: "Contacts" }).click();
  await expect(row(mira, "Ren Ito")).toBeVisible();
  await mira.getByRole("tab", { name: "Overview" }).click();
  await choose(mira, "More actions", "Move to Trash");
  await expect(mira.getByRole("alertdialog")).toContainText("1 contact and 2 deals go along.");
  await confirm(mira, "Move to Trash");
  await expect(heading(ana, "Customer portal is in Trash")).toBeVisible();
  // Without its customer it cannot come back alone.
  await button(ana, "Restore Customer portal").click();
  await expect(ana.getByText(/^Its company is in Trash/u)).toBeVisible();
  await mira.goto(`${workspace}/sales/trash`);
  await expect(row(mira, "Customer portal")).toContainText("Deal · went along with Northstar");
  await button(mira, "Restore Northstar").click();
  await expect(mira.getByText("Trash is empty")).toBeVisible();
  await expect(heading(ana, "Customer portal")).toBeVisible();
});

test("stages and the currency are managed in Settings, and no deal gets lost", async ({
  team: { mira, ana, workspace },
}) => {
  const stage = await stagesOf(mira, workspace);
  const { id: companyId } = await addCompany(mira, workspace);
  const stageId = stage("Qualified");
  await addDeal(mira, workspace, { companyId, stageId, once: 100_000 });
  await addDeal(mira, workspace, { companyId, stageId, name: "Care plan" });
  await ana.goto(`${workspace}/sales/deals`);
  await expect(column(ana, "Qualified").getByRole("listitem")).toHaveCount(2);

  await mira.goto(`${workspace}/settings/sales`);
  const stages = mira.getByRole("list", { name: "Stages" }).getByRole("listitem");
  await expect(stages).toHaveText([/Lead/u, /Qualified2 deals/u, /Proposal/u, /Negotiation/u]);
  await choose(mira, "Actions for Qualified", "Delete");
  await expect(mira.getByRole("alertdialog")).toContainText("Its 2 deals go to another stage.");
  await button(mira, "Stage: Lead").click();
  await pick(mira, "Proposal");
  await confirm(mira, "Delete stage");
  await expect(stages).toHaveText([/Lead0 deals/u, /Proposal2 deals/u, /Negotiation0 deals/u]);
  await expect(column(ana, "Proposal").getByRole("listitem")).toHaveCount(2);
  await expect(column(ana, "Qualified")).toHaveCount(0);

  await button(mira, "New stage").click();
  await dialog(mira).getByLabel("Name").fill("proposal");
  await mira.keyboard.press("Enter");
  await expect(dialog(mira).getByRole("alert")).toHaveText("Another stage already has this name.");
  await dialog(mira).getByLabel("Name").fill("Won");
  await mira.keyboard.press("Enter");
  await expect(dialog(mira)).toContainText("Won and Lost are the ends of every deal.");
  await dialog(mira).getByLabel("Name").fill("Contract");
  await mira.keyboard.press("Enter");
  await expect(stages).toHaveCount(4);
  await choose(mira, "Actions for Contract", "Move up");
  await expect(stages).toHaveText([/Lead/u, /Proposal/u, /Contract/u, /Negotiation/u]);
  await stages.filter({ hasText: "Contract" }).dragTo(stages.first(), {
    targetPosition: { x: 200, y: 4 },
  });
  await expect(stages).toHaveText([/Contract/u, /Lead/u, /Proposal/u, /Negotiation/u]);
  await choose(mira, "Actions for Contract", "Rename");
  await dialog(mira).getByLabel("Name").fill("First call");
  await mira.keyboard.press("Enter");
  await expect(ana.locator("[data-group]").first()).toHaveAccessibleName("First call");

  await mira.getByRole("combobox", { name: "Currency" }).click();
  await mira.getByRole("option", { name: "US Dollar ($)", exact: true }).click();
  await expect(ana.getByText("$1,000 once in 2 deals", { exact: true })).toBeVisible();

  // A member can look, and no more.
  await ana.goto(`${workspace}/settings/sales`);
  await expect(ana.getByRole("list", { name: "Stages" })).toContainText("First call");
  await expect(button(ana, "New stage")).toHaveCount(0);
  await expect(button(ana, "Actions for Lead")).toHaveCount(0);
  await expect(ana.getByRole("combobox", { name: "Currency" })).toBeDisabled();
});

test("someone who leaves no longer owns deals, and the question before says so", async ({
  team: { mira, ana, workspace },
}) => {
  const { user } = await callApi(ana, api.accounts.me, {}, null);
  const { id: companyId } = await addCompany(mira, workspace);
  const { id } = await addDeal(mira, workspace, { companyId, ownerId: user.id });
  await actOn(mira, workspace, "Ana Rivera", "Remove");
  await expect(mira.getByRole("alertdialog")).toContainText(
    "Ana Rivera is the owner of 1 deal. It will have no owner.",
  );
  await confirm(mira, "Remove member");
  await expect(row(mira, "Ana Rivera")).toHaveCount(0);
  await mira.goto(`${workspace}/sales/deals/${id}`);
  await expect(button(mira, "Owner: No owner")).toBeVisible();
  await expect(activity(mira)).toContainText(
    "Ana Rivera left the workspace, so this deal has no owner",
  );
});

test("an agent works on deals, and asks before it changes the stages", async ({
  team: { mira, ana, workspace },
}) => {
  const { path } = await withDesk(mira, workspace);
  const { id: companyId } = await addCompany(mira, workspace);
  await mira.goto(path);
  await say(mira, [
    {
      name: "create_deal",
      input: { name: "Customer portal", customer: companyId, once: 24_000 },
    },
  ]);
  await mira.getByRole("button", { name: /^Created 1 deal/u }).press("Enter");
  await mira.getByRole("button", { name: /Created the deal “Customer portal”/u }).press("Enter");
  await mira
    .getByRole("list", { name: "Steps" })
    .getByRole("link", { name: "Open Customer portal" })
    .click();
  await expect(heading(mira, "Customer portal")).toBeVisible();
  await expect(button(mira, "Once: €24,000")).toBeVisible();
  await expect(activity(mira)).toContainText("Desk added this deal");

  await mira.goto(path);
  await say(mira, [
    { name: "change_sales_settings", input: { change: { what: "addStage", name: "Contract" } } },
  ]);
  const request = mira.getByRole("group", { name: /Contract/u });
  await expect(request).toBeVisible();
  await ana.goto(`${workspace}/settings/sales`);
  await expect(ana.getByRole("list", { name: "Stages" }).getByRole("listitem")).toHaveCount(4);
  await request.getByRole("button", { name: "Allow once" }).click();
  await expect(ana.getByRole("list", { name: "Stages" }).getByRole("listitem")).toHaveCount(5);
});
