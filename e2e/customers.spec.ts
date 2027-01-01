import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import { say, withDesk } from "./desk.ts";
import {
  actOn,
  addCompany,
  addContact,
  addIssue,
  callApi,
  choose,
  confirm,
  delayAnswer,
  heading,
  loseAnswer,
  test,
  workspaceIn,
} from "./person.ts";

const dialog = (page: Page) => page.getByRole("dialog");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const link = (page: Page, name: string) => page.getByRole("link", { name, exact: true });
const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });
const contacts = (page: Page) => page.getByRole("region", { name: "Contacts" });
const activity = (page: Page) => page.getByRole("region", { name: "Activity" });

for (const width of [1280, 390]) {
  test(`one domain is one company, whoever adds it, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    await mira.setViewportSize({ width, height: 820 });
    await mira.goto(`${workspace}/sales`);
    await expect(mira.getByText("No deals yet")).toBeVisible();
    await mira.goto(`${workspace}/sales/contacts`);
    await button(mira, "New contact").first().click();
    await dialog(mira).getByLabel("Name").fill("Ren Ito");
    await dialog(mira).getByLabel("Email address").fill("Ren@northstar.example");
    await expect(button(mira, "Company: New company: Northstar")).toBeVisible();
    await button(mira, "Create contact").click();
    await expect(heading(mira, "Ren Ito")).toBeVisible();
    await expect(link(mira, "ren@northstar.example")).toBeVisible();
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    // Ana knows only the website, and lands on the company that is there.
    await ana.goto(`${workspace}/sales/companies`);
    await button(ana, "New company").click();
    await dialog(ana).getByLabel("Name").fill("Northstar Maps");
    await dialog(ana).getByLabel("Website").fill("www.northstar.example/maps");
    await button(ana, "Create company").click();
    await expect(heading(ana, "Northstar")).toBeVisible();
    await expect(ana.getByText("Northstar already has this domain.")).toBeVisible();

    // The next contact stays on this page, and the one after that is known already.
    await button(ana, "Add contact").click();
    await dialog(ana).getByLabel("Name").fill("Lea Brandt");
    await dialog(ana).getByLabel("Email address").fill("lea@northstar.example");
    await button(ana, "Create contact").click();
    await expect(contacts(ana).getByRole("listitem")).toHaveCount(2);
    await button(ana, "Add contact").click();
    await dialog(ana).getByLabel("Name").fill("R. Ito");
    await dialog(ana).getByLabel("Email address").fill("ren@northstar.example");
    await button(ana, "Create contact").click();
    await expect(heading(ana, "Ren Ito")).toBeVisible();
    await expect(ana.getByText("Ren Ito already has this email address.")).toBeVisible();

    // Nothing tells this contact from another, so only the request itself can say it is the same.
    await mira.goto(`${workspace}/sales/contacts`);
    await button(mira, "New contact").click();
    await dialog(mira).getByLabel("Name").fill("Kim Oak");
    await loseAnswer(mira, "**/contacts");
    await button(mira, "Create contact").click();
    await expect(dialog(mira).getByRole("alert")).toBeVisible();
    await button(mira, "Create contact").click();
    await expect(heading(mira, "Kim Oak")).toBeVisible();
    await mira.goto(`${workspace}/sales/contacts`);
    await expect(mira.getByRole("row")).toHaveCount(4);
    await mira.goto(`${workspace}/sales/companies`);
    await expect(mira.getByRole("row")).toHaveCount(2);
  });
}

test("a company is not said to be new before the known ones are here", async ({
  solo: { page, workspace },
}) => {
  const { id } = await addCompany(page, workspace, { website: "https://northstar.example" });
  await addContact(page, workspace, { company: { kind: "known", id } });
  await page.goto(`${workspace}/settings`);
  const lists = await delayAnswer(page, "GET", "**/companies");
  await page.goto(`${workspace}/sales/contacts`);
  await button(page, "New contact").click();
  await dialog(page).getByLabel("Email address").fill("lea@northstar.example");
  await expect(button(page, "Company: Loading companies…")).toBeVisible();
  lists.release();
  await expect(button(page, "Company: Northstar")).toBeVisible();
});

test("a customer is changed with the keyboard, and nobody saves over what they have not seen", async ({
  team: { mira, ana, workspace },
}) => {
  const { id } = await addCompany(mira, workspace);
  const ren = await addContact(mira, workspace, { company: { kind: "known", id } });
  const target = { workspaceId: workspaceIn(workspace), companyId: id };
  await ana.goto(`${workspace}/sales/companies/${id}`);
  await mira.goto(`${workspace}/sales/companies/${id}`);
  await button(mira, "Add description").press("Enter");
  await expect(mira.getByRole("textbox", { name: "Description" })).toBeFocused();
  await mira.keyboard.type("Maps for hikers");
  await mira.keyboard.press("Enter");
  await expect(ana.getByText("Maps for hikers", { exact: true })).toBeVisible();
  await button(mira, "Add website").press("Enter");
  await expect(mira.getByRole("textbox", { name: "Website" })).toBeFocused();
  await mira.keyboard.type("northstar.example");
  await mira.keyboard.press("Enter");
  await expect(link(mira, "northstar.example")).toHaveAttribute(
    "href",
    "https://northstar.example/",
  );
  await choose(mira, "Actions for Ren Ito", "Make main contact");
  await expect(contacts(ana).getByText("Main", { exact: true })).toBeVisible();
  await button(mira, "Labels: No label").click();
  await mira.getByRole("combobox").fill("Logistics");
  await mira.keyboard.press("Enter");
  await expect(button(ana, "Labels: Logistics")).toBeVisible();
  await mira.keyboard.press("Escape");

  // Ana is faster while the menu of Mira is open.
  await button(mira, "Relationship: Prospect").click();
  await callApi(ana, api.companies.change, target, {
    property: "relationship",
    from: "prospect",
    to: "partner",
  });
  await mira.getByRole("menuitemradio", { name: "Customer", exact: true }).click();
  await expect(mira.getByRole("alert")).toHaveText(
    "Ana Rivera moved it from Prospect to Partner. Your change was not saved.",
  );
  await expect(button(mira, "Relationship: Partner")).toBeVisible();

  await contacts(ana).getByRole("link", { name: "Ren Ito", exact: true }).click();
  await expect(heading(ana, "Ren Ito")).toBeVisible();
  await button(ana, "Add address").click();
  await dialog(ana).getByLabel("Email address").fill("Ren@Gmail.com");
  await ana.keyboard.press("Enter");
  await expect(link(ana, "ren@gmail.com")).toHaveAttribute("href", "mailto:ren@gmail.com");
  await button(ana, "Company: Northstar").click();
  await ana.getByRole("combobox").fill("Blue Heron");
  await ana.keyboard.press("Enter");
  await expect(button(ana, "Company: Blue Heron")).toBeVisible();
  await expect(contacts(mira).getByRole("listitem")).toHaveCount(0);

  // Nothing leads to someone who wants to hear nothing.
  await ana.getByRole("switch", { name: "Do not contact" }).click();
  await expect(link(ana, "ren@gmail.com")).toHaveCount(0);
  await expect(ana.getByText("ren@gmail.com", { exact: true })).toBeVisible();
  await expect(activity(ana)).toContainText("Ana Rivera marked them as Do not contact");
  await mira.goto(`${workspace}/sales/contacts?contact=never`);
  await expect(row(mira, ren.name)).toContainText("Do not contact");
});

test("a second click on the open tab adds no step to Back", async ({
  team: { mira, workspace },
}) => {
  const { id } = await addCompany(mira, workspace);
  const deals = mira.getByRole("tab", { name: "Deals", exact: true });
  await mira.goto(`${workspace}/sales/companies/${id}`);
  await deals.click();
  await expect(mira).toHaveURL(/\/deals$/u);
  await deals.click();
  await mira.goBack();
  await expect(mira).toHaveURL(new RegExp(`${id}$`, "u"));
});

test("a list to choose from forgets what someone typed the last time", async ({
  team: { mira, workspace },
}) => {
  const { id } = await addCompany(mira, workspace);
  const ren = await addContact(mira, workspace, { company: { kind: "known", id } });
  await mira.goto(`${workspace}/sales/contacts/${ren.id}`);
  const box = mira.getByRole("combobox");
  await button(mira, "Company: Northstar").click();
  await box.fill("Unmade");
  await expect(mira.getByRole("option", { name: "Create company “Unmade”" })).toBeVisible();
  // Slow enough that it is still fading out when it opens again.
  await mira.addStyleTag({
    content: "[data-slot=popover-content] { animation-duration: 3s !important }",
  });
  await mira.keyboard.press("Escape");
  await button(mira, "Company: Northstar").click();
  await expect(box).toHaveValue("");
  await expect(box).toBeFocused();
  await expect(mira.getByRole("option", { name: /Create company/u })).toHaveCount(0);
});

test("a list shows what someone looks for, and their own", async ({
  team: { mira, ana, workspace },
}) => {
  const { user } = await callApi(ana, api.accounts.me, {}, null);
  await addCompany(mira, workspace, { website: "https://northstar.example", ownerId: user.id });
  await addCompany(mira, workspace, { name: "Harbor Lines", relationship: "customer" });
  await addCompany(mira, workspace, { name: "Pier Nine", relationship: "customer" });
  await ana.goto(`${workspace}/sales/companies`);
  await expect(ana.getByRole("row")).toHaveCount(4);
  await button(ana, "Filter").click();
  await ana.getByRole("menuitem", { name: "Relationship" }).click();
  await ana.getByRole("menuitemcheckbox", { name: "Customer", exact: true }).click();
  await ana.keyboard.press("Escape");
  await ana.keyboard.press("Escape");
  await expect(ana.getByRole("row")).toHaveCount(3);
  await ana.getByRole("searchbox", { name: "Find companies" }).fill("harbor");
  await expect(ana.getByRole("row")).toHaveCount(2);
  await expect(ana).toHaveURL(/find=harbor/u);
  await ana.reload();
  await expect(ana.getByRole("row")).toHaveCount(2);
  await button(ana, "Clear filters").click();
  await expect(row(ana, "Harbor Lines")).toBeVisible();
  await ana.getByRole("searchbox", { name: "Find companies" }).fill("nobody");
  await expect(ana.getByText("No companies match")).toBeVisible();
  await button(ana, "Clear all").click();
  await expect(ana.getByRole("row")).toHaveCount(4);
  await ana.getByRole("link", { name: "My companies" }).click();
  await expect(heading(ana, "My companies")).toBeVisible();
  await expect(ana.getByRole("row")).toHaveCount(2);
  await expect(row(ana, "Northstar")).toBeVisible();
  await mira.goto(`${workspace}/sales/companies?view=mine`);
  await expect(mira.getByText("You own no company")).toBeVisible();
});

test("a company takes its contacts to Trash and brings them back, and a contact can go for good", async ({
  team: { mira, ana, workspace },
}) => {
  const { id } = await addCompany(mira, workspace, { website: "https://northstar.example" });
  const company = { kind: "known", id } as const;
  const ren = await addContact(mira, workspace, { company });
  await addContact(mira, workspace, { name: "Lea Brandt", company });
  await ana.goto(`${workspace}/sales/contacts/${ren.id}`);
  await expect(heading(ana, "Ren Ito")).toBeVisible();
  await mira.goto(`${workspace}/sales/companies/${id}`);
  await choose(mira, "More actions", "Move to Trash");
  await expect(mira.getByRole("alertdialog")).toContainText("2 contacts go along.");
  await confirm(mira, "Move to Trash");
  await expect(mira.getByText("No companies yet")).toBeVisible();
  await expect(heading(ana, "Ren Ito is in Trash")).toBeVisible();

  // Whoever adds it again hears where it is, and can have it back.
  await button(mira, "New company").first().click();
  await dialog(mira).getByLabel("Name").fill("Northstar");
  await dialog(mira).getByLabel("Website").fill("northstar.example");
  await button(mira, "Create company").click();
  await expect(heading(mira, "Northstar is in Trash")).toBeVisible();
  await button(mira, "Restore Northstar").click();
  await expect(contacts(mira).getByRole("listitem")).toHaveCount(2);

  await expect(heading(ana, "Ren Ito")).toBeVisible();
  await choose(ana, "More actions", "Move to Trash");
  await confirm(ana, "Move to Trash");
  await expect(heading(ana, "Contacts")).toBeVisible();
  await ana.goto(`${workspace}/sales/trash`);
  await button(ana, "Delete Ren Ito now").click();
  const question = ana.getByRole("alertdialog");
  await expect(question.getByRole("button", { name: "Delete now" })).toBeDisabled();
  await question.getByRole("textbox").fill("Ren Ito");
  await confirm(ana, "Delete now");
  await expect(ana.getByText("Trash is empty")).toBeVisible();
  await mira.goto(`${workspace}/sales/contacts/${ren.id}`);
  await expect(heading(mira, "This item is unavailable")).toBeVisible();
});

test("whoever goes on while a contact goes to Trash stays where they are", async ({
  solo: { page, workspace },
}) => {
  const { id } = await addCompany(page, workspace);
  const contact = await addContact(page, workspace, { company: { kind: "known", id } });
  const company = `${workspace}/sales/companies/${id}`;
  await page.goto(company);
  // Going back to it later stays in the app, where the change goes on.
  await contacts(page).getByRole("link", { name: "Ren Ito" }).click();
  await expect(heading(page, "Ren Ito")).toBeVisible();
  const trashed = await delayAnswer(page, "DELETE", `**/contacts/${contact.id}`);
  await choose(page, "More actions", "Move to Trash");
  await confirm(page, "Move to Trash");
  await trashed.arrived;
  await page.goBack();
  await expect(heading(page, "Northstar")).toBeVisible();
  trashed.release();
  await expect(page.getByText("Ren Ito is in Trash.")).toBeVisible();
  await expect(page).toHaveURL(company);
});

test("another workspace never learns of a customer", async ({ team: { mira, ana, workspace } }) => {
  const { id } = await addCompany(mira, workspace);
  const other = randomUUID();
  await callApi(
    ana,
    api.workspaces.create,
    { workspaceId: other },
    { name: "Studio", timeZone: "UTC" },
  );
  await ana.goto(`/w/${other}/sales/companies/${id}`);
  await expect(heading(ana, "This item is unavailable")).toBeVisible();
  await expect(ana.getByText("Northstar")).toHaveCount(0);
  await ana.goto(`/w/${other}/sales/companies`);
  await expect(ana.getByText("No companies yet")).toBeVisible();
});

test("someone who leaves is no longer the owner, and the question before says so", async ({
  team: { mira, ana, workspace },
}) => {
  const { user } = await callApi(ana, api.accounts.me, {}, null);
  const { id } = await addCompany(mira, workspace, { ownerId: user.id });
  await addContact(mira, workspace, { ownerId: user.id });
  await actOn(mira, workspace, "Ana Rivera", "Remove");
  await expect(mira.getByRole("alertdialog")).toContainText(
    "Ana Rivera is the owner of 1 company and 1 contact. They will have no owner.",
  );
  await confirm(mira, "Remove member");
  await expect(row(mira, "Ana Rivera")).toHaveCount(0);
  await mira.goto(`${workspace}/sales/companies/${id}`);
  await expect(button(mira, "Owner: No owner")).toBeVisible();
  await expect(activity(mira)).toContainText(
    "Ana Rivera left the workspace, so this company has no owner",
  );
});

test("the question before a label is deleted counts its companies", async ({
  solo: { page, workspace },
}) => {
  const workspaceId = workspaceIn(workspace);
  const labelId = randomUUID();
  await callApi(page, api.labels.create, { workspaceId }, { id: labelId, name: "Freight" });
  await addCompany(page, workspace, { labelIds: [labelId] });
  await page.goto(`${workspace}/sales/companies?label=${labelId}`);
  await link(page, "Northstar").click();
  await button(page, "Labels: Freight").click();
  await page.getByRole("option", { name: "Edit labels" }).click();
  await button(page, "Delete Freight").click();
  await expect(page.getByRole("alertdialog")).toContainText("1 company loses it.");
  await confirm(page, "Delete label");
  await expect(dialog(page)).toContainText("No labels yet");
  await button(page, "Close").click();
  await expect(button(page, "Labels: No label")).toBeVisible();
});

test("an agent looks after customers, and asks before it moves anything to Trash", async ({
  team: { mira, ana, workspace },
}) => {
  const { path } = await withDesk(mira, workspace);
  await addIssue(mira, workspace, { title: "Fix the invoice" });
  await mira.goto(path);
  await say(
    mira,
    [{ name: "find_customers", input: { kind: "company", words: "northstar" } }],
    [
      {
        name: "create_customer",
        input: { kind: "contact", name: "Ren Ito", emails: ["ren@northstar.example"] },
      },
    ],
  );
  await mira.getByRole("button", { name: /^Searched once and created 1 contact/u }).press("Enter");
  const lines = mira.getByRole("list", { name: "Steps" });
  await mira
    .getByRole("button", {
      name: "Created the contact “Ren Ito” at the new company “Northstar”.",
    })
    .press("Enter");
  await lines.getByRole("link", { name: "Open Ren Ito" }).click();
  await expect(heading(mira, "Ren Ito")).toBeVisible();
  await expect(activity(mira)).toContainText("Desk added this contact");
  await mira.getByRole("link", { name: "Open Northstar" }).click();
  await expect(heading(mira, "Northstar")).toBeVisible();
  const [, id = ""] = new URL(mira.url()).pathname.split("/companies/");

  await mira.goto(path);
  await say(mira, [
    { name: "move_to_trash", input: { kind: "issue", id: "FOR-1" } },
    { name: "move_to_trash", input: { kind: "company", id } },
  ]);
  const issue = mira.getByRole("group", { name: /Move the issue FOR-1/u });
  const company = mira.getByRole("group", { name: /Move the company “Northstar”/u });
  await expect(issue).toContainText("Fix the invoice");
  await expect(company).toContainText("Ren Ito");
  await ana.goto(`${workspace}/sales/trash`);
  await expect(ana.getByText("Trash is empty")).toBeVisible();
  await ana.goto(`${workspace}/issues/1`);
  await expect(heading(ana, "FOR-1")).toBeVisible();

  await issue.getByRole("button", { name: "Allow once" }).click();
  await company.getByRole("button", { name: "Allow once" }).click();
  await expect(mira.getByText(/Allowed once by Mira Klein/u)).toHaveCount(2);
  await expect(mira.getByRole("region", { name: "Answer" })).toHaveText(["Done.", "Done."]);
  await ana.goto(`${workspace}/sales/trash`);
  await expect(row(ana, "Ren Ito")).toContainText("went along with Northstar");
  await button(ana, "Restore Northstar").click();
  await expect(ana.getByText("Trash is empty")).toBeVisible();
  await ana.goto(`${workspace}/issues?view=trash`);
  await ana.getByRole("button", { name: /^Restore FOR-1/u }).click();
  await expect(ana.getByText("Trash is empty")).toBeVisible();
});
