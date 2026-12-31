import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import { addCompany, addIssue, callApi, test, workspaceIn } from "./person.ts";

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
    // Coming back to the window asks for it again.
    await ana.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
    await expect(shown).toHaveCount(0);
    await expect(ana).not.toHaveTitle(open);
    const gone = await ana.title();

    await ana.keyboard.press("ControlOrMeta+k");
    await ana.keyboard.type("new company");
    await ana.getByRole("option", { name: "New company" }).click();
    const dialog = ana.getByRole("dialog", { name: "New company" });
    await dialog.getByLabel("Name").fill("Unmade");
    await expect(ana).toHaveTitle(gone);
    await expect(shown).toHaveCount(0);
    // Something that came back would stand in front of the dialog, which then closes without asking.
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(ana.getByRole("alertdialog")).toContainText("Leave without saving?");
    await expect(shown).toHaveCount(0);
  });
}
