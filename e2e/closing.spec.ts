import { randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import type { Winning } from "../packages/shared/src/index.ts";
import {
  addCompany,
  addDeal,
  addIssue,
  addProject,
  callApi,
  heading,
  loseAnswer,
  test,
  workspaceIn,
} from "./person.ts";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const link = (page: Page, name: string) => page.getByRole("link", { name, exact: true });
const main = (page: Page) => page.getByRole("main");
const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });
const dialog = (page: Page) => page.getByRole("dialog");
const activity = (page: Page) => region(page, "Activity");
const pageOf = (workspace: string, { id }: { id: string }) => `${workspace}/sales/deals/${id}`;

/** So many days from today, where the workspace is. */
const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

const win = (page: Page, workspace: string, dealId: string, input: Partial<Winning> = {}) =>
  callApi(
    page,
    api.deals.close,
    { workspaceId: workspaceIn(workspace), dealId },
    {
      to: "won",
      id: randomUUID(),
      on: day(0),
      once: null,
      monthly: 180_000,
      startsOn: null,
      endsOn: null,
      project: { kind: "none" },
      followUps: [],
      customerFrom: null,
      saw: { once: null, monthly: null, startsOn: null, endsOn: null, projectId: null },
      ...input,
    },
  );

test("two people win a deal at once, and there is one project with all that goes along", async ({
  team: { mira, ana, workspace },
}) => {
  const northstar = await addCompany(mira, workspace, { relationship: "prospect" });
  const portal = await addDeal(mira, workspace, {
    companyId: northstar.id,
    description: "One place for every board.",
    once: 2_400_000,
    monthly: 180_000,
  });
  await addIssue(mira, workspace, { title: "Ask Ren about the board", dealId: portal.id });
  await addIssue(mira, workspace, { title: "Prepare the login workshop", dealId: portal.id });
  for (const person of [mira, ana]) {
    await person.goto(pageOf(workspace, portal));
    await button(person, "Won").click();
    await expect(dialog(person)).toContainText("Customer portal is won");
    await expect(dialog(person).getByLabel("Monthly in EUR")).toHaveValue("1800");
  }
  const form = dialog(mira);
  await form.getByLabel("Ends").fill("2040-01-31");
  await form.getByLabel("Name").fill("Northstar portal");
  await button(mira, "Prepare the login workshop: Done").click();
  await mira.getByRole("menuitemradio", { name: "Move to the project" }).click();
  // The answer gets lost, so she sends it again.
  await loseAnswer(mira, "**/closing");
  await button(mira, "Mark as won").click();
  await expect(form.getByRole("alert")).toBeVisible();
  await button(mira, "Mark as won").click();
  await expect(dialog(mira)).toHaveCount(0);
  await expect(main(mira)).toContainText("Won on");

  await button(ana, "Mark as won").click();
  await expect(dialog(ana).getByRole("alert")).toContainText("Mira Klein won it on");
  await ana.keyboard.press("Escape");
  await expect(button(ana, "Reopen")).toBeVisible();

  await expect(activity(mira)).toContainText("won it on");
  await main(mira).getByRole("link", { name: "Open Northstar portal" }).click();
  await expect(main(mira)).toContainText("One place for every board.");
  await expect(button(mira, "Customer: Northstar")).toBeVisible();
  await expect(region(mira, "Deals").getByRole("link")).toHaveText([/Customer portal/u]);
  await link(mira, "Issues").last().click();
  await expect(main(mira)).toContainText("Prepare the login workshop");
  await expect(main(mira)).not.toContainText("Ask Ren about the board");
  const projects = await callApi(
    mira,
    api.projects.list,
    { workspaceId: workspaceIn(workspace) },
    null,
  );
  expect(projects).toHaveLength(1);

  // It left the board, and stands among the won ones and with its customer.
  await ana.goto(`${workspace}/sales/deals`);
  await expect(main(ana)).not.toContainText("Customer portal");
  await link(ana, "Won deals").click();
  await expect(heading(ana, "Won deals")).toBeVisible();
  await expect(row(ana, "Customer portal")).toContainText("Won");
  await ana.goto(`${workspace}/sales/companies/${northstar.id}`);
  await expect(button(ana, "Relationship: Customer")).toBeVisible();
  await expect(region(ana, "Deals")).toContainText("Won");
});

test("whoever wins a deal hears of a change meanwhile, and keeps what they typed", async ({
  team: { mira, ana, workspace },
}) => {
  const { id: companyId } = await addCompany(mira, workspace, { relationship: "prospect" });
  const { id: projectId } = await addProject(mira, workspace, { name: "Portal", companyId });
  const deal = await addDeal(mira, workspace, { companyId, once: 1_000_000, monthly: 50_000 });
  await mira.goto(pageOf(workspace, deal));
  await button(mira, "Won").click();
  const form = dialog(mira);
  await form.getByLabel("Once in EUR").fill("9000");
  const target = { workspaceId: workspaceIn(workspace), dealId: deal.id };
  for (const input of [
    { property: "once", from: 1_000_000, to: 1_500_000 },
    { property: "monthly", from: 50_000, to: 70_000 },
    { property: "endsOn", from: null, to: "2040-01-31" },
    { property: "project", from: null, to: projectId },
  ] as const) {
    await callApi(ana, api.deals.change, target, input);
  }
  // The deal behind the dialog has the new amount before she sends hers.
  await expect(mira.locator("main")).toContainText("€15,000");
  await button(mira, "Mark as won").click();
  const alert = form.getByRole("alert");
  await expect(alert).toContainText("from €10,000 to €15,000");
  await expect(alert).toContainText("from €500 to €700");
  await expect(alert).toContainText("linked the project Portal");
  await expect(alert).toContainText("The deal is not won yet.");
  await expect(form.getByLabel("Once in EUR")).toHaveValue("9000");
  await expect(form.getByLabel("Monthly in EUR")).toHaveValue("700");
  await expect(form.getByLabel("Ends")).toHaveValue("2040-01-31");
  await expect(button(mira, "Project: Portal").last()).toBeVisible();
  await button(mira, "Mark as won").click();
  await expect(form).toHaveCount(0);
  await expect(callApi(ana, api.deals.read, target, null)).resolves.toMatchObject({
    state: "won",
    once: 900_000,
    monthly: 70_000,
    endsOn: "2040-01-31",
    project: { id: projectId },
  });
});

test("a deal is won after a change to it that takes long, with its new amount", async ({
  team: { mira, workspace },
}) => {
  const { id: companyId } = await addCompany(mira, workspace);
  const deal = await addDeal(mira, workspace, { companyId, once: 1_000_000 });
  await mira.goto(pageOf(workspace, deal));
  const signals = new EventEmitter();
  const released = once(signals, "released");
  await mira.route(`**/deals/${deal.id}`, async (route) => {
    if (route.request().method() === "PATCH") {
      await released;
    }
    await route.fallback();
  });
  const closings: Array<string> = [];
  mira.on("request", (request) => {
    if (request.url().endsWith("/closing")) {
      closings.push(request.url());
    }
  });
  await button(mira, "Once: €10,000").click();
  await mira.getByRole("textbox", { name: "Once in" }).fill("18500");
  const changing = mira.waitForRequest((request) => request.method() === "PATCH");
  await mira.keyboard.press("Enter");
  await changing;
  await button(mira, "Won").click();
  const form = dialog(mira);
  const amount = form.getByLabel("Once in EUR");
  await button(mira, "Mark as won").click();
  await expect(amount).toBeDisabled();
  expect(closings).toEqual([]);
  signals.emit("released");
  // The dialog still had the old amount, so it asks her to look at the new one.
  await expect(form.getByRole("alert")).toContainText("from €10,000 to €18,500");
  await expect(amount).toHaveValue("18500");
  await button(mira, "Mark as won").click();
  await expect(form).toHaveCount(0);
  const target = { workspaceId: workspaceIn(workspace), dealId: deal.id };
  await expect(callApi(mira, api.deals.read, target, null)).resolves.toMatchObject({
    state: "won",
    once: 1_850_000,
  });
});

test("what somebody chooses while the changed deal still loads stays chosen", async ({
  team: { mira, ana, workspace },
}) => {
  const { id: companyId } = await addCompany(mira, workspace);
  const deal = await addDeal(mira, workspace, { companyId, once: 1_000_000 });
  await mira.goto(pageOf(workspace, deal));
  await button(mira, "Won").click();
  const form = dialog(mira);
  const amount = form.getByLabel("Once in EUR");
  const withLinks = form.getByRole("checkbox", { name: "Take over pages and links" });
  await expect(withLinks).toBeChecked();
  const signals = new EventEmitter();
  const released = once(signals, "released");
  // The form can be used again after the refusal, and only then asks what the deal is now. What the
  // screen behind it loads before that goes on.
  await mira.route(`**/deals/${deal.id}`, async (route) => {
    const isFree = await expect(amount)
      .toBeEnabled({ timeout: 500 })
      .then(
        () => true,
        () => false,
      );
    if (isFree) {
      await released;
    }
    await route.fallback();
  });
  await callApi(
    ana,
    api.deals.change,
    { workspaceId: workspaceIn(workspace), dealId: deal.id },
    { property: "once", from: 1_000_000, to: 1_500_000 },
  );
  await button(mira, "Mark as won").click();
  await expect(amount).toBeDisabled();
  await expect(amount).toBeEnabled();
  await withLinks.click();
  await expect(withLinks).not.toBeChecked();
  await expect(form.getByRole("alert")).toHaveCount(0);
  signals.emit("released");
  await expect(form.getByRole("alert")).toContainText("from €10,000 to €15,000");
  await expect(amount).toHaveValue("15000");
  await expect(withLinks).not.toBeChecked();
});

test("a project that exists is taken, unless it is of another customer", async ({
  team: { mira, workspace },
}) => {
  const northstar = await addCompany(mira, workspace, { relationship: "prospect" });
  const halden = await addCompany(mira, workspace, { name: "Halden Studio" });
  await addProject(mira, workspace, { name: "Portal", companyId: null });
  await addProject(mira, workspace, { name: "Website", companyId: halden.id });
  const portal = await addDeal(mira, workspace, { companyId: northstar.id });
  await mira.goto(pageOf(workspace, portal));
  await button(mira, "Won").click();
  await button(mira, "Existing").click();
  await button(mira, "Mark as won").click();
  await expect(dialog(mira).getByRole("alert")).toHaveText("Choose the project, or None.");
  await button(mira, "Project: No project").click();
  await expect(mira.getByRole("menuitemradio")).toHaveText(["No project", "Portal"]);
  await mira.getByRole("menuitemradio", { name: "Portal" }).click();
  await mira.getByRole("checkbox", { name: "Make Northstar a customer" }).click();
  await button(mira, "Mark as won").click();
  await expect(button(mira, "Project: Portal")).toBeVisible();
  await main(mira).getByRole("link", { name: "Open Portal" }).click();
  await expect(button(mira, "Customer: Northstar")).toBeVisible();
});

test("a lost deal has a reason, and comes back with one click", async ({
  team: { mira, ana, workspace },
}) => {
  const { id: companyId } = await addCompany(mira, workspace);
  const portal = await addDeal(mira, workspace, { companyId });
  await addIssue(mira, workspace, { title: "Call them", dealId: portal.id });
  await callApi(
    ana,
    api.salesActivity.follow,
    { workspaceId: workspaceIn(workspace) },
    { about: { kind: "deal", id: portal.id }, following: true },
  );
  await mira.goto(pageOf(workspace, portal));
  await button(mira, "Lost").click();
  await button(mira, "Mark as lost").click();
  await expect(dialog(mira)).toContainText("Choose the reason.");
  await dialog(mira).getByRole("combobox", { name: "Reason" }).click();
  await mira.getByRole("option", { name: "Chose someone else" }).click();
  await dialog(mira).getByLabel("Note").fill("They took Halden");
  await button(mira, "Mark as lost").click();
  await expect(main(mira)).toContainText("Chose someone else · They took Halden");
  await expect(button(mira, "1 finished")).toBeVisible();

  await ana.goto(`${workspace}/inbox`);
  await ana.getByRole("link", { name: /Mira Klein lost it/u }).click();
  await expect(main(ana)).toContainText("Customer portal");

  await button(mira, "Reopen").click();
  await expect(button(mira, "Won")).toBeVisible();
  await expect(activity(mira)).toContainText("opened it again");
  await mira.goto(`${workspace}/sales/deals`);
  await expect(main(mira)).toContainText("Customer portal");
});

const start = (page: Page) =>
  page.getByRole("button", { name: "Start renewal of Hosting 59" }).filter({ visible: true });
for (const width of [1280, 390]) {
  test(`what ends soon is renewed once, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    const { id: companyId } = await addCompany(mira, workspace);
    for (const days of [59, 60, 61]) {
      const { id } = await addDeal(mira, workspace, { companyId, name: `Hosting ${days}` });
      await win(mira, workspace, id, { endsOn: day(days) });
    }
    for (const person of [mira, ana]) {
      await person.setViewportSize({ width, height: 800 });
      await person.goto(`${workspace}/sales/renewals`);
    }
    const due = region(mira, "Ends within 60 days");
    await expect(due.getByRole("row")).toHaveText([/Customer/u, /Hosting 59/u, /Hosting 60/u]);
    await expect(due).toContainText("€3,600 a month");
    await expect(region(mira, "Ends later").getByRole("row")).toHaveText([
      /Customer/u,
      /Hosting 61/u,
    ]);
    await expect(start(ana)).toBeVisible();
    await Promise.all([start(mira).click(), start(ana).click()]);
    const renewal = row(mira, "Hosting 59").getByRole("link", { name: /Lead/u });
    await expect(renewal.filter({ visible: true })).toBeVisible();
    const { deals } = await callApi(
      mira,
      api.deals.list,
      { workspaceId: workspaceIn(workspace) },
      null,
    );
    expect(deals.filter(({ state }) => state === "open")).toHaveLength(1);

    await button(mira, "Actions for Hosting 60").click();
    await mira.getByRole("menuitem", { name: "Will not be renewed" }).click();
    await expect(row(mira, "Hosting 60")).toHaveCount(0);
    await button(mira, "Undo").click();
    await expect(row(mira, "Hosting 60")).toHaveCount(1);
    await button(mira, "Actions for Hosting 60").click();
    await mira.getByRole("menuitem", { name: "Will not be renewed" }).click();
    await expect(row(ana, "Hosting 60")).toHaveCount(0);
    expect(
      await mira.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
  });
}
