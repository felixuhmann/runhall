import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import {
  api,
  closesInWords,
  daysOfMonth,
  endpoints,
  monthAfter,
  writeDays,
} from "../packages/shared/src/index.ts";
import { FORTY, YEAR_2026 } from "../packages/shared/test/forty-deals.ts";
import { addCompany, addDeal, callApi, heading, test, workspaceIn } from "./person.ts";

const region = (page: Page, name: string) => page.getByRole("list", { name, exact: true });
const card = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Won and lost" })
    .locator("[data-slot=card]")
    .filter({ has: page.getByText(name, { exact: true }) });
const rows = (page: Page, name: string) => region(page, name).getByRole("listitem");
const deals = (page: Page) => page.getByRole("main").locator("[data-row]");
const today = () => new Date().toISOString().slice(0, 10);

const cents = (amount: number | null) => (amount === null ? null : Math.round(amount * 100));
const monthName = (after: number) =>
  closesInWords(writeDays(daysOfMonth(monthAfter(today(), after))));

async function pick(page: Page, menu: string, name: string) {
  await page.getByRole("combobox", { name: menu, exact: true }).click();
  await page.getByRole("option", { name, exact: true }).click();
}

async function exported(page: Page) {
  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const file = await saved;
  return {
    name: file.suggestedFilename(),
    rows: (await readFile(await file.path(), "utf8")).split("\r\n"),
  };
}

/** The API gives every deal the day of today as its first, so the forty replace its answer. */
async function answerForty(page: Page, workspace: string) {
  const company = await addCompany(page, workspace);
  const template = await addDeal(page, workspace, { companyId: company.id });
  const { stages, views } = await callApi(
    page,
    api.deals.list,
    { workspaceId: workspaceIn(workspace) },
    null,
  );
  const {
    deals: [summary],
  } = await callApi(page, api.deals.list, { workspaceId: workspaceIn(workspace) }, null);
  expect(summary?.id).toBe(template.id);
  const { members } = await callApi(
    page,
    endpoints.people,
    { workspaceId: workspaceIn(workspace) },
    null,
  );
  const ownerOf = (first: string | null) => {
    const found = members.find(({ name }) => name.startsWith(first === "Jay" ? "Ana" : "Mira"));
    return first === null || !found ? null : { userId: found.userId, name: found.name };
  };
  const ids = new Map(FORTY.map(({ name }) => [name, randomUUID()]));
  const forty = FORTY.map((it) => ({
    ...summary,
    id: ids.get(it.name),
    name: it.name,
    owner: ownerOf(it.owner),
    source: it.source,
    once: cents(it.once),
    monthly: cents(it.monthly),
    addedOn: it.addedOn,
    state: it.closedOn === undefined ? "open" : it.lost ? "lost" : "won",
    closedOn: it.closedOn ?? null,
    lostReason: it.lost ?? null,
    renews: it.renews === undefined ? null : { id: ids.get(it.renews), name: it.renews },
    closesOn: typeof it.closesIn === "number" ? `${monthAfter(today(), it.closesIn)}-28` : null,
  }));
  await page.route(`**/api/workspaces/${workspaceIn(workspace)}/deals`, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: api.deals.list.response.parse({ stages, views, deals: forty }) })
      : route.fallback(),
  );
}

test("forty deals give the numbers that were counted by hand, and each leads to its deals", async ({
  team: { mira, workspace },
}) => {
  await answerForty(mira, workspace);
  const reports = `${workspace}/sales/reports?period=${YEAR_2026}`;
  await mira.goto(reports);
  await expect(card(mira, "Won once")).toContainText("€209,250.5014 deals");
  await expect(card(mira, "Won monthly")).toContainText(
    "€4,9807 of 14 won deals bring new money each month.",
  );
  await expect(card(mira, "Deals won")).toContainText("47 %14 of 30 closed deals");
  await expect(card(mira, "Days to win")).toContainText("25Half were faster. 14 won deals");
  const months = mira.getByRole("table", { name: "Won once, by month" }).getByRole("row");
  await expect(months).toHaveText([
    "MonthWon onceDeals",
    "January 2026€12,0001 deal",
    "February 2026€18,5002 deals",
    "March 2026€00 deals",
    "April 2026€43,200.502 deals",
    "May 2026€01 deal",
    "June 2026€73,8002 deals",
    "July 2026€00 deals",
    "August 2026€00 deals",
    "September 2026€1,5002 deals",
    "October 2026€22,0001 deal",
    "November 2026€7,2501 deal",
    "December 2026€31,0002 deals",
  ]);
  await expect(mira.getByText("8 deals, €154,000 + €2,650 a month")).toBeVisible();
  await expect(rows(mira, "Open deals, by expected month")).toHaveText([
    "Before this month€25,500 + €200 a month",
    `${monthName(0)}€56,500 + €1,800 a month`,
    `${monthName(1)}€60,000 + €650 a month`,
    "No closing day€12,000",
  ]);
  const sources = rows(mira, "Where won deals came from");
  await expect(sources).toHaveCount(6);
  for (const [index, [name, won, closed]] of [
    ["Referral", 5, 8],
    ["Existing customer", 4, 4],
    ["Inbound", 2, 9],
    ["Outreach", 1, 5],
    ["Event", 1, 2],
    ["No source", 1, 2],
  ].entries()) {
    const row = sources.nth(index);
    await expect(row.getByRole("link", { name: `${name}: ${won} won`, exact: true })).toBeVisible();
    await expect(row.getByRole("link", { name: `${name}: ${closed} won or lost` })).toBeVisible();
  }
  await expect(rows(mira, "Why we lost")).toHaveText([
    "No answer6",
    "Bad timing4",
    "Too expensive3",
    "Chose someone else2",
    "Other1",
  ]);

  const link = (name: string) => mira.getByRole("main").getByRole("link", { name, exact: true });
  for (const [open, count] of [
    [() => link("14 deals").click(), 14],
    [() => card(mira, "Won monthly").getByRole("link", { name: "14 won deals" }).click(), 14],
    [() => card(mira, "Days to win").getByRole("link", { name: "14 won deals" }).click(), 14],
    [() => link("30 closed deals").click(), 30],
    [() => link("16 deals").click(), 16],
    [() => link("Referral: 5 won").click(), 5],
    [() => link("Inbound: 9 won or lost").click(), 9],
    [() => link("No source: 2 won or lost").click(), 2],
    [() => rows(mira, "Why we lost").nth(2).getByRole("link").click(), 3],
  ] as const) {
    await mira.goto(reports);
    await open();
    await expect(deals(mira)).toHaveCount(count);
  }
  // Open deals stand on the board, whatever the period.
  await mira.goto(reports);
  await rows(mira, "Open deals, by expected month").first().getByRole("link").click();
  await expect(mira.getByText("€25,500 once and €200 a month in 2 deals")).toBeVisible();
  // The file has the numbers of the period and the owner that are chosen.
  await mira.goto(reports);
  const all = await exported(mira);
  expect(all.name).toBe("Reports 2026-01-01 to 2026-12-31.csv");
  expect(all.rows).toContain('"Won and lost","Won once","14","","209250.5","","",""');
  expect(all.rows).toContain('"Won once, by month","April 2026","2","","43200.5","","",""');
  await pick(mira, "Owner", "Ana Rivera");
  await expect(card(mira, "Won once")).toContainText("€59,750");
  const hers = await exported(mira);
  expect(hers.name).toBe("Reports 2026-01-01 to 2026-12-31 Ana Rivera.csv");
  expect(hers.rows).toContain('"Won and lost","Deals won","6","11","","","55",""');
  // By keyboard the months show up as a table.
  await mira.goto(reports);
  const june = months.nth(6).getByRole("link");
  await june.focus();
  await expect(months.nth(6)).toBeInViewport();
  await mira.keyboard.press("Enter");
  await expect(deals(mira)).toHaveCount(2);
  await expect(mira.getByRole("main")).toContainText("Portal Fjord");
});

test("the period and the owner stand in the address and count only theirs", async ({
  team: { mira, workspace },
}) => {
  await answerForty(mira, workspace);
  await mira.goto(`${workspace}/sales`);
  await mira.getByRole("link", { name: "Reports", exact: true }).click();
  await expect(heading(mira, "Reports")).toBeVisible();
  await expect(mira.getByRole("combobox", { name: "Period" })).toContainText("Last 12 months");
  await pick(mira, "Period", "Other days…");
  const dialog = mira.getByRole("dialog");
  await dialog.getByLabel("First day").fill("2026-03-01");
  await dialog.getByLabel("Last day").fill("2026-02-01");
  await dialog.getByRole("button", { name: "Show these days" }).click();
  await expect(dialog.getByText("This day is before the first.")).toBeVisible();
  await dialog.getByLabel("First day").fill("2026-01-01");
  await dialog.getByLabel("Last day").fill("2026-12-31");
  await dialog.getByRole("button", { name: "Show these days" }).click();
  await expect(mira.getByRole("combobox", { name: "Period" })).toContainText(
    "1 Jan 2026 to 31 Dec 2026",
  );
  await pick(mira, "Owner", "Ana Rivera");
  await expect(card(mira, "Won once")).toContainText("€59,7506 deals");
  await expect(mira).toHaveURL(/\/reports\?period=2026-01-01\.\.2026-12-31&owner=[0-9a-f-]{36}$/u);
  await mira.reload();
  await expect(card(mira, "Won monthly")).toContainText(
    "€7803 of 6 won deals bring new money each month.",
  );
  await expect(card(mira, "Deals won")).toContainText("55 %6 of 11 closed deals");
  await expect(card(mira, "Days to win")).toContainText("21");
  await expect(rows(mira, "Why we lost")).toHaveText(["Bad timing3", "No answer2"]);
  await mira.getByRole("link", { name: "11 closed deals" }).click();
  await expect(deals(mira)).toHaveCount(11);
  await mira.goBack();

  // A period without a deal says so and shows no number that nobody can know.
  await mira.goto(`${workspace}/sales/reports?period=2024-01-01..2024-01-31`);
  await expect(card(mira, "Won once")).toContainText("€00 deals");
  await expect(card(mira, "Won monthly")).toContainText("€0No new money each month");
  await expect(card(mira, "Deals won")).toContainText("–None was won or lost");
  await expect(card(mira, "Days to win")).toContainText("–Not known yet");
  await expect(mira.getByText("Nothing was won once in this period.")).toBeVisible();
  await expect(mira.getByText("No deal was lost in this period.")).toBeVisible();
});

for (const width of [1280, 390]) {
  test(`a deal that someone wins counts at once for everyone at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    await ana.setViewportSize({ width, height: 844 });
    await ana.goto(`${workspace}/sales/reports`);
    await expect(ana.getByText("Nothing to count yet")).toBeVisible();
    const company = await addCompany(mira, workspace);
    const deal = await addDeal(mira, workspace, {
      companyId: company.id,
      name: "Customer portal",
      once: 12_850_000,
      monthly: 180_000,
      source: "referral",
    });
    await expect(card(ana, "Days to win")).toContainText("–");
    await expect(ana.getByText("1 deal, €128,500 + €1,800 a month")).toBeVisible();
    await callApi(
      mira,
      api.deals.close,
      { workspaceId: workspaceIn(workspace), dealId: deal.id },
      {
        to: "won",
        id: randomUUID(),
        on: today(),
        once: 12_850_000,
        monthly: 180_000,
        startsOn: null,
        endsOn: null,
        project: { kind: "none" },
        followUps: [],
        customerFrom: "prospect",
        saw: { once: 12_850_000, monthly: 180_000, startsOn: null, endsOn: null, projectId: null },
      },
    );
    await expect(card(ana, "Won once")).toContainText("€128,500");
    await expect(card(ana, "Deals won")).toContainText("100 %1 of 1 closed deal");
    await expect(card(ana, "Won monthly")).toContainText("1 of 1 won deal brings new money");
    await expect(card(ana, "Days to win")).toContainText("0Half were faster. 1 won deal");
    await expect(ana.getByText("No deal is open now.")).toBeVisible();
    expect(await ana.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}
