import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api, endpoints } from "../packages/shared/src/index.ts";
import { newAgent } from "./desk.ts";
import {
  addCompany,
  addContact,
  addDeal,
  callApi,
  heading,
  holdAnswer,
  newMark,
  test,
  workspaceIn,
} from "./person.ts";

const box = (page: Page) => page.getByRole("textbox", { name: "Comment", exact: true });
const threads = (page: Page) => page.getByRole("region", { name: "Threads" });
const entry = (page: Page, text: string) =>
  page.getByRole("region", { name: "Activity" }).getByRole("article").filter({ hasText: text });

async function seed(page: Page, workspace: string) {
  const company = await addCompany(page, workspace);
  const ren = await addContact(page, workspace, { company: { kind: "known", id: company.id } });
  const deal = await addDeal(page, workspace, { companyId: company.id, contactIds: [ren.id] });
  return {
    company: { id: company.id, path: `${workspace}/sales/companies/${company.id}` },
    contact: { id: ren.id, path: `${workspace}/sales/contacts/${ren.id}` },
    deal: { id: deal.id, path: `${workspace}/sales/deals/${deal.id}` },
  };
}

/** Writes a comment that names an agent, with only the keyboard. */
async function ask(page: Page, name: string, words: string) {
  await box(page).focus();
  await page.keyboard.type(`@${name.slice(0, 3).toLowerCase()}`);
  await expect(page.getByRole("option", { name: new RegExp(`^${name}`, "u") })).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.type(words);
  await page.keyboard.press("ControlOrMeta+Enter");
}

for (const [width, kind, title] of [
  [1280, "deal", "Customer portal"],
  [390, "company", "Northstar"],
] as const) {
  test(`someone asks an agent on a ${kind}, which works in one thread, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    const cleo = await newAgent(mira, workspace, "Cleo", "public", "works");
    const { path } = (await seed(mira, workspace))[kind];
    await mira.setViewportSize({ width, height: 820 });
    await mira.goto(path);
    await ana.goto(path);
    await expect(threads(ana)).toHaveCount(0);
    const words = `what is open ${newMark()}?`;
    const { release } = await holdAnswer(words, {});
    await ask(mira, "Cleo", words);
    await expect(entry(ana, `@Cleo ${words}`)).toBeVisible();
    await expect(threads(mira).getByRole("link", { name: /^Cleo Working/u })).toBeVisible();
    await release();
    const thread = threads(ana).getByRole("link", { name: /^Cleo Finished/u });
    await expect(thread).toBeVisible();
    await ask(ana, "Cleo", "and what else?");
    await expect(entry(mira, "and what else?")).toBeVisible();
    await expect(threads(mira).getByRole("link")).toHaveCount(1);
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    await threads(mira).getByRole("link").click();
    await expect(mira).toHaveURL(new RegExp(`/agents/${cleo}/threads/`, "u"));
    await expect(mira.getByText(`Comment on the ${kind} “${title}”:`)).toHaveCount(2);
    expect(await mira.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await mira.getByRole("main").getByRole("link", { name: title, exact: true }).click();
    await expect(mira).toHaveURL(new RegExp(`${path}$`, "u"));
  });
}

test("the thread with an agent of one person stays theirs on a deal, and everyone reads its comment", async ({
  team: { mira, ana, workspace },
}) => {
  await newAgent(mira, workspace, "Scout", "private", "follows");
  const { deal } = await seed(mira, workspace);
  await mira.goto(deal.path);
  await ana.goto(deal.path);
  await box(ana).fill("@sco");
  await expect(ana.getByRole("option", { name: /^Scout/u })).toHaveCount(0);
  const input = { kind: "comment", on: "deal", id: deal.id, text: "The offer is ready." };
  await ask(mira, "Scout", `Calls: ${JSON.stringify([[{ name: "log_activity", input }]])}`);
  await expect(entry(ana, "The offer is ready.").last()).toContainText("Scout");
  await expect(threads(mira).getByRole("link", { name: /^Scout/u })).toBeVisible();
  await expect(threads(ana)).toHaveCount(0);
});

test("a pasted address in Sales becomes a link with the name of now, on a page and in a comment", async ({
  team: { mira, ana, workspace },
}) => {
  const { company, contact, deal } = await seed(mira, workspace);
  const target = { workspaceId: workspaceIn(workspace) };
  const { id } = await callApi(mira, endpoints.createPage, target, {
    title: "Plan",
    body: "First:",
    parentId: null,
    access: { kind: "everyone" },
  });
  await mira.goto(`${workspace}/brain/${id}`);
  const text = mira.getByRole("textbox", { name: "Text", exact: true });
  const linkIn = (name: string) => text.getByRole("link", { name, exact: true });
  const { origin } = new URL(mira.url());
  await text.click();
  await mira.keyboard.press("ControlOrMeta+End");
  for (const { path } of [company, contact, deal]) {
    await mira.keyboard.type(" ");
    await text.evaluate((node, words) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", words);
      node.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true }));
    }, origin + path);
  }
  for (const name of ["Northstar", "Ren Ito", "Customer portal"]) {
    await expect(linkIn(name)).toBeVisible();
  }
  await mira.keyboard.press("ControlOrMeta+s");
  await expect(mira.getByTitle("Saved", { exact: true })).toBeVisible();
  const { body } = await callApi(mira, endpoints.page, { ...target, pageId: id }, null);
  expect(body).toContain(`<company:${company.id}>`);
  expect(body).toContain(`<contact:${contact.id}>`);
  expect(body).toContain(`<deal:${deal.id}>`);

  // It follows what a teammate does, without a reload.
  await callApi(
    ana,
    endpoints.changeDeal,
    { ...target, dealId: deal.id },
    { property: "name", from: "Customer portal", to: "Client portal" },
  );
  await expect(linkIn("Client portal")).toBeVisible();
  await callApi(ana, endpoints.trashContact, { ...target, contactId: contact.id }, null);
  await expect(linkIn("A contact that is gone")).toBeVisible();
  await linkIn("Client portal").click();
  await expect(mira).toHaveURL(new RegExp(`${deal.path}$`, "u"));

  await box(mira).fill(`Ask ${origin}${company.path} first`);
  await mira.keyboard.press("ControlOrMeta+Enter");
  await expect(
    entry(mira, "Ask Northstar first").getByRole("link", { name: "Northstar" }),
  ).toHaveAttribute("href", company.path);
});

for (const width of [1280, 390]) {
  test(`search finds and makes companies, contacts and deals at ${width}px`, async ({
    solo: { page, workspace },
  }) => {
    const { deal, contact } = await seed(page, workspace);
    const target = { workspaceId: workspaceIn(workspace) };
    await callApi(page, api.salesActivity.log, target, {
      kind: "call",
      id: randomUUID(),
      about: { kind: "deal", id: deal.id },
      day: "2025-01-03",
      contactIds: [],
      body: "They compare us with two others.",
    });
    await page.setViewportSize({ width, height: 820 });
    await page.goto(`${workspace}/inbox`);
    await expect(heading(page, "Inbox")).toBeVisible();
    const open = async (words: string) => {
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.keyboard.press("ControlOrMeta+k");
      await expect(page.getByPlaceholder(/^Search pages/u)).toBeFocused();
      await page.keyboard.type(words);
    };
    const group = (name: string) => page.getByRole("group", { name }).getByRole("option");
    await open("northstar");
    await expect(group("Companies")).toHaveText(/^Northstar/u);
    await expect(group("Contacts")).toContainText("Ren ItoNorthstar");
    await expect(group("Deals")).toContainText("Customer portalNorthstar");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await group("Contacts").click();
    await expect(page).toHaveURL(new RegExp(`${contact.path}$`, "u"));

    await open("compare");
    await expect(group("Deals").locator("mark")).toHaveText("compare");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`${deal.path}$`, "u"));

    for (const [words, title] of [
      ["new company", "New company"],
      ["new contact", "New contact"],
      ["new deal", "New deal"],
    ] as const) {
      await open(words);
      await expect(page.getByRole("option", { name: title })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: title });
      await expect(dialog).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    }
    await open("follow-ups");
    await page.keyboard.press("Enter");
    await expect(heading(page, "Follow-ups")).toBeVisible();
  });
}
