import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import type { DealViewSettings } from "../packages/shared/src/index.ts";
import {
  addCompany,
  addDeal,
  callApi,
  choose,
  confirm,
  heading,
  test,
  workspaceIn,
} from "./person.ts";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const main = (page: Page) => page.getByRole("main");
const dialog = (page: Page) => page.getByRole("dialog");
const saved = (page: Page, name: string) =>
  page.getByRole("list", { name: "Views" }).getByRole("listitem").filter({ hasText: name });
const link = (page: Page, name: string) => saved(page, name).getByRole("link");
const deals = (page: Page) => main(page).locator("[data-row]");

async function filterBy(page: Page, field: string, ...values: Array<string>) {
  await button(page, "Filter").click();
  await page.getByRole("menuitem", { name: field, exact: true }).click();
  for (const name of values) {
    await page.getByRole("menuitemcheckbox", { name, exact: true }).click();
  }
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
}

/** Portal is won for €24,000, Shop is lost over its price, and Audit and Care are open. */
async function addFour(page: Page, workspace: string) {
  const { id: companyId } = await addCompany(page, workspace);
  const workspaceId = workspaceIn(workspace);
  const on = new Date().toISOString().slice(0, 10);
  const portal = await addDeal(page, workspace, { companyId, name: "Portal", once: 2_400_000 });
  const shop = await addDeal(page, workspace, { companyId, name: "Shop", once: 900_000 });
  await addDeal(page, workspace, { companyId, name: "Audit", source: "event" });
  await addDeal(page, workspace, { companyId, name: "Care", monthly: 40_000 });
  await callApi(
    page,
    endpoints.closeDeal,
    { workspaceId, dealId: portal.id },
    {
      to: "won",
      id: randomUUID(),
      on,
      once: 2_400_000,
      monthly: null,
      startsOn: null,
      endsOn: null,
      project: { kind: "none" },
      followUps: [],
      customerFrom: "prospect",
      saw: { once: 2_400_000, monthly: null, startsOn: null, endsOn: null, projectId: null },
    },
  );
  await callApi(
    page,
    endpoints.closeDeal,
    { workspaceId, dealId: shop.id },
    { to: "lost", id: randomUUID(), on, reason: "price", note: null, followUps: [] },
  );
  return companyId;
}
/** Saves settings without the screen, for what a test needs and does not prove. */
const addView = (
  page: Page,
  workspace: string,
  name: string,
  settings: Partial<DealViewSettings>,
) =>
  callApi(
    page,
    endpoints.createView,
    { workspaceId: workspaceIn(workspace) },
    {
      id: randomUUID(),
      kind: "deal",
      name,
      settings: {
        view: "all",
        state: [],
        owner: [],
        stage: [],
        company: [],
        source: [],
        label: [],
        closes: [],
        closed: [],
        lostReason: [],
        followUp: [],
        fields: [],
        order: "closes",
        layout: "table",
        ...settings,
      },
    },
  );

test("a view of deals shows the same to everyone until someone updates it", async ({
  team: { mira, ana, workspace },
}) => {
  await addFour(mira, workspace);
  await ana.goto(`${workspace}/sales/deals`);
  await mira.goto(`${workspace}/sales/deals`);
  await filterBy(mira, "Closed", "This year");
  await expect(deals(mira)).toHaveCount(2);
  await main(mira).getByRole("button", { name: "Save view" }).click();
  const name = "What we won and lost this year, for the meeting with everyone on Monday";
  await dialog(mira).getByLabel("Name").fill(name);
  await dialog(mira).getByRole("button", { name: "Save view" }).click();
  await expect(heading(mira, name)).toBeVisible();
  await expect(mira).toHaveURL(/\/sales\/deals\?saved=[0-9a-f-]{36}$/u);

  // Without a reload, with the count of its deals.
  await expect(saved(ana, name)).toContainText("2");
  await link(ana, name).click();
  await expect(deals(ana)).toHaveCount(2);
  await expect(link(ana, name)).toHaveAttribute("aria-current", "page");
  await expect(ana.getByRole("link", { name: "Deals", exact: true }).first()).not.toHaveAttribute(
    "aria-current",
  );

  // What Ana changes stays hers, also on a deal and after a reload, until she updates the view.
  await filterBy(ana, "Lost because", "Too expensive");
  await expect(deals(ana)).toHaveCount(1);
  await main(ana).getByRole("link", { name: /Shop/u }).first().click();
  await expect(heading(ana, "Shop")).toBeVisible();
  await ana.goBack();
  await ana.reload();
  await expect(deals(ana)).toHaveCount(1);
  await expect(deals(mira)).toHaveCount(2);
  await button(ana, "Update view").click();
  await expect(button(ana, "Update view")).toHaveCount(0);
  await expect(deals(mira)).toHaveCount(1);

  // Of two different changes the second is refused.
  await button(mira, "Remove filter Lost because").click();
  await button(ana, "Remove filter Closed").click();
  await button(mira, "Update view").click();
  await expect(button(mira, "Update view")).toHaveCount(0);
  await expect(deals(mira)).toHaveCount(2);
  await button(ana, "Update view").click();
  await expect(ana.getByText("Someone else changed this view since.")).toBeVisible();
  await button(ana, "Reset").click();
  await expect(deals(ana)).toHaveCount(2);

  // It is none of the views of issues.
  await ana.goto(`${workspace}/issues`);
  await expect(heading(ana, "Active")).toBeVisible();
  await expect(saved(ana, name)).toHaveCount(0);
});

test("a view of deals is renamed and deleted for everyone", async ({
  team: { mira, ana, workspace },
}) => {
  await addFour(mira, workspace);
  const { id } = await addView(mira, workspace, "Won", { state: ["won"] });
  for (const page of [mira, ana]) {
    await page.goto(`${workspace}/sales/deals?saved=${id}`);
    await expect(deals(page)).toHaveCount(1);
  }
  await choose(mira, "View actions", "Rename view");
  await dialog(mira).getByLabel("Name").fill("Portals");
  await mira.keyboard.press("Enter");
  await expect(heading(mira, "Portals")).toBeVisible();
  await expect(heading(ana, "Portals")).toBeVisible();
  await choose(mira, "View actions", "Delete view");
  await confirm(mira, "Delete view");
  await expect(heading(mira, "Deals")).toBeVisible();
  await expect(ana.getByText("This view is unavailable")).toBeVisible();
  await ana.getByRole("link", { name: "Open Deals" }).click();
  await expect(main(ana)).toContainText("Audit");
  await expect(link(ana, "Portals")).toHaveCount(0);
});

test("a view keeps a stage, a customer and a field that are gone, and says so", async ({
  solo: { page, workspace },
}) => {
  const companyId = await addFour(page, workspace);
  const workspaceId = workspaceIn(workspace);
  const fieldId = randomUUID();
  await callApi(
    page,
    endpoints.changeSalesSettings,
    { workspaceId },
    { change: "addField", id: fieldId, kind: "deal", name: "Budget", type: "number", choices: [] },
  );
  const { stages } = await callApi(page, endpoints.deals, { workspaceId }, null);
  const [lead, qualified] = stages.map(({ id }) => id);
  const { id } = await addView(page, workspace, "Old", {
    stage: [lead ?? ""],
    company: [companyId],
    order: fieldId,
  });
  await page.goto(`${workspace}/sales/deals?saved=${id}`);
  await expect(deals(page)).toHaveCount(2);
  await callApi(
    page,
    endpoints.changeSalesSettings,
    { workspaceId },
    { change: "deleteField", id: fieldId },
  );
  await callApi(
    page,
    endpoints.changeSalesSettings,
    { workspaceId },
    { change: "deleteStage", id: lead ?? "", to: qualified ?? "" },
  );
  await expect(page.getByText("No deals match these filters")).toBeVisible();
  await expect(main(page).getByText("Deleted stage")).toBeVisible();
  await button(page, "Remove filter Stage").click();
  await expect(deals(page)).toHaveCount(2);
  await button(page, "Update view").click();
  await expect(button(page, "Update view")).toHaveCount(0);
  await callApi(page, endpoints.trashCompany, { workspaceId, companyId }, null);
  await expect(main(page).getByText("Customer without deals")).toBeVisible();
  await button(page, "Remove filter Customer").click();
  await expect(button(page, "Update view")).toBeVisible();
});
