import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page, Route } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import {
  addIssue,
  callApi,
  choose,
  confirm,
  heading,
  pickModel,
  test,
  workspaceIn,
} from "./person.ts";

const link = (page: Page, name: string) =>
  page.getByRole("main").getByRole("link", { name, exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const textOf = (page: Page) => page.getByRole("textbox", { name: "Text", exact: true });

const note = (page: Page) => page.getByLabel("Note", { exact: true });

/** The window looks for what changed, as when someone comes back to it. */
const comeBack = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));

/** Two people with an agent of Mira that everyone uses. */
async function withDesk(mira: Page, workspace: string, name = "works") {
  await pickModel(mira, workspace, name);
  const workspaceId = workspaceIn(workspace);
  const target = { workspaceId, agentId: randomUUID() };
  const { default: model } = await callApi(mira, api.models.listChoices, { workspaceId }, null);
  await callApi(mira, api.agents.create, target, {
    skillIds: [],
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
  const { revision } = await callApi(page, api.agents.readNote, target, null);
  await callApi(page, api.agents.saveNote, target, { text, baseRevision: revision });
}

const threads = (page: Page) => page.getByRole("navigation", { name: "Threads" });
const steps = (page: Page) => page.getByRole("list", { name: "Steps" });
const answer = (page: Page) => page.getByRole("region", { name: "Answer" }).last();

async function say(page: Page, message: string) {
  await page.getByLabel("Message").fill(message);
  await button(page, "Send").click();
}

test("an agent writes and changes a page, which leads to its thread, and an earlier version comes back", async ({
  team: { mira, ana, workspace },
}) => {
  const { agentId } = await withDesk(mira, workspace, "scribe");
  await mira.goto(`${workspace}/agents/${agentId}`);
  await button(mira, "Who sees this thread: Shared").click();
  await mira.getByRole("menuitemradio", { name: /^Only me/u }).click();
  await say(mira, "Write the report");
  await expect(answer(mira)).toContainText("Created the page Report.");
  await button(mira, "Wrote 1 page").click();
  await mira.getByRole("button", { name: /^Wrote Report · Everyone at /u }).click();
  await link(mira, "Open Report").click();
  await expect(textOf(mira)).toHaveText("Costs fell.");
  await expect(mira.getByText(/Edited by 🧮 Finance desk/u)).toBeVisible();
  await ana.goto(mira.url());
  await expect(textOf(ana)).toHaveText("Costs fell.");

  await mira.goBack();
  await say(mira, "Change it, the costs rose");
  await expect(answer(mira)).toContainText("Saved the page Report.");

  // Her open editor takes the change of an agent like that of a teammate.
  await comeBack(ana);
  await expect(textOf(ana)).toHaveText("Costs rose.");
  await expect(ana.getByText(/Edited by 🧮 Finance desk/u)).toBeVisible();
  await expect(link(ana, "Open thread")).toHaveCount(0);
  await choose(ana, "More actions", "History");
  await expect(ana.getByRole("row", { name: /^Version 2/u })).toContainText("Finance desk");
  await expect(link(ana, "Open thread")).toHaveCount(0);

  await link(mira, "Report").last().click();
  await choose(mira, "More actions", "History");
  await link(mira, "Open thread").first().click();
  await expect(heading(mira, "Finance desk")).toBeVisible();
  await expect(mira.getByRole("main").getByText("Write the report").last()).toBeVisible();

  await link(ana, "Version 1").click();
  await expect(ana.getByText(/^This is version 1, not the current one\./u)).toBeVisible();
  await button(ana, "Restore").click();
  await expect(ana.getByText("Version 1 is back as version 3.")).toBeVisible();
  await expect(textOf(ana)).toHaveText("Costs fell.");
  await choose(ana, "More actions", "History");
  await expect(ana.getByRole("row", { name: /^Version \d/u })).toHaveCount(3);
});

test("what an agent remembers is on the screen of its person, and others see only that it did", async ({
  team: { mira, ana, workspace },
}) => {
  const { agentId } = await withDesk(mira, workspace, "scribe");
  await mira.goto(`${workspace}/agents/${agentId}`);
  await say(mira, "Remember that Mira likes tables");
  await expect(answer(mira)).toContainText("Saved.");

  await ana.goto(`${workspace}/agents/${agentId}`);
  await threads(ana)
    .getByRole("link", { name: /Remember/u })
    .click();
  await button(ana, "Updated a note").click();
  await expect(steps(ana)).toContainText("Updated its note about Mira Klein");
  await expect(steps(ana).getByRole("button")).toHaveCount(0);
  await expect(link(ana, "Open the note")).toHaveCount(0);

  await button(mira, "Updated a note").click();
  await expect(steps(mira)).toContainText("Updated its note about you");
  await expect(steps(mira).getByRole("button")).toHaveCount(0);
  await link(mira, "Open the note").click();
  await expect(note(mira)).toHaveValue("Mira likes tables");
  await expect(mira.getByText(/Last changed by 🧮 Finance desk/u)).toBeVisible();
  await button(mira, "Clear").click();
  await confirm(mira, "Clear note");
  await expect(mira.getByText("Note cleared.")).toBeVisible();
});

test("a page of an agent says whom it was shared with", async ({ solo: { page, workspace } }) => {
  const { workspaceId } = await withDesk(page, workspace, "follows");
  const { default: model } = await callApi(page, api.models.listChoices, { workspaceId }, null);
  const { user } = await callApi(page, api.accounts.me, {}, null);
  const finance = { workspaceId, roleId: randomUUID() };
  await callApi(page, api.people.saveReadRole, finance, {
    name: "Finance",
    unrestricted: false,
    memberIds: [],
  });
  const agentId = randomUUID();
  await callApi(
    page,
    api.agents.create,
    { workspaceId, agentId },
    {
      skillIds: [],
      name: "Assistant",
      face: "🦊",
      instructions: "Help.",
      model,
      access: { kind: "private" },
    },
  );
  await page.goto(`${workspace}/agents/${agentId}`);
  const input = { title: "Wages", body: "Secret", readers: { roles: ["Finance"] } };
  await say(page, `Write it. Calls: ${JSON.stringify([[{ name: "write_page", input }]])}`);
  await expect(answer(page)).toContainText("Done.");
  await button(page, "Wrote 1 page").click();
  await expect(steps(page)).toContainText(`Wrote Wages · Shared with Finance and ${user?.name}`);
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

test("a double click on Save sends a note once", async ({ solo: { page, workspace } }) => {
  const target = await withDesk(page, workspace);
  await page.goto(`${workspace}/agents/${target.agentId}/note`);
  let sent = 0;
  page.on("request", (request) => {
    sent += request.method() !== "GET" && request.url().endsWith("/note") ? 1 : 0;
  });
  await note(page).fill("I like short answers.");
  await button(page, "Save").dblclick();
  await expect(page.getByText("Note saved.")).toBeVisible();
  await expect(page.getByText(/Last changed by Mira Klein/u)).toBeVisible();
  expect(sent).toBe(1);
});

/** Presses Enter twice while the window is so busy that both arrive before it can answer the first. */
async function pressTwice(page: Page, keys: string) {
  await page.evaluate(() => {
    window.addEventListener(
      "keydown",
      () => {
        const until = performance.now() + 300;
        while (performance.now() < until) {
          // Nothing else runs meanwhile.
        }
      },
      { capture: true, once: true },
    );
  });
  await Promise.all([page.keyboard.press(keys), page.keyboard.press(keys)]);
}

test("Enter twice sends a form once, and so does its shortcut", async ({
  solo: { page, workspace },
}) => {
  const issue = await addIssue(page, workspace, { title: "Fix the invoice" });
  const sent: Array<string> = [];
  page.on("request", (request) => {
    if (request.method() === "POST") {
      sent.push(new URL(request.url()).pathname.split("/").at(-1) ?? "");
    }
  });
  await page.goto(workspace + "/sales/companies");
  await button(page, "New company").first().click();
  const dialog = page.getByRole("dialog", { name: "New company" });
  await dialog.getByLabel("Name").fill("Northstar");
  await pressTwice(page, "Enter");
  await expect(page.getByRole("heading", { name: "Northstar" }).first()).toBeVisible();
  expect(sent.filter((what) => what === "companies")).toHaveLength(1);

  await page.goto(issue);
  await page.getByRole("textbox", { name: "Comment", exact: true }).fill("Looks good.");
  await pressTwice(page, "ControlOrMeta+Enter");
  await expect(page.getByRole("main").getByText("Looks good.").first()).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Comment", exact: true })).toHaveValue("");
  expect(sent.filter((what) => what === "comments")).toHaveLength(1);
});

test("clearing a note is about the text on screen, also when someone saves nothing but spaces", async ({
  solo: { page, workspace },
}) => {
  const target = await withDesk(page, workspace);
  await changeNote(page, target, "Likes tables.");
  await page.goto(`${workspace}/agents/${target.agentId}/note`);
  await expect(note(page)).toHaveValue("Likes tables.");
  const question = page.getByRole("alertdialog");
  const saved = async () => (await callApi(page, api.agents.readNote, target, null)).text;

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
  await callApi(mira, api.agents.create, target, {
    skillIds: [],
    name: "Assistant",
    face: "🦊",
    instructions: "Help.",
    model: null,
    access: { kind: "private" },
  });
  const userId = await callApi(ana, api.accounts.me, {}, null).then(({ user }) => user?.id ?? "");
  await callApi(mira, api.agents.share, target, { userIds: [userId] });
  await ana.goto(`${workspace}/agents/${target.agentId}/note`);
  await note(ana).fill("An unfinished draft");
  await callApi(mira, api.agents.stopSharing, { ...target, userId }, null);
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

for (const [form, open] of [
  [
    "a note",
    async (page: Page, workspace: string, agentId: string) => {
      await page.goto(`${workspace}/agents/${agentId}/note`);
      await note(page).fill("An unfinished draft");
      return () => button(page, "Save").click();
    },
  ],
  [
    "a page",
    async (page: Page, workspace: string) => {
      await page.goto(`${workspace}/brain/${workspaceIn(workspace)}`);
      await textOf(page).fill("An unfinished draft");
      return () => comeBack(page);
    },
  ],
  [
    "a new agent",
    async (page: Page, workspace: string) => {
      await page.goto(`${workspace}/agents`);
      await button(page, "New agent").click();
      await page.getByLabel("Name", { exact: true }).fill("Helper");
      await page.getByLabel("Instructions").fill("An unfinished draft");
      return () => button(page, "Create agent").click();
    },
  ],
] as const) {
  test(`what someone writes in ${form} stays to copy when they lose the workspace`, async ({
    team: { mira, ana, workspace },
  }) => {
    const { workspaceId, agentId } = await withDesk(mira, workspace);
    const save = await open(ana, workspace, agentId);
    const userId = await callApi(ana, api.accounts.me, {}, null).then(({ user }) => user?.id ?? "");
    await callApi(mira, api.people.remove, { workspaceId, userId }, null);
    await save();
    await expect(ana.getByText("This item is unavailable")).toBeVisible();
    const kept = ana.getByLabel("Your text");
    await expect(kept).toHaveValue(/An unfinished draft$/u);
    await expect(kept).not.toBeEditable();
    // Nothing else of the workspace is left.
    await expect(ana.getByText("Finance desk")).toHaveCount(0);
    await ana.getByRole("link", { name: "Your workspaces" }).click();
    await expect(ana.getByRole("alertdialog")).toContainText("Leave without saving?");
    await button(ana, "Leave without saving").click();
    await expect(kept).toHaveCount(0);
  });
}

test("what someone writes in settings stays to copy after a dialog above them closed", async ({
  team: { mira, ana, workspace },
}) => {
  const target = { workspaceId: workspaceIn(workspace), agentId: randomUUID() };
  await callApi(ana, api.agents.create, target, {
    name: "Assistant",
    face: "🦊",
    instructions: "Help.",
    model: null,
    skillIds: [],
    access: { kind: "private" },
  });
  await ana.goto(`${workspace}/agents/${target.agentId}/settings`);
  await ana.getByLabel("Instructions").fill("An unfinished draft");
  await button(ana, "Copy as public agent").click();
  await ana.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(ana.getByRole("dialog")).toHaveCount(0);
  const userId = await callApi(ana, api.accounts.me, {}, null).then(({ user }) => user?.id ?? "");
  const { workspaceId } = target;
  await callApi(mira, api.people.remove, { workspaceId, userId }, null);
  await button(ana, "Save changes").click();
  await expect(ana.getByLabel("Your text")).toHaveValue(/An unfinished draft$/u);
});

test("a note that was cleared elsewhere is not shown again while it loads", async ({
  solo: { page, workspace },
}) => {
  const target = await withDesk(page, workspace);
  await changeNote(page, target, "Quokka");
  await page.goto(`${workspace}/agents/${target.agentId}/note`);
  await expect(note(page)).toHaveValue("Quokka");
  await link(page, "Finance desk").click();
  await expect(page.getByLabel("Message")).toBeVisible();
  await changeNote(page, target, "");
  const held = new Promise<Route>((resolve) => {
    void page.route("**/agents/*/note", resolve, { times: 1 });
  });
  await page.goBack();
  const route = await held;
  await expect(heading(page, "What Finance desk knows about you")).toBeVisible();
  await expect(note(page)).toHaveCount(0);
  await route.continue();
  await expect(note(page)).toHaveValue("");
});

test("restoring a version asks again when someone saved a newer one meanwhile", async ({
  team: { mira, ana, workspace },
}) => {
  const workspaceId = workspaceIn(workspace);
  const { id: pageId } = await callApi(
    mira,
    api.pages.create,
    { workspaceId },
    { title: "Plan", body: "First", parentId: null, access: { kind: "everyone" } },
  );
  const target = { workspaceId, pageId };
  const save = (body: string, baseRevision: number) =>
    callApi(mira, api.pages.save, target, { title: "Plan", body, baseRevision });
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
  expect((await callApi(ana, api.pages.read, target, null)).body).toBe("Fourth");
  await button(ana, "Restore over version 4").click();
  await expect(ana.getByText("Version 1 is back as version 5.")).toBeVisible();
  await expect(textOf(ana)).toHaveText("First");
});
