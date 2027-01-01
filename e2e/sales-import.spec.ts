import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import { say, withDesk } from "./desk.ts";
import {
  addCompany,
  addContact,
  addDeal,
  addIssue,
  addProject,
  callApi,
  confirm,
  heading,
  loseAnswer,
  test,
  workspaceIn,
} from "./person.ts";

const dialog = (page: Page) => page.getByRole("dialog");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const link = (page: Page, name: string) => page.getByRole("link", { name, exact: true });
const goesTo = (page: Page, column: string) =>
  page.getByRole("combobox", { name: `${column} goes to`, exact: true });
const rows = (page: Page) => page.getByRole("list", { name: "Rows" }).getByRole("listitem");
const file = (name: string, lines: Array<string>, encoding: BufferEncoding = "utf8") => ({
  name,
  mimeType: "text/csv",
  buffer: Buffer.from(lines.join("\r\n"), encoding),
});
const upload = (page: Page, it: ReturnType<typeof file>) =>
  page.getByLabel("CSV file").setInputFiles(it);

/** 212 rows: 181 new ones at 41 companies, 23 that are there, and 8 without anything. */
const clients = file(
  "Clients and leads.csv",
  [
    "Name;E-Mail;Firma;Position;Status",
    ...Array.from(
      { length: 23 },
      (_, index) => `Known ${index};known${index}@northstar.example;Northstar;Architekt;warm`,
    ),
    ...Array.from({ length: 181 }, (_, index) => {
      const firm = index % 41;
      return `Jürgen Größ ${index};person${index}@firm${firm}.example;Firm ${firm};Chef;kalt`;
    }),
    ...Array.from({ length: 8 }, () => ";;;Praktikant;"),
  ],
  "latin1",
);

for (const width of [1280, 390]) {
  test(`a file is checked, imported once, and taken back, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    const target = { workspaceId: workspaceIn(workspace) };
    const northstar = await addCompany(mira, workspace, { website: "https://northstar.example" });
    for (let index = 0; index < 23; index += 1) {
      await addContact(mira, workspace, {
        name: `Known ${index}`,
        emails: [`known${index}@northstar.example`],
        role: "Surveyor",
        company: { kind: "known", id: northstar.id },
      });
    }
    const before = await callApi(mira, api.contacts.list, target, null);

    await mira.setViewportSize({ width, height: 820 });
    await mira.goto(`${workspace}/sales/contacts`);
    await button(mira, "More actions").click();
    await mira.getByRole("menuitem", { name: "Import from a CSV file" }).click();
    await expect(mira.getByText("Up to 10,000 rows, 200 columns and 5 MB.")).toBeVisible();
    await upload(mira, clients);
    await expect(mira.getByRole("heading", { name: "Clients and leads.csv" })).toBeVisible();
    await expect(rows(mira)).toHaveText([
      /^181New contactsat 41 companies, 41 of them new$/u,
      /^23Already hereSame email address/u,
      /^8Left outNo name and no email address$/u,
    ]);
    await expect(goesTo(mira, "Position")).toContainText("Role");
    await expect(goesTo(mira, "Status")).toContainText("Leave out");
    await goesTo(mira, "Status").click();
    await mira.getByRole("option", { name: "New field: Status (choice)" }).click();
    await expect(goesTo(mira, "Status")).toContainText("New field: Status (choice)");
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    await loseAnswer(mira, "**/sales-imports");
    await button(mira, "Import 181 contacts").click();
    await expect(mira.getByRole("alert")).toBeVisible();
    await button(mira, "Import 181 contacts").click();
    await expect(mira.getByText(/Mira Klein imported this on/u)).toBeVisible();
    await expect(callApi(mira, api.contacts.list, target, null)).resolves.toHaveLength(204);
    const imported = mira.url();

    // The same file again has nothing new, and says so before anything is written.
    await link(mira, "Import another file").click();
    await expect(link(mira, "Clients and leads.csv")).toHaveCount(1);
    await upload(mira, clients);
    await expect(rows(mira).first()).toHaveText(/^0New contacts$/u);
    await expect(rows(mira).nth(1)).toContainText("204");
    await expect(goesTo(mira, "Status")).toContainText("Status");
    await expect(button(mira, "Import")).toBeDisabled();

    // Ana works on with one of them, so it stays.
    await ana.goto(`${workspace}/sales/contacts?find=Größ 180`);
    await link(ana, "Jürgen Größ 180").click();
    await ana.getByRole("switch", { name: "Do not contact" }).click();
    await expect(ana.getByText("Ana Rivera marked them as Do not contact")).toBeVisible();
    await ana.goto(imported);
    await button(ana, "Undo import").click();
    const question = ana.getByRole("alertdialog");
    await expect(question).toContainText("The 2 below stay, because somebody changed");
    await expect(question).toContainText(
      "The new field “Status” stays, because somebody changed it",
    );
    // The company of a contact that stays is still needed.
    await expect(question.getByRole("link", { name: "Firm 16" })).toBeVisible();
    await expect(question.getByRole("link", { name: "Jürgen Größ 180" })).toBeVisible();
    await confirm(ana, "Undo import");
    await expect(ana.getByText("It is undone.")).toBeVisible();
    await expect(ana.getByRole("heading", { name: "These stayed" })).toBeVisible();
    const after = await callApi(mira, api.contacts.list, target, null);
    expect(after.filter(({ name }) => name !== "Jürgen Größ 180")).toEqual(
      before.map((contact) => expect.objectContaining({ ...contact, fields: {} })),
    );
  });
}

test("deals of another tool find their company and stage, and what is seen can be saved and read again", async ({
  team: { mira, workspace },
}) => {
  const target = { workspaceId: workspaceIn(workspace) };
  await mira.goto(`${workspace}/sales/deals/import`);
  await upload(
    mira,
    file("pipedrive.csv", [
      "Deal - Title,Deal - Organization,Deal - Value,Deal - Stage,Deal - Expected close date",
      '=Website,Kestrel,"128,500.00",Negotiations started,2027-01-29',
      "Maps,Kestrel,,Negotiations started,",
    ]),
  );
  const refused = rows(mira).last();
  await expect(refused).toHaveText(/^2Left outNo stage of yours$/u);
  await expect(button(mira, "Import")).toBeDisabled();
  const { stages } = await callApi(mira, api.deals.list, target, null);
  const stage = stages[1]?.name ?? "";
  await goesTo(mira, "Negotiations started").click();
  await mira.getByRole("option", { name: stage, exact: true }).click();
  await button(mira, "Import 2 deals").click();
  await link(mira, "Open deals").click();
  await mira.goto(`${workspace}/sales/deals?layout=table&order=name`);
  await expect(link(mira, "=Website")).toBeVisible();

  await button(mira, "More actions").click();
  const saved = mira.waitForEvent("download");
  await mira.getByRole("menuitem", { name: "Export these 2 as CSV" }).click();
  const download = await saved;
  expect(download.suggestedFilename()).toMatch(/^Deals \d{4}-\d\d-\d\d\.csv$/u);
  const text = await readFile(await download.path(), "utf8");
  expect(text).not.toMatch(/"=/u);
  expect(text).toContain('"128500"');

  // Read again, all of it is there already.
  await mira.goto(`${workspace}/sales/deals/import`);
  await upload(mira, file("again.csv", [text]));
  await expect(rows(mira).nth(1)).toHaveText(/^2Already here/u);
  await expect(goesTo(mira, "Value once")).toContainText("Value once");
});

test("a file that is none says why, and another one can be chosen", async ({
  team: { mira, ana, workspace },
}) => {
  await mira.goto(`${workspace}/sales/companies/import`);
  await upload(mira, { ...clients, name: "clients.xlsx", buffer: Buffer.from("PK\u0003\u0004x") });
  await expect(mira.getByRole("alert")).toContainText("save it as CSV");
  await button(mira, "Choose another file").click();
  await upload(mira, { ...clients, buffer: Buffer.alloc(5_000_001, "a") });
  await expect(mira.getByRole("alert")).toContainText("This file is too large.");

  // Only owners and admins make fields.
  await ana.goto(`${workspace}/sales/contacts/import`);
  await upload(ana, clients);
  await goesTo(ana, "Status").click();
  await expect(ana.getByRole("option", { name: "Leave out" })).toBeVisible();
  await expect(ana.getByRole("option", { name: /^New field/u })).toHaveCount(0);
});

for (const width of [1280, 390]) {
  test(`two companies become one, and old links lead there, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    const stays = await addCompany(mira, workspace, { name: "Kestrel Health", about: "Clinics" });
    const other = await addCompany(mira, workspace, { name: "Kestrel", relationship: "customer" });
    for (const { id } of [stays, other]) {
      await addProject(mira, workspace, { name: `Portal ${id}`, companyId: id });
      await addIssue(mira, workspace, {
        title: `Fix ${id}`,
        companyId: id,
      });
      await addDeal(mira, workspace, { companyId: id, name: `Deal ${id}` });
    }
    await addContact(mira, workspace, { company: { kind: "known", id: other.id } });
    await ana.goto(`${workspace}/sales/companies/${other.id}/projects`);
    await expect(heading(ana, "Kestrel")).toBeVisible();

    await mira.setViewportSize({ width, height: 820 });
    await mira.goto(`${workspace}/sales/companies/${other.id}`);
    await button(mira, "More actions").click();
    await mira.getByRole("menuitem", { name: "Merge with another company" }).click();
    await dialog(mira).getByRole("combobox").fill("health");
    await expect(dialog(mira).getByRole("option")).toHaveText(["Kestrel Health"]);
    await mira.keyboard.press("Enter");
    // It was opened from the one that goes.
    await button(mira, "Swap").click();
    await expect(dialog(mira)).toContainText("Kestrel Health stays. Kestrel becomes part of it.");
    await expect(dialog(mira)).toContainText("This cannot be undone.");
    await expect(dialog(mira)).toContainText(
      "1 contact, 1 deal, 1 project, and 1 issue of Kestrel",
    );
    await dialog(mira)
      .getByRole("radiogroup", { name: "Relationship" })
      .getByRole("radio", { name: "Customer" })
      .click();
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const compared: Array<string> = [];
    mira.on("request", (request) => {
      if (request.method() === "GET" && request.url().includes("/merge/")) {
        compared.push(request.url());
      }
    });
    await button(mira, "Merge").click();
    await expect(heading(mira, "Kestrel Health")).toBeVisible();
    // The two are one now, so nobody asks again how they compare.
    expect(compared).toEqual([]);
    await expect(mira).toHaveURL(new RegExp(stays.id, "u"));
    await expect(button(mira, "Relationship: Customer")).toBeVisible();
    await expect(mira.getByText("Mira Klein merged Kestrel into it")).toBeVisible();

    // Ana stands on the other one, and is led along on the same tab.
    await expect(ana).toHaveURL(new RegExp(`${stays.id}/projects$`, "u"));
    await expect(ana.getByRole("link", { name: /^Portal/u })).toHaveCount(2);
    await ana.goto(`${workspace}/sales/companies/${other.id}/deals`);
    await expect(ana.getByRole("link", { name: /^Deal /u })).toHaveCount(2);
  });
}

test("an agent imports the file of a message once someone allows it, and the thread leads to it", async ({
  team: { mira, ana, workspace },
}) => {
  const desk = await withDesk(mira, workspace);
  await mira.goto(desk.path);
  await mira.locator('input[type="file"]').setInputFiles(clients);
  await expect(mira.getByText("12.1 kB")).toBeVisible();
  await say(mira, [
    {
      name: "import_customers",
      input: { action: { what: "import", file: "Clients and leads.csv", kind: "contact" } },
    },
  ]);
  const card = mira.getByRole("group", { name: /Import 204 contacts/u });
  await expect(card).toContainText("204 contacts at 42 companies, 42 of them new");
  await expect(card).toContainText("No name and no email address: 8");
  await card.getByRole("button", { name: "Allow once" }).click();
  await mira.getByRole("button", { name: /imported a file/iu }).click();
  await mira.getByRole("button", { name: /^Imported Clients and leads.csv/u }).click();
  await link(mira, "Open the import").click();
  await expect(rows(mira).first()).toContainText("204");
  await ana.goto(`${workspace}/sales/contacts`);
  await expect(ana.getByRole("row")).toHaveCount(101);
  await ana.getByRole("row").last().scrollIntoViewIfNeeded();
  await expect(ana.getByRole("row")).toHaveCount(201);
});
