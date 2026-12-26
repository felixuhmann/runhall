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
  await ana.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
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
  await callApi(mira, endpoints.saveNote, target, {
    text: "Works in Finance.",
    baseRevision: 1,
  });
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
