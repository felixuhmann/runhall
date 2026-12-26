import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import { databaseUrl, runSql } from "../scripts/fresh-database.mjs";
import { callApi, choose, confirm, heading, pickModel, test, workspaceIn } from "./person.ts";

const link = (page: Page, name: string) =>
  page.getByRole("main").getByRole("link", { name, exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const textOf = (page: Page) => page.getByRole("textbox", { name: "Text", exact: true });

const note = (page: Page) => page.getByLabel("Note", { exact: true });

/** The window looks for what changed, as when someone comes back to it. */
const comeBack = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));

/** Two people with an agent of Mira that everyone uses. */
async function withDesk(mira: Page, workspace: string) {
  await pickModel(mira, workspace, "works");
  const workspaceId = workspaceIn(workspace);
  const target = { workspaceId, agentId: randomUUID() };
  const { default: model } = await callApi(mira, endpoints.modelChoices, { workspaceId }, null);
  await callApi(mira, endpoints.createAgent, target, {
    name: "Finance desk",
    face: "🧮",
    instructions: "Write reports.",
    model,
    access: { kind: "public", reads: [], edits: [] },
  });
  return target;
}

/** Changes the note as another window or a thread does. */
async function changeNote(
  page: Page,
  target: { workspaceId: string; agentId: string },
  text: string,
) {
  const { revision } = await callApi(page, endpoints.note, target, null);
  await callApi(page, endpoints.saveNote, target, { text, baseRevision: revision });
}

/**
 * Saves a version of a page as an agent will. No tool of an agent writes pages yet, so this puts
 * the version there, with the run it comes from.
 */
async function saveAsAgent(pageId: string, agentId: string, conversationId: string, body: string) {
  await runSql(
    databaseUrl("runhall_test_e2e"),
    `WITH saved AS (
      INSERT INTO "page_revision" ("workspace_id", "page_id", "number", "title", "body", "author_id", "run_id")
      SELECT p."workspace_id", p."id", p."revision" + 1, 'Report', '${body}', '${agentId}', r."id"
      FROM "page" p JOIN "run" r ON r."workspace_id" = p."workspace_id"
      WHERE p."id" = '${pageId}' AND r."conversation_id" = '${conversationId}'
      RETURNING "page_id", "number"
    )
    UPDATE "page" SET "revision" = saved."number" FROM saved WHERE "id" = saved."page_id"`,
  );
}

test("a page of an agent leads to its thread, and an earlier version comes back", async ({
  team: { mira, ana, workspace },
}) => {
  const { workspaceId, agentId } = await withDesk(mira, workspace);
  const { id: pageId } = await callApi(
    mira,
    endpoints.createPage,
    { workspaceId },
    { title: "Report", body: "Costs fell.", parentId: null, access: { kind: "everyone" } },
  );
  const thread = { workspaceId, conversationId: randomUUID() };
  await callApi(mira, endpoints.ask, thread, {
    agentId,
    shared: false,
    question: "Write the report",
  });
  const address = `${workspace}/brain/${pageId}`;
  await ana.goto(address);
  await expect(textOf(ana)).toHaveText("Costs fell.");
  await saveAsAgent(pageId, agentId, thread.conversationId, "Costs rose.");

  // Her open editor takes the change of an agent like that of a teammate.
  await comeBack(ana);
  await expect(textOf(ana)).toHaveText("Costs rose.");
  await expect(ana.getByText(/Edited by 🧮 Finance desk/u)).toBeVisible();
  await expect(link(ana, "Open thread")).toHaveCount(0);
  await choose(ana, "More actions", "History");
  await expect(ana.getByRole("row", { name: /^Version 2/u })).toContainText("Finance desk");
  await expect(link(ana, "Open thread")).toHaveCount(0);

  await mira.goto(address);
  await expect(mira.getByText(/Edited by 🧮 Finance desk/u)).toBeVisible();
  await choose(mira, "More actions", "History");
  await link(mira, "Open thread").click();
  await expect(heading(mira, "Finance desk")).toBeVisible();
  await expect(mira.getByRole("main").getByText("Write the report")).toBeVisible();

  await link(ana, "Version 1").click();
  await expect(ana.getByText(/^This is version 1, not the current one\./u)).toBeVisible();
  await button(ana, "Restore").click();
  await expect(ana.getByText("Version 1 is back as version 3.")).toBeVisible();
  await expect(textOf(ana)).toHaveText("Costs fell.");
  await choose(ana, "More actions", "History");
  await expect(ana.getByRole("row", { name: /^Version \d/u })).toHaveCount(3);
});

test("a person reads, changes and clears what an agent knows about them", async ({
  team: { mira, ana, workspace },
}) => {
  const target = await withDesk(mira, workspace);
  const title = "What Finance desk knows about you";
  await mira.goto(`${workspace}/agents/${target.agentId}`);
  await link(mira, "What it knows about you").click();
  await expect(heading(mira, title)).toBeVisible();
  await expect(mira.getByText("It knows nothing about you yet.")).toBeVisible();
  await note(mira).fill("x".repeat(2001));
  await button(mira, "Save").click();
  await expect(mira.getByText("Use 2,000 characters or fewer.")).toBeVisible();
  await note(mira).fill("I like short answers.");
  await button(mira, "Save").click();
  await expect(mira.getByText("Note saved.")).toBeVisible();
  await expect(mira.getByText(/Last changed by Mira Klein/u)).toBeVisible();

  // Another change arrives while she writes. Neither text gets lost.
  await note(mira).fill("I like tables.");
  await changeNote(mira, target, "Works in Finance.");
  await button(mira, "Save").click();
  const alert = mira.getByRole("alert");
  await expect(alert).toContainText("Works in Finance.");
  await expect(note(mira)).toHaveValue("I like tables.");
  await mira.getByRole("link", { name: "Agents", exact: true }).first().click();
  await expect(mira.getByRole("alertdialog")).toContainText("Leave without saving?");
  await button(mira, "Keep editing").click();
  await alert.getByRole("button", { name: "Save over it" }).click();
  await expect(alert).toHaveCount(0);
  await mira.reload();
  await expect(note(mira)).toHaveValue("I like tables.");

  // Ana uses the same agent and finds nothing of it.
  await ana.goto(`${workspace}/agents/${target.agentId}`);
  await choose(ana, "Actions for Finance desk", "What it knows about you");
  await expect(heading(ana, title)).toBeVisible();
  await expect(note(ana)).toHaveValue("");

  await button(mira, "Clear").click();
  await confirm(mira, "Clear note");
  await expect(mira.getByText("Note cleared.")).toBeVisible();
  await expect(note(mira)).toHaveValue("");
  await expect(mira.getByText("It knows nothing about you yet.")).toBeVisible();
});

test("clearing a note is about the text on screen, also when someone saves nothing but spaces", async ({
  solo: { page, workspace },
}) => {
  const target = await withDesk(page, workspace);
  await changeNote(page, target, "Likes tables.");
  await page.goto(`${workspace}/agents/${target.agentId}/note`);
  await expect(note(page)).toHaveValue("Likes tables.");
  const question = page.getByRole("alertdialog");
  const saved = async () => (await callApi(page, endpoints.note, target, null)).text;

  // The window learns of the newer note while the question is open.
  await button(page, "Clear").click();
  await expect(question).toBeVisible();
  await changeNote(page, target, "Works in Finance.");
  await comeBack(page);
  await expect(page.getByRole("alert")).toContainText("nothing was cleared");
  await expect(question).toHaveCount(0);
  await expect(note(page)).toHaveValue("Works in Finance.");

  // It learns of it only from the answer.
  await button(page, "Clear").click();
  await changeNote(page, target, "Works in Sales.");
  await confirm(page, "Clear note");
  await expect(page.getByRole("alert")).toContainText("nothing was cleared");
  await expect(question).toHaveCount(0);
  await expect(note(page)).toHaveValue("Works in Sales.");
  expect(await saved()).toBe("Works in Sales.");

  await note(page).fill("   ");
  await button(page, "Save").click();
  await expect(question).toContainText("Clear this note?");
  await expect(question.getByRole("alert")).toHaveCount(0);
  await button(page, "Cancel").click();
  expect(await saved()).toBe("Works in Sales.");
  await changeNote(page, target, "Works in Legal.");
  await button(page, "Save").click();
  await confirm(page, "Clear note");
  await expect(page.getByRole("alert")).toContainText("Works in Legal.");
  await button(page, "Save over it").click();
  await expect(question).toContainText("Clear this note?");
  expect(await saved()).toBe("Works in Legal.");
  await confirm(page, "Clear note");
  await expect(page.getByText("Note cleared.")).toBeVisible();
  expect(await saved()).toBe("");
});

test("text about an agent that is no longer shared stays on screen to copy", async ({
  team: { mira, ana, workspace },
}) => {
  const target = { workspaceId: workspaceIn(workspace), agentId: randomUUID() };
  await callApi(mira, endpoints.createAgent, target, {
    name: "Assistant",
    face: "🦊",
    instructions: "Help.",
    model: null,
    access: { kind: "private" },
  });
  const userId = await callApi(ana, endpoints.me, {}, null).then(({ user }) => user?.id ?? "");
  await callApi(mira, endpoints.shareAgent, target, { userIds: [userId] });
  await ana.goto(`${workspace}/agents/${target.agentId}/note`);
  await note(ana).fill("An unfinished draft");
  await callApi(mira, endpoints.stopSharingAgent, { ...target, userId }, null);
  await button(ana, "Save").click();
  await expect(ana.getByRole("alert")).toContainText("You can no longer use this agent");
  await expect(note(ana)).toHaveValue("An unfinished draft");
  await expect(note(ana)).not.toBeEditable();
  await expect(button(ana, "Save")).toHaveCount(0);
  await ana.getByRole("link", { name: "Inbox" }).click();
  await expect(ana.getByRole("alertdialog")).toContainText("Leave without saving?");
  await button(ana, "Leave without saving").click();
  await expect(heading(ana, "Inbox")).toBeVisible();
});

test("restoring a version asks again when someone saved a newer one meanwhile", async ({
  team: { mira, ana, workspace },
}) => {
  const workspaceId = workspaceIn(workspace);
  const { id: pageId } = await callApi(
    mira,
    endpoints.createPage,
    { workspaceId },
    { title: "Plan", body: "First", parentId: null, access: { kind: "everyone" } },
  );
  const target = { workspaceId, pageId };
  const save = (body: string, baseRevision: number) =>
    callApi(mira, endpoints.savePage, target, { title: "Plan", body, baseRevision });
  await save("Second", 1);
  await ana.goto(`${workspace}/brain/${pageId}/history/1`);
  await expect(button(ana, "Restore")).toBeVisible();
  await save("Third", 2);
  await comeBack(ana);
  await expect(ana.getByRole("alert")).toContainText("Mira Klein saved version 3");
  await expect(button(ana, "Restore")).toHaveCount(0);

  // One more comes while she looks at that one.
  await save("Fourth", 3);
  await button(ana, "Restore over version 3").click();
  await expect(ana.getByRole("alert")).toContainText("Mira Klein saved version 4");
  expect((await callApi(ana, endpoints.page, target, null)).body).toBe("Fourth");
  await button(ana, "Restore over version 4").click();
  await expect(ana.getByText("Version 1 is back as version 5.")).toBeVisible();
  await expect(textOf(ana)).toHaveText("First");
});
