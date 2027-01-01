import { randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { z } from "zod";
import { api } from "../packages/shared/src/index.ts";
import {
  addCompany,
  addDeal,
  addObjective,
  addProject,
  callApi,
  delayAnswer,
  test,
  workspaceIn,
} from "./person.ts";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const linksOf = (page: Page) => page.getByRole("region", { name: "Links" }).getByRole("link");
const link = z.object({
  to: z.object({ pageId: z.string().optional(), url: z.string().optional() }),
});

const addPage = async (page: Page, workspace: string, title: string) => {
  const { id } = await callApi(
    page,
    api.pages.create,
    { workspaceId: workspaceIn(workspace) },
    { title, body: "", parentId: null, access: { kind: "everyone" } },
  );
  return id;
};

/** Opens the picker with the keyboard and types. It does not wait until the button takes a press. */
async function find(page: Page, action: string, words: string) {
  await button(page, action).press("Enter");
  await expect(page.getByRole("combobox", { name: action })).toBeFocused();
  await page.keyboard.type(words);
}
async function add(page: Page, action: string, name: string) {
  await find(page, action, name);
  await expect(page.getByRole("option")).toHaveText([name]);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("combobox", { name: action })).toHaveCount(0);
}

/** Keeps the next change of this from the server until `release`. */
async function holdChange(page: Page, url: string) {
  const signals = new EventEmitter();
  const [arrived, released] = [once(signals, "arrived"), once(signals, "released")];
  let isHeld = false;
  await page.route(url, async (route) => {
    if (route.request().method() === "PATCH" && !isHeld) {
      isHeld = true;
      signals.emit("arrived");
      await released;
    }
    await route.fallback();
  });
  return { arrived, release: () => signals.emit("released") };
}

const kinds: Record<string, (page: Page, workspace: string) => Promise<[string, string]>> = {
  project: async (page, workspace) => {
    const { id } = await addProject(page, workspace);
    return [`projects/${id}`, `projects/${id}`];
  },
  company: async (page, workspace) => {
    const { id } = await addCompany(page, workspace);
    return [`sales/companies/${id}`, `companies/${id}`];
  },
  deal: async (page, workspace) => {
    const { id: companyId } = await addCompany(page, workspace);
    const { id } = await addDeal(page, workspace, { companyId });
    return [`sales/deals/${id}`, `deals/${id}`];
  },
};
for (const [kind, create] of Object.entries(kinds)) {
  test(`links of a ${kind} are added while the first is on its way`, async ({
    solo: { page, workspace },
  }) => {
    const rollout = await addPage(page, workspace, "Rollout");
    const budget = await addPage(page, workspace, "Budget");
    const [screen, address] = await create(page, workspace);
    await page.goto(`${workspace}/${screen}`);
    const sent: Array<string | undefined> = [];
    page.on("request", (request) => {
      if (request.method() === "PATCH") {
        const { to } = link.parse(request.postDataJSON());
        sent.push(to.pageId ?? to.url);
      }
    });
    const held = await delayAnswer(page, "PATCH", `**/${address}`);
    await add(page, "Add link", "Rollout");
    await held.arrived;
    // It is still in the list to choose from. Whoever takes it twice has it once.
    await add(page, "Add link", "Rollout");
    await add(page, "Add link", "Budget");
    await find(page, "Add link", "example.com/manual");
    await page.keyboard.press("Enter");
    const title = page.getByRole("dialog").getByLabel("Title");
    await expect(title).toBeEditable();
    await title.fill("Manual");
    await page.keyboard.press("Enter");
    held.release();
    // Its link is the last of four, and each waits until the one before is saved and read again.
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 45_000 });
    await expect(linksOf(page)).toHaveText(["Budget", "Manual", "Rollout"]);
    expect(sent).toEqual([rollout, rollout, budget, "https://example.com/manual"]);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await page.reload();
    await expect(linksOf(page)).toHaveText(["Budget", "Manual", "Rollout"]);
  });
}

test("a refused link says so, also when another is added meanwhile", async ({
  solo: { page, workspace },
}) => {
  const workspaceId = workspaceIn(workspace);
  const { id } = await addProject(page, workspace);
  const [rollout, plan] = [
    await addPage(page, workspace, "Rollout"),
    await addPage(page, workspace, "Plan"),
  ];
  await addPage(page, workspace, "Budget");
  await page.goto(`${workspace}/projects/${id}`);
  const refusal = page.getByText("This page is no longer there. The link was not added.");

  // The refusal comes while the list to choose from is open.
  const first = await holdChange(page, `**/projects/${id}`);
  await add(page, "Add link", "Rollout");
  await first.arrived;
  await callApi(page, api.pages.trash, { workspaceId, pageId: rollout }, null);
  await find(page, "Add link", "Budget");
  first.release();
  await expect(refusal).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(linksOf(page)).toHaveText(["Budget"]);
  await expect(refusal).toBeVisible();

  // Here it comes while someone writes the title of a web address, which has nothing to do with it.
  const second = await holdChange(page, `**/projects/${id}`);
  await add(page, "Add link", "Plan");
  await expect(refusal).toHaveCount(0);
  await second.arrived;
  await callApi(page, api.pages.trash, { workspaceId, pageId: plan }, null);
  await find(page, "Add link", "example.com/manual");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title").fill("Manual");
  second.release();
  await expect(refusal).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(linksOf(page)).toHaveText(["Budget", "Manual"]);
  await expect(refusal).toBeVisible();
});

test("a refused project of an objective says so, also when another is added meanwhile", async ({
  solo: { page, workspace },
}) => {
  const web = randomUUID();
  await addProject(page, workspace, { id: web, name: "Web" });
  await addProject(page, workspace, { name: "Apps" });
  const { id } = await addObjective(page, workspace);
  await page.goto(`${workspace}/projects/objectives/${id}`);
  const held = await holdChange(page, `**/objectives/${id}`);
  await add(page, "Add project", "Web");
  await held.arrived;
  await callApi(
    page,
    api.projects.trash,
    { workspaceId: workspaceIn(workspace), projectId: web },
    null,
  );
  await find(page, "Add project", "Apps");
  held.release();
  const refusal = page.getByText("This project is no longer there. Your change was not saved.");
  await expect(refusal).toBeVisible();
  await page.keyboard.press("Enter");
  const projects = page.getByRole("region", { name: "Projects", exact: true });
  await expect(projects.getByRole("link", { name: "Apps" })).toBeVisible();
  await expect(refusal).toBeVisible();
});
