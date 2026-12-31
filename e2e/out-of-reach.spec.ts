import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import { addCompany, addIssue, callApi, test, workspaceIn } from "./person.ts";

/** Coming back to the window asks for everything on the screen again. */
const comeBack = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));

async function beginCompany(page: Page, name: string) {
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("new company");
  await page.getByRole("option", { name: "New company" }).click();
  const dialog = page.getByRole("dialog", { name: "New company" });
  await dialog.getByLabel("Name").fill(name);
  return dialog;
}

/** Something of Mira that Ana reads. `take` puts it out of the reach of Ana. */
interface Shared {
  path: string;
  /** Words that only stand on the screen of it. */
  words: string;
  take: () => Promise<void>;
}

const records: Array<[string, (mira: Page, ana: Page, workspace: string) => Promise<Shared>]> = [
  [
    "a page",
    async (mira, _ana, workspace) => {
      const workspaceId = workspaceIn(workspace);
      const everyone = { kind: "everyone" } as const;
      const { id: pageId } = await callApi(
        mira,
        api.pages.create,
        { workspaceId },
        { title: "Salaries", body: "Everyone earns the same.", parentId: null, access: everyone },
      );
      return {
        path: `${workspace}/brain/${pageId}`,
        words: "Everyone earns the same.",
        take: async () => {
          await callApi(
            mira,
            api.pages.setAccess,
            { workspaceId, pageId },
            { access: { kind: "selected", readerIds: [], roleIds: [] }, base: everyone },
          );
        },
      };
    },
  ],
  [
    "a note for an agent",
    async (mira, ana, workspace) => {
      const target = { workspaceId: workspaceIn(workspace), agentId: randomUUID() };
      await callApi(mira, api.agents.create, target, {
        skillIds: [],
        name: "Payroll desk",
        face: "🦊",
        instructions: "Help.",
        model: null,
        access: { kind: "private" },
      });
      const { user } = await callApi(ana, api.accounts.me, {}, null);
      const userId = user?.id ?? "";
      await callApi(mira, api.agents.share, target, { userIds: [userId] });
      return {
        path: `${workspace}/agents/${target.agentId}/note`,
        words: "Payroll desk gets this note",
        take: async () => {
          await callApi(mira, api.agents.stopSharing, { ...target, userId }, null);
        },
      };
    },
  ],
  [
    "an issue",
    async (mira, _ana, workspace) => {
      const path = await addIssue(mira, workspace, {
        title: "Cut the budget",
        body: "Half of it goes.",
      });
      const number = path.split("/").at(-1) ?? "";
      return {
        path,
        words: "Half of it goes.",
        take: async () => {
          await callApi(
            mira,
            api.issues.trash,
            { workspaceId: workspaceIn(workspace), number },
            null,
          );
        },
      };
    },
  ],
  [
    "a company",
    async (mira, _ana, workspace) => {
      const { id: companyId } = await addCompany(mira, workspace, {
        name: "Northstar",
        about: "Maps for hikers",
      });
      return {
        path: `${workspace}/sales/companies/${companyId}`,
        words: "Maps for hikers",
        take: async () => {
          await callApi(
            mira,
            api.companies.trash,
            { workspaceId: workspaceIn(workspace), companyId },
            null,
          );
        },
      };
    },
  ],
];

for (const [name, share] of records) {
  test(`words about something else never bring back ${name} that is out of reach`, async ({
    team: { mira, ana, workspace },
  }) => {
    const { path, words, take } = await share(mira, ana, workspace);
    const shown = ana.getByText(words);
    await ana.goto(path);
    await expect(shown.first()).toBeVisible();
    const open = await ana.title();
    await take();
    await comeBack(ana);
    await expect(shown).toHaveCount(0);
    await expect(ana).not.toHaveTitle(open);

    const dialog = await beginCompany(ana, "Unmade");
    await expect(ana).not.toHaveTitle(open);
    await expect(shown).toHaveCount(0);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(ana.getByRole("alertdialog")).toContainText("Leave without saving?");
    await expect(shown).toHaveCount(0);
  });
}

test("a dialog asks about its own words also after what stands behind it was restored", async ({
  team: { mira, ana, workspace },
}) => {
  const { id: companyId } = await addCompany(mira, workspace, { about: "Maps for hikers" });
  const target = { workspaceId: workspaceIn(workspace), companyId };
  await ana.goto(`${workspace}/sales/companies/${companyId}`);
  const about = ana.getByText("Maps for hikers");
  await expect(about.first()).toBeVisible();
  const dialog = await beginCompany(ana, "Unmade");

  await callApi(mira, api.companies.trash, target, null);
  await comeBack(ana);
  await expect(about).toHaveCount(0);
  await callApi(mira, api.companies.restore, target, null);
  await comeBack(ana);
  await expect(about).not.toHaveCount(0);

  await dialog.getByRole("button", { name: "Cancel" }).click();
  const question = ana.getByRole("alertdialog", { name: "Leave without saving?" });
  await question.getByRole("button", { name: "Keep editing" }).click();
  await expect(dialog.getByLabel("Name")).toHaveValue("Unmade");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await question.getByRole("button", { name: "Leave without saving" }).click();
  await expect(dialog).toBeHidden();
});

test("words on one page never bring back another one on the way to it", async ({
  team: { mira, ana, workspace },
}) => {
  const workspaceId = workspaceIn(workspace);
  const everyone = { kind: "everyone" } as const;
  const create = (title: string, body: string) =>
    callApi(
      mira,
      api.pages.create,
      { workspaceId },
      { title, body, parentId: null, access: everyone },
    );
  const { id: pageId } = await create("Salaries", "Everyone earns the same.");
  const { id: planId } = await create("Plan", "We launch in May.");
  const text = ana.getByRole("textbox", { name: "Text", exact: true });
  const unavailable = ana.getByRole("heading", { name: "This item is unavailable" });
  await ana.goto(`${workspace}/brain/${pageId}`);
  await expect(text).toHaveText("Everyone earns the same.");
  await callApi(
    mira,
    api.pages.setAccess,
    { workspaceId, pageId },
    { access: { kind: "selected", readerIds: [], roleIds: [] }, base: everyone },
  );
  await comeBack(ana);
  await expect(unavailable).toBeVisible();

  await ana.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "Plan" }).click();
  await expect(text).toHaveText("We launch in May.");
  await ana.route(`**/pages/${planId}`, (route) =>
    route.request().method() === "PATCH" ? route.abort() : route.fallback(),
  );
  await text.fill("We launch in June.");
  // It was there for less than a frame, so only an observer sees it.
  const seen = await ana.evaluateHandle(() => {
    const words: Array<string> = [];
    new MutationObserver((changes) => {
      for (const { addedNodes } of changes) {
        words.push(...Array.from(addedNodes, (node) => node.textContent ?? ""));
      }
    }).observe(document, { subtree: true, childList: true });
    return words;
  });
  await ana.goBack();
  await ana.getByRole("button", { name: "Leave without saving" }).click();
  await expect(unavailable).toBeVisible();
  const all = (await seen.jsonValue()).join("\n");
  expect(all).toContain("This item is unavailable");
  expect(all).not.toContain("Everyone earns the same.");
  expect(all).not.toContain("Salaries");
});
