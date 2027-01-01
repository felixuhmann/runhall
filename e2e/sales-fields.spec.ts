import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import type { FieldType, FieldValue, SalesKind } from "../packages/shared/src/index.ts";
import { say, withDesk } from "./desk.ts";
import {
  addCompany,
  addContact,
  addDeal,
  callApi,
  choose,
  confirm,
  heading,
  loseAnswer,
  test,
  workspaceIn,
} from "./person.ts";

const dialog = (page: Page) => page.getByRole("dialog");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });
const card = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name });
const activity = (page: Page) => page.getByRole("region", { name: "Activity" });
const rowsOf = (page: Page) => page.locator("tbody").getByRole("row");
const settingsList = (page: Page, name: string) =>
  page.getByRole("list", { name, exact: true }).getByRole("listitem");

/** Adds a field as an agent would. */
async function addField(
  page: Page,
  workspace: string,
  name: string,
  type: FieldType,
  { kind = "deal", choices = [] }: { kind?: SalesKind; choices?: Array<string> } = {},
) {
  const field = {
    id: randomUUID(),
    choices: choices.map((choice) => ({ id: randomUUID(), name: choice })),
  };
  await callApi(
    page,
    api.salesFields.changeSettings,
    { workspaceId: workspaceIn(workspace) },
    { change: "addField", kind, name, type, ...field },
  );
  return field;
}

const setField = (page: Page, workspace: string, dealId: string, fieldId: string, to: FieldValue) =>
  callApi(
    page,
    api.deals.change,
    { workspaceId: workspaceIn(workspace), dealId },
    { property: "field", fieldId, from: null, to },
  );

async function type(page: Page, label: string, from: string, to: string) {
  await button(page, `${label}: ${from}`).click();
  await page.getByLabel(label, { exact: true }).fill(to);
  await page.keyboard.press("Enter");
}
async function pickIn(page: Page, label: string, from: string, to: string) {
  await button(page, `${label}: ${from}`).click();
  await page.getByRole("menuitemradio", { name: to, exact: true }).click();
}
async function orderBy(page: Page, name: string) {
  await page.getByRole("button", { name: /^Order/u }).click();
  await page.getByRole("menuitemradio", { name, exact: true }).click();
}

test("deleting a stage waits for the change before it, and moves its deals where it said", async ({
  solo: { page, workspace },
}) => {
  const { stages } = await callApi(
    page,
    api.deals.list,
    { workspaceId: workspaceIn(workspace) },
    null,
  );
  const idOf = (name: string) => stages.find((stage) => stage.name === name)?.id ?? "";
  const { id: companyId } = await addCompany(page, workspace);
  await addDeal(page, workspace, { companyId, stageId: idOf("Proposal") });
  await page.goto(`${workspace}/settings/sales`);
  // Each change waits here before the server knows of it, so nothing is reloaded meanwhile.
  const held: Array<{ input: unknown; go: () => Promise<void> }> = [];
  await page.route("**/sales-settings", async (route) => {
    if (route.request().method() === "PATCH") {
      held.push({ input: route.request().postDataJSON(), go: () => route.continue() });
    } else {
      await route.fallback();
    }
  });
  await choose(page, "Actions for Negotiation", "Move up");
  await expect.poll(() => held.length).toBe(1);
  // The menu before it takes a moment to close, and has the same words.
  await expect(page.getByRole("menu")).toHaveCount(0);
  await choose(page, "Actions for Proposal", "Delete");
  const target = page.getByRole("alertdialog").getByRole("button", { name: /^Stage: /u });
  await expect(target).toHaveAccessibleName("Stage: Qualified");
  await confirm(page, "Delete stage");
  await expect(target).toBeDisabled();
  expect(held).toHaveLength(1);
  await held[0]?.go();
  // Negotiation stands before it now, and the dialog still says what was confirmed.
  await expect.poll(() => held.length).toBe(2);
  expect(held[1]?.input).toEqual({
    change: "deleteStage",
    id: idOf("Proposal"),
    to: idOf("Qualified"),
  });
  await expect(target).toHaveAccessibleName("Stage: Qualified");
  await held[1]?.go();
  await expect(settingsList(page, "Stages")).toHaveText([
    /Lead/u,
    /Qualified.*1 deal/u,
    /Negotiation.*0 deals/u,
  ]);
});

test("fields and choices are managed in Settings, and deleting says what uses them", async ({
  team: { mira, ana, workspace },
}) => {
  await mira.goto(`${workspace}/settings/sales`);
  await expect(mira.getByText("No fields for deals yet.")).toBeVisible();
  await button(mira, "New field").click();
  await dialog(mira).getByLabel("Name").fill("Type of work");
  await dialog(mira).getByRole("combobox", { name: "Type" }).click();
  await mira.getByRole("option", { name: "Choice" }).click();
  await button(mira, "Create field").click();
  await expect(dialog(mira)).toContainText("Enter at least one choice.");
  await dialog(mira).getByLabel("Choices").fill("Website\n\nApp\n");
  // The answer gets lost, and trying again makes no second one.
  await loseAnswer(mira, "**/sales-settings");
  await button(mira, "Create field").click();
  await expect(dialog(mira).getByRole("alert")).toBeVisible();
  await button(mira, "Create field").click();
  await expect(dialog(mira)).toHaveCount(0);
  const fields = settingsList(mira, "Fields");
  await expect(fields).toHaveText([/Type of work.*Choice.*Website.*App/u]);

  const { id: companyId } = await addCompany(mira, workspace);
  const portal = await addDeal(mira, workspace, { companyId });
  const care = await addDeal(mira, workspace, { companyId, name: "Care plan" });
  const hours = await addField(mira, workspace, "Hours", "number");
  await setField(ana, workspace, portal.id, hours.id, 10);
  await setField(ana, workspace, care.id, hours.id, 9);
  // What is in Trash loses its values too.
  const trashed = await addDeal(mira, workspace, { companyId, name: "Old deal" });
  await setField(ana, workspace, trashed.id, hours.id, 3);
  const inTrash = { workspaceId: workspaceIn(workspace), dealId: trashed.id };
  await callApi(ana, api.deals.trash, inTrash, null);
  await expect(fields).toHaveText([/Type of work.*In 0 of 2 deals/u, /Hours.*In 2 of 2 deals/u]);
  await choose(mira, "Actions for Hours", "Move up");
  await expect(fields).toHaveText([/Hours/u, /Type of work/u]);
  await choose(mira, "Actions for Hours", "Rename");
  await dialog(mira).getByLabel("Name").fill("type of work");
  await mira.keyboard.press("Enter");
  await expect(dialog(mira).getByRole("alert")).toHaveText("Another field already has this name.");
  await dialog(mira).getByLabel("Name").fill("Hours planned");
  await mira.keyboard.press("Enter");
  await expect(fields).toHaveText([/Hours planned/u, /Type of work/u]);

  // The choices have a list of their own.
  await ana.goto(`${workspace}/sales/deals/${portal.id}`);
  await pickIn(ana, "Type of work", "None", "App");
  await choose(mira, "Actions for Type of work", "Choices");
  const choices = settingsList(mira, "Choices");
  await expect(choices).toHaveText([/Website0 deals/u, /App1 deal/u]);
  await button(mira, "New choice").click();
  await dialog(mira).getByLabel("Name").fill("Automation");
  await mira.keyboard.press("Enter");
  await expect(choices).toHaveCount(3);
  await choose(mira, "Actions for App", "Delete");
  await expect(mira.getByRole("alertdialog")).toContainText("1 deal uses it and loses that value.");
  await confirm(mira, "Delete choice");
  await expect(choices).toHaveText([/Website/u, /Automation/u]);
  await expect(button(ana, "Type of work: None")).toBeVisible();
  await button(mira, "All fields").click();

  await choose(mira, "Actions for Hours planned", "Delete");
  await expect(mira.getByRole("alertdialog")).toContainText(
    "2 deals use it and lose that value. 1 deal in Trash loses it too.",
  );
  await confirm(mira, "Delete field");
  await expect(fields).toHaveText([/Type of work/u]);
  await expect(button(ana, "Hours planned: 10")).toHaveCount(0);
  await expect(activity(ana)).toContainText("Mira Klein cleared Hours planned, which was 10");

  await mira.getByRole("tab", { name: "Contacts" }).click();
  await expect(mira.getByText("No fields for contacts yet.")).toBeVisible();

  // A member can look, and no more.
  await ana.goto(`${workspace}/settings/sales`);
  await expect(settingsList(ana, "Fields")).toHaveText([/Type of work/u]);
  await expect(button(ana, "New field")).toHaveCount(0);
  await expect(button(ana, "Actions for Type of work")).toHaveCount(0);
});

for (const [width, shown] of [
  [1440, "App"],
  // Without a column it stands below the name.
  [390, "Type of work: App"],
] as const) {
  test(`the fields of deals are filled in, filtered and ordered at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    const work = await addField(mira, workspace, "Type of work", "choice", {
      choices: ["Website", "App"],
    });
    const hours = await addField(mira, workspace, "Hours", "number");
    await addField(mira, workspace, "Starts", "date");
    await addField(mira, workspace, "Decides", "text");
    const { id: companyId } = await addCompany(mira, workspace);
    const portal = await addDeal(mira, workspace, { companyId });
    const care = await addDeal(mira, workspace, { companyId, name: "Care plan" });
    await addDeal(mira, workspace, { companyId, name: "Audit" });
    await setField(ana, workspace, care.id, hours.id, 9);
    const website = work.choices[0]?.id ?? "";
    await setField(ana, workspace, care.id, work.id, website);

    await mira.setViewportSize({ width, height: 820 });
    await mira.goto(`${workspace}/sales/deals/${portal.id}`);
    await expect(heading(mira, "Customer portal")).toBeVisible();
    await pickIn(mira, "Type of work", "None", "App");
    await expect(button(mira, "Type of work: App")).toBeVisible();
    await type(mira, "Hours", "None", "10");
    await expect(button(mira, "Hours: 10")).toBeVisible();
    await type(mira, "Decides", "None", "Ren and the board");
    await expect(button(mira, "Decides: Ren and the board")).toBeVisible();
    await expect(activity(mira)).toContainText("Mira Klein set Type of work to App");
    await expect(activity(mira)).toContainText("Mira Klein set Hours to 10");
    await mira.goto(`${workspace}/sales/companies/${companyId}`);
    await expect(activity(mira)).toContainText("Mira Klein set Hours to 10");

    await mira.goto(`${workspace}/sales/deals?layout=table`);
    await expect(rowsOf(mira)).toHaveCount(3);
    await expect(row(mira, "Customer portal")).toContainText(shown);
    // The fourth field is not in the table until it orders it.
    await expect(row(mira, "Customer portal")).not.toContainText("the board");
    await orderBy(mira, "Hours");
    await expect(rowsOf(mira)).toHaveText([/Care plan/u, /Customer portal/u, /Audit/u]);
    await orderBy(mira, "Decides");
    await expect(row(mira, "Customer portal")).toContainText("the board");

    await button(mira, "Filter").click();
    await mira.getByRole("menuitem", { name: "Hours…" }).click();
    await dialog(mira).getByLabel("From").fill("10");
    await button(mira, "Filter").click();
    await expect(mira.getByText("Hours: from 10")).toBeVisible();
    await expect(rowsOf(mira)).toHaveText([/Customer portal/u]);
    await button(mira, "Remove filter Hours").click();
    await button(mira, "Filter").click();
    await mira.getByRole("menuitem", { name: "Type of work" }).click();
    await mira.getByRole("menuitemcheckbox", { name: "None" }).click();
    await mira.getByRole("menuitemcheckbox", { name: "Website" }).click();
    await mira.keyboard.press("Escape");
    await mira.keyboard.press("Escape");
    await expect(rowsOf(mira)).toHaveText([/Audit/u, /Care plan/u]);
    // The address follows a moment after the list.
    await expect(mira).toHaveURL(new RegExp(website, "u"));
    await mira.reload();
    await expect(rowsOf(mira)).toHaveText([/Audit/u, /Care plan/u]);
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    // A card says what orders the board.
    await mira.goto(`${workspace}/sales/deals?order=${hours.id}`);
    await expect(card(mira, "Customer portal")).toContainText("Hours: 10");
    await expect(card(mira, "Customer portal")).not.toContainText("Type of work");
  });
}

test("a field someone else just changed is not overwritten", async ({
  team: { mira, ana, workspace },
}) => {
  const hours = await addField(mira, workspace, "Hours", "number");
  const { id: companyId } = await addCompany(mira, workspace);
  const { id } = await addDeal(mira, workspace, { companyId });
  await mira.goto(`${workspace}/sales/deals/${id}`);
  await button(mira, "Hours: None").click();
  await mira.getByLabel("Hours", { exact: true }).fill("12");
  await setField(ana, workspace, id, hours.id, 9);
  await mira.keyboard.press("Enter");
  await expect(mira.getByRole("alert")).toHaveText(
    "Ana Rivera set Hours to 9. Your change was not saved.",
  );
  await button(mira, "Hours: 9").click();
  await button(mira, "Clear").click();
  await expect(button(mira, "Hours: None")).toBeVisible();
  await expect(activity(mira)).toContainText("Mira Klein cleared Hours, which was 9");
});

test("an agent fills in a field, and asks before it adds one", async ({
  team: { mira, ana, workspace },
}) => {
  const { path } = await withDesk(mira, workspace);
  await addField(mira, workspace, "Type of work", "choice", { choices: ["Website", "App"] });
  const { id: companyId } = await addCompany(mira, workspace);
  const { id } = await addDeal(mira, workspace, { companyId });
  await ana.goto(`${workspace}/sales/deals/${id}`);
  await mira.goto(path);
  await say(mira, [
    {
      name: "change_deal",
      input: { id, fields: [{ name: "Type of work", value: "Website" }] },
    },
  ]);
  await expect(button(ana, "Type of work: Website")).toBeVisible();
  await expect(activity(ana)).toContainText("Desk set Type of work to Website");

  await mira.goto(path);
  await say(mira, [
    {
      name: "change_sales_settings",
      input: { change: { what: "addField", of: "deal", name: "Hours", type: "number" } },
    },
  ]);
  const request = mira.getByRole("group", { name: "Add the field “Hours” to deals" });
  await expect(request).toBeVisible();
  await expect(button(ana, "Hours: None")).toHaveCount(0);
  await request.getByRole("button", { name: "Allow once" }).click();
  await expect(button(ana, "Hours: None")).toBeVisible();
});

test("companies and contacts have fields of their own beside the last contact", async ({
  team: { mira, workspace },
}) => {
  await addField(mira, workspace, "Employees", "number", { kind: "company" });
  await addField(mira, workspace, "Language", "choice", {
    kind: "contact",
    choices: ["German", "English"],
  });
  const northstar = await addCompany(mira, workspace);
  const harbor = await addCompany(mira, workspace, { name: "Harbor" });
  const ren = await addContact(mira, workspace);
  await callApi(
    mira,
    api.salesActivity.log,
    { workspaceId: workspaceIn(workspace) },
    {
      kind: "call",
      id: randomUUID(),
      about: { kind: "company", id: harbor.id },
      day: "2025-01-03",
      contactIds: [ren.id],
      body: "They want an offer.",
    },
  );
  await addContact(mira, workspace, { name: "Ada Lund" });

  await mira.goto(`${workspace}/sales/companies/${northstar.id}`);
  await type(mira, "Employees", "None", "1200");
  await expect(activity(mira)).toContainText("Mira Klein set Employees to 1,200");
  await mira.goto(`${workspace}/sales/companies`);
  await expect(rowsOf(mira)).toHaveText([/Harbor.*Call, 3 Jan 2025/u, /Northstar.*1,200/u]);
  await orderBy(mira, "Employees");
  await expect(rowsOf(mira)).toHaveText([/Northstar/u, /Harbor/u]);
  await orderBy(mira, "Last contact");
  await expect(rowsOf(mira)).toHaveText([/Harbor/u, /Northstar/u]);

  await mira.goto(`${workspace}/sales/contacts/${ren.id}`);
  await pickIn(mira, "Language", "None", "German");
  await expect(activity(mira)).toContainText("Mira Klein set Language to German");
  await mira.goto(`${workspace}/sales/contacts`);
  await button(mira, "Filter").click();
  await mira.getByRole("menuitem", { name: "Language" }).click();
  await mira.getByRole("menuitemcheckbox", { name: "German" }).click();
  await mira.keyboard.press("Escape");
  await mira.keyboard.press("Escape");
  await expect(rowsOf(mira)).toHaveText([/Ren Ito/u]);
  await mira.getByRole("searchbox").fill("german");
  await expect(rowsOf(mira)).toHaveText([/Ren Ito/u]);
});
