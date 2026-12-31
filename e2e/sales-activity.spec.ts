import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api, endpoints } from "../packages/shared/src/index.ts";
import type { ActivityTarget } from "../packages/shared/src/index.ts";
import {
  addCompany,
  addContact,
  addDeal,
  callApi,
  choose,
  confirm,
  loseAnswer,
  test,
  workspaceIn,
} from "./person.ts";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const box = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
const link = (page: Page, name: string) => page.getByRole("link", { name, exact: true });
const activity = (page: Page) => page.getByRole("region", { name: "Activity" });
const entry = (page: Page, text: string) =>
  activity(page).getByRole("article").filter({ hasText: text });
const fact = (page: Page) => page.getByRole("main").getByText(/^(None yet|Call, |Email, )/u);
const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });
const news = (page: Page) => page.getByRole("list", { name: "What happened" });
const idOf = async (page: Page) => (await callApi(page, api.accounts.me, {}, null)).user.id;

/** Northstar with Ren Ito as the main contact of the deal Customer portal. */
async function seed(page: Page, workspace: string) {
  const company = await addCompany(page, workspace);
  const ren = await addContact(page, workspace, { company: { kind: "known", id: company.id } });
  const deal = await addDeal(page, workspace, { companyId: company.id, contactIds: [ren.id] });
  const target = { workspaceId: workspaceIn(workspace) };
  return {
    dealPath: `${workspace}/sales/deals/${deal.id}`,
    companyPath: `${workspace}/sales/companies/${company.id}`,
    contactPath: `${workspace}/sales/contacts/${ren.id}`,
    deal: { kind: "deal", id: deal.id } as const,
    company: { kind: "company", id: company.id } as const,
    say: (who: Page, about: ActivityTarget, body: string) =>
      callApi(who, endpoints.logActivity, target, {
        kind: "comment",
        id: randomUUID(),
        about,
        parentId: null,
        body,
      }),
  };
}

for (const width of [1280, 390]) {
  test(`a call is the last contact, and a comment after it is not, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    await mira.setViewportSize({ width, height: 820 });
    const { dealPath, companyPath, contactPath } = await seed(mira, workspace);
    await addCompany(mira, workspace, { name: "Brightwater" });
    await mira.goto(dealPath);
    await expect(fact(mira)).toHaveText("None yet");
    await button(mira, "Call").click();
    await expect(button(mira, "Remove Ren Ito")).toBeVisible();
    await box(mira, "About the call").fill("They want the board first.");
    await mira.getByLabel("Day", { exact: true }).fill("2099-01-03");
    await button(mira, "Log call").click();
    await expect(activity(mira).getByRole("alert")).toHaveText(
      "This day is still to come. Log it once it took place.",
    );
    await mira.getByLabel("Day", { exact: true }).fill("2025-01-03");
    // The answer gets lost, and trying again makes no second one.
    await loseAnswer(mira, "**/activity");
    await button(mira, "Log call").click();
    await expect(activity(mira).getByRole("alert")).toBeVisible();
    await expect(box(mira, "About the call")).toHaveValue("They want the board first.");
    await button(mira, "Log call").click();
    await expect(box(mira, "Comment")).toHaveValue("");
    await expect(entry(mira, "They want the board first.")).toHaveCount(1);
    await expect(entry(mira, "They want the board first.")).toContainText("Call with Ren Ito");
    await expect(fact(mira)).toHaveText("Call, 3 Jan 2025");

    await box(mira, "Comment").fill("Good news.");
    await box(mira, "Comment").press("ControlOrMeta+Enter");
    await expect(entry(mira, "Good news.")).toBeVisible();
    await expect(fact(mira)).toHaveText("Call, 3 Jan 2025");
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    for (const path of [companyPath, contactPath]) {
      await mira.goto(path);
      await expect(fact(mira)).toHaveText("Call, 3 Jan 2025");
      const call = entry(mira, "They want the board first.");
      await expect(call.getByRole("button", { name: "Actions for your call" })).toHaveCount(0);
      await expect(call.getByRole("link", { name: "Customer portal" })).toHaveAttribute(
        "href",
        dealPath,
      );
      expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    await mira.goto(`${workspace}/sales/companies?order=lastContact`);
    await expect(row(mira, "Northstar")).toContainText("Call, 3 Jan 2025");
    await expect(mira.getByRole("row").nth(1)).toContainText("Northstar");
    await ana.goto(`${workspace}/sales/companies`);
    await expect(ana.getByRole("row").nth(1)).toContainText("Brightwater");
    await button(ana, "Order: Name").click();
    await ana.getByRole("menuitemradio", { name: "Last contact" }).click();
    await expect(ana.getByRole("row").nth(1)).toContainText("Northstar");
    await ana.goto(`${workspace}/sales/contacts`);
    await expect(row(ana, "Ren Ito")).toContainText("Call, 3 Jan 2025");
  });
}

test("only its author changes and deletes a call, and the last contact follows", async ({
  team: { mira, ana, workspace },
}) => {
  const { dealPath } = await seed(mira, workspace);
  await mira.goto(dealPath);
  await ana.goto(dealPath);
  await button(mira, "Email").click();
  await mira.getByLabel("Day", { exact: true }).fill("2025-01-03");
  await box(mira, "About the email").fill("The offer is out.");
  await box(mira, "About the email").press("ControlOrMeta+Enter");
  await expect(entry(ana, "The offer is out.")).toContainText("Email with Ren Ito");
  await expect(button(ana, "Actions for your email")).toHaveCount(0);

  await choose(mira, "Actions for your email", "Edit");
  await expect(box(mira, "About the email")).toHaveValue("The offer is out.");
  await entry(mira, "Email").getByLabel("Day", { exact: true }).fill("2025-02-04");
  await button(mira, "Remove Ren Ito").last().click();
  await box(mira, "About the email").fill("The offer is out, without Ren.");
  await button(mira, "Save").click();
  await expect(entry(ana, "The offer is out, without Ren.")).toContainText("Edited");
  await expect(entry(ana, "The offer is out, without Ren.")).not.toContainText("Ren Ito");
  await expect(fact(ana)).toHaveText("Email, 4 Feb 2025");

  await choose(mira, "Actions for your email", "Delete");
  await confirm(mira, "Delete email");
  await expect(entry(ana, "The offer is out")).toHaveCount(0);
  await expect(fact(ana)).toHaveText("None yet");
});

test("a mention on a deal is news for that person alone, and an answer for who follows", async ({
  team: { mira, ana, workspace },
}) => {
  const { dealPath, deal, say } = await seed(mira, workspace);
  await ana.goto(dealPath);
  await box(ana, "Comment").focus();
  await ana.keyboard.type("Can you look, @mi");
  await expect(ana.getByRole("option", { name: /^Mira Klein/u })).toBeVisible();
  await ana.keyboard.press("Enter");
  await button(ana, "Comment").last().click();
  await expect(entry(ana, "Can you look, @Mira Klein")).toBeVisible();
  await ana.goto(`${workspace}/inbox`);
  await expect(ana.getByText("You are all caught up")).toBeVisible();

  await mira.goto(`${workspace}/inbox`);
  await expect(mira.getByRole("heading", { name: "Customer portal" })).toBeVisible();
  await expect(news(mira).getByRole("listitem")).toHaveCount(1);
  await expect(news(mira)).toContainText("Ana Rivera mentioned you");
  await link(mira, "Open deal").click();
  await expect(button(mira, "Following")).toBeVisible();
  await entry(mira, "Can you look").getByRole("button", { name: "Reply" }).click();
  await box(mira, "Reply to Ana Rivera").fill("Looks right.");
  await box(mira, "Reply to Ana Rivera").press("ControlOrMeta+Enter");
  await expect(entry(mira, "Can you look").getByText("Looks right.")).toBeVisible();
  await expect(news(ana)).toContainText("Mira Klein commented");
  await expect(news(ana)).toContainText("Looks right.");
  await mira.goto(`${workspace}/inbox`);
  await expect(mira.getByText("You are all caught up")).toBeVisible();

  // Whoever stops following hears only of what is for them.
  await link(ana, "Open deal").click();
  await button(ana, "Following").click();
  await expect(button(ana, "Follow")).toBeVisible();
  await ana.goto(`${workspace}/inbox`);
  await expect(ana.getByText("You are all caught up")).toBeVisible();
  await say(mira, deal, "One more thing.");
  await say(mira, deal, `And this, <person:${await idOf(ana)}>.`);
  await expect(news(ana).getByRole("listitem")).toHaveCount(1);
  await expect(news(ana)).toContainText("And this, @Ana Rivera.");
});

test("whoever becomes the owner hears of it, and a company shows what happened on its deals", async ({
  team: { mira, ana, workspace },
}) => {
  const { companyPath, dealPath, deal, company, say } = await seed(mira, workspace);
  await say(mira, deal, "They compare us with two others.");
  await say(mira, company, "A company of 40 people.");
  await mira.goto(companyPath);
  await button(mira, "Owner: No owner").click();
  await mira.getByRole("menuitemradio", { name: "Ana Rivera" }).click();
  await ana.goto(`${workspace}/inbox`);
  await expect(ana.getByRole("heading", { name: "Northstar" })).toBeVisible();
  await expect(news(ana)).toContainText("Mira Klein made you the owner");
  await button(ana, "Mark as read").click();
  await expect(ana.getByText("You are all caught up")).toBeVisible();

  await ana.goto(companyPath);
  const onDeal = entry(ana, "They compare us with two others.");
  await expect(onDeal.getByRole("button", { name: "Reply" })).toHaveCount(0);
  await expect(
    entry(ana, "A company of 40 people.").getByRole("button", { name: "Reply" }),
  ).toBeVisible();
  await onDeal.getByRole("link", { name: "Customer portal" }).click();
  await expect(ana).toHaveURL(new RegExp(`${dealPath}$`, "u"));
  await expect(entry(ana, "A company of 40 people.")).toHaveCount(0);
  await expect(
    entry(ana, "They compare us with two others.").getByRole("button", { name: "Reply" }),
  ).toBeVisible();
});
