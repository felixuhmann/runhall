import { expect } from "@playwright/test";
import type { Page, Route } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import {
  allowError,
  actOn,
  addAgent,
  callApi,
  confirm,
  delayAnswer,
  heading,
  loseReloads,
  messageBox,
  pickModel,
  test,
  workspaceIn,
} from "./person.ts";

async function say(page: Page, message: string) {
  await messageBox(page).fill(message);
  await page.getByRole("button", { name: "Send" }).click();
  await page.waitForURL(/\/threads\/[^/]+$/u);
}

/** Chooses a teammate from the list that typing @ opens, and writes to them. */
async function writeTo(page: Page, name: string, words: string) {
  const box = messageBox(page);
  await box.fill("@" + name.slice(0, 3));
  await page.getByRole("option", { name: new RegExp(name, "u") }).click();
  await expect(box).toHaveValue(`@${name} `);
  await page.keyboard.insertText(words);
}

const answer = (page: Page) => page.getByRole("region", { name: "Answer" }).last();

const openTab = async (page: Page, name: string) => {
  await page.getByRole("tab", { name, exact: true }).click();
  await expect(page.getByRole("tab", { name, exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
};

test("an agent is made, shared, changed, updated, restored, no longer shared and deleted", async ({
  team: { mira, ana, workspace },
}) => {
  await pickModel(mira, workspace, "obeys");

  await mira.goto(workspace + "/inbox");
  await mira.getByRole("link", { name: "Agents", exact: true }).click();
  await expect(mira.getByRole("main").getByText("No agents yet")).toBeVisible();
  await mira.getByRole("button", { name: "New agent" }).click();
  await mira.getByRole("radio", { name: /^Private/u }).click();
  await mira.getByLabel("Name", { exact: true }).fill("Finance");
  await mira.getByRole("combobox", { name: /^Face:/u }).click();
  await mira.getByLabel("Search faces").fill("payroll");
  await mira.getByLabel("Search faces").press("Enter");
  await expect(mira.getByRole("combobox", { name: "Face: abacus" })).toBeVisible();
  await mira.getByLabel("Instructions").fill("Prepare payroll.\nSay “Version one.”");
  await mira.getByRole("button", { name: "Create agent" }).click();

  await expect(heading(mira, "Finance")).toBeVisible();
  await say(mira, "Hello from Mira");
  await expect(answer(mira)).toHaveText("Version one.");

  await mira.getByRole("main").getByRole("link", { name: "Settings" }).click();
  await openTab(mira, "Sharing");
  await mira.getByRole("button", { name: "Share", exact: true }).click();
  await mira.getByRole("option", { name: /Ana Rivera/u }).click();
  await mira.getByRole("dialog").getByRole("button", { name: "Share", exact: true }).click();
  await expect(mira.getByText("Finance is shared with Ana Rivera.")).toBeVisible();

  await ana.goto(workspace + "/agents");
  await ana.getByRole("link", { name: "Finance" }).click();
  await expect(ana.getByRole("main")).toContainText("Prepare payroll.");
  const threads = ana.getByRole("navigation", { name: "Threads" });
  await expect(threads).toContainText("No threads yet");
  await expect(ana.getByRole("main").getByRole("link", { name: "Settings" })).toHaveCount(0);
  await say(ana, "Hello from Ana");
  await expect(answer(ana)).toHaveText("Version one.");

  await openTab(mira, "General");
  await mira.getByLabel("Instructions").fill("Prepare payroll.\nSay “Version two.”");
  await mira.getByRole("button", { name: "Save changes" }).click();
  await expect(mira.getByText("Teammates get them when they choose Update.")).toBeVisible();

  await ana.reload();
  await expect(ana.getByText("Mira Klein changed this agent.")).toBeVisible();
  await say(ana, "Still the same?");
  await expect(ana.getByRole("region", { name: "Answer" })).toHaveText([
    "Version one.",
    "Version one.",
  ]);
  // A message sent while a run goes on joins it, and it keeps its version.
  await expect(ana.getByRole("button", { name: "Stop" })).toHaveCount(0);
  await ana.getByRole("button", { name: "What changed" }).click();
  const changes = ana.getByRole("dialog").getByRole("region", { name: "Instructions" });
  await expect(changes).toContainText("Say “Version one.”");
  await expect(changes).toContainText("Say “Version two.”");
  await ana.getByRole("dialog").getByRole("button", { name: "Update" }).click();
  await expect(ana.getByText("New messages use version 2.")).toBeVisible();
  await expect(ana.getByText("Mira Klein changed this agent.")).toHaveCount(0);
  await say(ana, "And now?");
  await expect(answer(ana)).toHaveText("Version two.");

  await openTab(mira, "Versions");
  await mira.getByRole("button", { name: "Instructions of version 1" }).click();
  await expect(mira.getByText("Say “Version one.”")).toBeVisible();
  await mira.getByRole("button", { name: "Restore version 1" }).click();
  await expect(mira.getByText("Version 1 is back as version 3.")).toBeVisible();
  await expect(mira.getByText("Same as version 1")).toBeVisible();
  await openTab(mira, "Sharing");
  await expect(mira.getByText("Uses version 2. The newest is 3.")).toBeVisible();

  await mira.getByRole("button", { name: "Stop sharing with Ana Rivera" }).click();
  await confirm(mira, "Stop sharing");
  await expect(mira.getByText("Ana Rivera can no longer use Finance.")).toBeVisible();
  await ana.reload();
  await expect(heading(ana, "This item is unavailable")).toBeVisible();
  await ana.goto(workspace + "/agents");
  await expect(ana.getByRole("main").getByText("No agents yet")).toBeVisible();

  await openTab(mira, "General");
  await mira.getByRole("button", { name: "Delete agent" }).click();
  await confirm(mira, "Delete agent");
  await expect(mira.getByText("Finance was deleted.")).toBeVisible();
  await expect(mira.getByRole("main").getByText("No agents yet")).toBeVisible();
});

test("what someone wrote about an agent never gets lost without a question", async ({
  team: { mira, ana, workspace },
}) => {
  const model = null;
  const target = { workspaceId: workspaceIn(workspace), agentId: crypto.randomUUID() };
  const finance = {
    name: "Finance",
    face: "🧮",
    instructions: "Prepare payroll.",
    model,
    skillIds: [],
    access: { kind: "private" as const },
  };
  await callApi(mira, api.agents.create, target, finance);
  const settings = `${workspace}/agents/${target.agentId}/settings`;

  await mira.goto(workspace + "/agents");
  await mira.getByRole("button", { name: "New agent" }).click();
  await mira.getByLabel("Instructions").fill("Half a thought");
  await mira.keyboard.press("Escape");
  await mira.getByRole("button", { name: "Keep editing" }).click();
  await expect(mira.getByLabel("Instructions")).toHaveValue("Half a thought");
  await mira.getByRole("button", { name: "Create agent" }).click();
  await expect(mira.getByLabel("Name", { exact: true })).toBeFocused();
  await expect(mira.getByText("Enter a name.")).toBeVisible();
  await mira.getByRole("button", { name: "Cancel" }).click();
  await confirm(mira, "Leave without saving");
  await expect(mira.getByRole("dialog")).toHaveCount(0);

  await mira.getByRole("button", { name: "New agent" }).click();
  await mira.getByLabel("Name", { exact: true }).fill("a");
  await mira.getByLabel("Name", { exact: true }).fill("");
  await mira.keyboard.press("Escape");
  await expect(mira.getByRole("dialog")).toHaveCount(0);
  await expect(mira.getByRole("alertdialog")).toHaveCount(0);

  await actOn(mira, workspace, "Ana Rivera", "Make admin");
  await expect(mira.getByText("Ana Rivera is now an admin.")).toBeVisible();
  await ana.goto(workspace + "/agents");
  await expect(heading(ana, "All agents")).toBeVisible();
  await expect(ana.getByText("Agents you can only change")).toBeVisible();
  await expect(ana.getByRole("main")).toContainText("No agents you can chat with yet");
  await ana.getByRole("link", { name: "Finance" }).click();
  await ana.getByLabel("Instructions").fill("Written by Ana.");
  await ana.getByRole("tab", { name: "Versions" }).click();
  await ana.getByRole("button", { name: "Keep editing" }).click();

  await mira.goto(settings);
  await mira.getByLabel("Name", { exact: true }).fill("Payroll");
  await mira.getByRole("button", { name: "Save changes" }).click();
  await expect(mira.getByText("Changes saved.")).toBeVisible();

  await ana.getByRole("button", { name: "Save changes" }).click();
  await expect(ana.getByText("Someone else changed this agent")).toBeInViewport();
  await expect(ana.getByLabel("Instructions")).toHaveValue("Written by Ana.");
  await ana.getByRole("button", { name: "Save over it" }).click();
  await expect(ana.getByText("Changes saved.")).toBeVisible();
  await mira.reload();
  await expect(mira.getByLabel("Instructions")).toHaveValue("Written by Ana.");
  await expect(mira.getByLabel("Name", { exact: true })).toHaveValue("Finance");

  await mira.getByLabel("Name", { exact: true }).fill("Payroll");
  await mira.getByRole("button", { name: "Save changes" }).click();
  await expect(mira.getByText("Changes saved.")).toBeVisible();
  await ana.getByLabel("Instructions").fill("Written by Ana again.");
  await ana.getByRole("button", { name: "Save changes" }).click();
  await ana.getByRole("button", { name: "Discard my changes" }).click();
  await expect(ana.getByLabel("Name", { exact: true })).toHaveValue("Payroll");
  await expect(ana.getByLabel("Instructions")).toHaveValue("Written by Ana.");
});

test("text for an agent stays on screen to copy when someone can no longer change it", async ({
  team: { mira, ana, workspace },
}) => {
  const workspaceId = workspaceIn(workspace);
  const target = { workspaceId, agentId: crypto.randomUUID() };
  const roleId = crypto.randomUUID();
  const userId = await callApi(ana, api.accounts.me, {}, null).then(({ user }) => user.id);
  const inFinance = (memberIds: Array<string>) =>
    callApi(
      mira,
      api.people.saveReadRole,
      { workspaceId, roleId },
      { name: "Finance", unrestricted: false, memberIds },
    );
  await inFinance([userId]);
  await callApi(mira, api.agents.create, target, {
    skillIds: [],
    name: "Desk",
    face: "🧮",
    instructions: "Help.",
    model: null,
    access: { kind: "public", reads: [], edits: [roleId] },
  });
  const instructions = ana.getByLabel("Instructions");
  const settings = `${workspace}/agents/${target.agentId}/settings`;
  const draft = "Help with the long text that Ana wrote";
  const leave = async () => {
    await ana.getByRole("link", { name: "Inbox" }).click();
    await expect(ana.getByRole("alertdialog")).toContainText("Leave without saving?");
    await ana.getByRole("button", { name: "Leave without saving" }).click();
    await expect(heading(ana, "Inbox")).toBeVisible();
  };
  const isKept = async () => {
    await expect(ana.getByRole("alert")).toContainText("You can no longer change this agent");
    await expect(instructions).toHaveValue(draft);
    await expect(instructions).not.toBeEditable();
    await expect(ana.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await expect(ana.getByRole("button", { name: "Delete agent" })).toHaveCount(0);
  };

  // She can still use it, and only lost the role to change it.
  await ana.goto(settings);
  await instructions.fill(draft);
  await inFinance([]);
  await ana.getByRole("button", { name: "Save changes" }).click();
  await isKept();
  await leave();

  // Nobody can open it anymore.
  await inFinance([userId]);
  await ana.goto(settings);
  await instructions.fill(draft);
  await callApi(mira, api.agents.delete, target, null);
  await ana.getByRole("button", { name: "Save changes" }).click();
  await isKept();
  await leave();
});

test("nothing can be written while an agent is created", async ({ team: { mira, workspace } }) => {
  await mira.goto(workspace + "/agents");
  await mira.getByRole("button", { name: "New agent" }).click();
  await mira.getByLabel("Name", { exact: true }).fill("Finance");
  await mira.getByLabel("Instructions").fill("First draft");
  const creating = new Promise<Route>((resolve) => {
    void mira.route("**/api/workspaces/*/agents/*", resolve, { times: 1 });
  });
  await mira.getByRole("button", { name: "Create agent" }).click();
  await expect(mira.getByLabel("Instructions")).toBeDisabled();
  await expect(mira.getByLabel("Name", { exact: true })).toBeDisabled();
  await expect(mira.getByRole("combobox", { name: /^Face:/u })).toBeDisabled();
  await (await creating).continue();
  await expect(heading(mira, "Finance")).toBeVisible();
});

test("an agent is created once its default model is known", async ({
  team: { mira, workspace },
}) => {
  await pickModel(mira, workspace, "obeys");
  await mira.goto(workspace + "/inbox");
  await mira.getByRole("link", { name: "Agents", exact: true }).click();
  const loading = new Promise<Route>((resolve) => {
    void mira.route("**/api/workspaces/*/model-choices", resolve, { times: 1 });
  });
  await mira.getByRole("button", { name: "New agent" }).click();
  await mira.getByLabel("Name", { exact: true }).fill("Finance");
  await mira.getByLabel("Instructions").fill("Say “Hello.”");
  const create = mira.getByRole("button", { name: "Create agent" });
  const choices = await loading;
  await expect(create).toBeDisabled();
  await mira.getByLabel("Name", { exact: true }).press("Enter");
  await choices.continue();
  await create.click();
  await expect(heading(mira, "Finance")).toBeVisible();
  await say(mira, "Hello from Mira");
  await expect(answer(mira)).toHaveText("Hello.");
});

test("changes can be saved after someone else changed the agent and put it back", async ({
  team: { mira, workspace },
}) => {
  const target = { workspaceId: workspaceIn(workspace), agentId: crypto.randomUUID() };
  const finance = {
    name: "Finance",
    face: "🧮",
    instructions: "Prepare payroll.",
    model: null,
    skillIds: [],
    access: { kind: "private" as const },
  };
  await callApi(mira, api.agents.create, target, finance);
  await mira.goto(`${workspace}/agents/${target.agentId}/settings`);
  await mira.getByLabel("Instructions").fill("Written by Mira.");

  const base = { name: "Finance", face: "🧮" };
  const other = { ...finance, instructions: "Something else.", base: { ...base, version: 1 } };
  await callApi(mira, api.agents.save, target, other);
  await callApi(mira, api.agents.restore, { ...target, number: "1" }, { base: 2 });

  await mira.getByRole("button", { name: "Save changes" }).click();
  await expect(mira.getByText("This changed in another tab or by someone else.")).toBeVisible();
  await mira.getByRole("button", { name: "Save changes" }).click();
  await expect(mira.getByText("Changes saved.")).toBeVisible();
  await mira.reload();
  await expect(mira.getByLabel("Instructions")).toHaveValue("Written by Mira.");
});

test("shows what another tab saved while the answer to an earlier save was on its way", async ({
  solo: { page: mira, workspace },
}) => {
  const target = { workspaceId: workspaceIn(workspace), agentId: crypto.randomUUID() };
  const finance = {
    name: "Finance",
    face: "🧮",
    instructions: "Prepare payroll.",
    model: null,
    skillIds: [],
    access: { kind: "public" as const, reads: [], edits: [] },
  };
  await callApi(mira, api.agents.create, target, finance);
  await mira.goto(`${workspace}/agents/${target.agentId}/settings`);
  await mira.getByLabel("Instructions").fill("Written by Mira.");
  const { arrived, release } = await delayAnswer(mira, "PATCH", "**/agents/" + target.agentId);
  await mira.getByRole("button", { name: "Save changes" }).click();
  await arrived;
  await callApi(mira, api.agents.save, target, {
    ...finance,
    instructions: "Written elsewhere.",
    base: { name: "Finance", face: "🧮", version: 2 },
  });
  release();
  await expect(mira.getByText("Changes saved.")).toBeVisible();
  await expect(mira.getByLabel("Instructions")).toHaveValue("Written elsewhere.");
});

test("shows what was saved when nothing loads after it", async ({
  solo: { page: mira, workspace },
}) => {
  const target = { workspaceId: workspaceIn(workspace), agentId: crypto.randomUUID() };
  await callApi(mira, api.agents.create, target, {
    name: "Finance",
    face: "🧮",
    instructions: "Prepare payroll.",
    model: null,
    skillIds: [],
    access: { kind: "public", reads: [], edits: [] },
  });
  await mira.goto(`${workspace}/agents/${target.agentId}/settings`);
  await mira.getByLabel("Instructions").fill("Written by Mira.");
  await loseReloads(mira, "**/agents/" + target.agentId);
  await mira.getByRole("button", { name: "Save changes" }).click();
  await expect(mira.getByText(/^Changes saved\./u)).toBeVisible();
  await expect(mira.getByLabel("Instructions")).toHaveValue("Written by Mira.");
});

test("a public agent reads with its role, for everyone in it, in shared threads and alone", async ({
  team: { mira, ana, workspace },
}) => {
  const workspaceId = workspaceIn(workspace);
  await pickModel(mira, workspace, "researcher");
  const roleId = crypto.randomUUID();
  const { userId } = await callApi(ana, api.accounts.me, {}, null).then(({ user }) => ({
    userId: user.id,
  }));
  const inFinance = (memberIds: Array<string>) =>
    callApi(
      mira,
      api.people.saveReadRole,
      { workspaceId, roleId },
      { name: "Finance", unrestricted: false, memberIds },
    );
  await inFinance([userId]);
  await callApi(
    mira,
    api.pages.create,
    { workspaceId },
    {
      title: "Payroll",
      body: "Zebra bonuses are due in May.",
      parentId: null,
      access: { kind: "selected", readerIds: [], roleIds: [roleId] },
    },
  );

  await mira.goto(workspace + "/agents");
  await mira.getByRole("button", { name: "New agent" }).click();
  const dialog = mira.getByRole("dialog");
  await expect(dialog.getByRole("radio", { name: /^Public/u })).toBeChecked();
  await dialog.getByLabel("Name", { exact: true }).fill("Payroll desk");
  await dialog.getByLabel("Instructions").fill("Answer questions about payroll.");
  await expect(dialog).toContainText("Everyone in Forma Studio can use it");
  await dialog.getByRole("switch", { name: "Reads with Finance" }).click();
  await expect(dialog).toContainText(
    "It reads the pages that are open to everyone and those open to Finance. People in Finance can use it and read its shared threads.",
  );
  await dialog.getByRole("button", { name: "Create agent" }).click();
  await expect(heading(mira, "Payroll desk")).toBeVisible();

  await expect(mira.getByRole("button", { name: "Who sees this thread: Shared" })).toBeVisible();
  await say(mira, "Bonuses?");
  await expect(answer(mira)).toContainText("Zebra bonuses are due in May.");

  await ana.goto(workspace + "/agents");
  await ana.getByRole("link", { name: "Payroll desk", exact: true }).click();
  await ana
    .getByRole("navigation", { name: "Threads" })
    .getByRole("link", { name: /Bonuses/u })
    .click();
  await expect(ana.getByRole("main").getByText("Mira Klein", { exact: true })).toBeVisible();
  await messageBox(ana).fill("Bonuses again?");
  await ana.getByRole("button", { name: "Send" }).click();
  await expect(answer(ana)).toContainText("Zebra bonuses are due in May.");
  // Mira did not reload. Her window follows the thread.
  await expect(mira.getByRole("main").getByText("Ana Rivera", { exact: true })).toBeVisible();
  await expect(mira.getByRole("main").getByText("Bonuses again?")).toBeVisible();
  await writeTo(ana, "Mira Klein", "thank you");
  await ana.getByRole("button", { name: "Send" }).click();
  await expect(
    mira.getByRole("main").getByText("Ana Rivera to Mira Klein · starts no work"),
  ).toBeVisible();
  await expect(mira.getByRole("region", { name: "Answer" })).toHaveCount(2);

  await ana.getByRole("link", { name: "New message" }).first().click();
  await ana.getByRole("button", { name: "Who sees this thread: Shared" }).click();
  await ana.getByRole("menuitemradio", { name: /^Only me/u }).click();
  await say(ana, "Bonuses only for me?");
  await expect(answer(ana)).toContainText("Zebra bonuses are due in May.");
  await expect(ana.getByRole("navigation", { name: "Threads" })).toContainText(
    "Bonuses only for me?",
  );
  await mira.reload();
  await expect(mira.getByRole("navigation", { name: "Threads" })).toContainText("Bonuses?");
  await expect(mira.getByRole("navigation", { name: "Threads" })).not.toContainText(
    "Bonuses only for me?",
  );

  await ana
    .getByRole("navigation", { name: "Threads" })
    .getByRole("link", { name: /Bonuses\?/u })
    .click();
  await expect(ana.getByRole("main").getByText("Bonuses again?")).toBeVisible();
  await inFinance([]);
  // The stream ends at its next look, and the browser waits a moment before it asks again.
  await expect(ana.getByRole("main")).toContainText("This item is unavailable", {
    timeout: 15_000,
  });
  // Nothing asks for the thread again and again once it is gone for her, which would be every 2
  // seconds. Its row can still be on its way. When that is refused too, the open thread is asked
  // for one last time.
  const asked: Array<string> = [];
  ana.on("request", (request) => asked.push(request.url()));
  await ana.waitForTimeout(5000);
  const ofThread = asked.filter((url) => url.includes("/conversations/"));
  expect(ofThread.filter((url, index) => ofThread.indexOf(url) !== index)).toEqual([]);
  await ana.goto(workspace + "/agents");
  await expect(ana.getByRole("main").getByText("No agents yet")).toBeVisible();
});

test("a thread opens with words for a teammate, roles survive another editor, and a teammate copies an agent", async ({
  team: { mira, ana, workspace },
}) => {
  const workspaceId = workspaceIn(workspace);
  await pickModel(mira, workspace, "obeys");
  const { default: model } = await callApi(mira, api.models.listChoices, { workspaceId }, null);
  const { user } = await callApi(ana, api.accounts.me, {}, null);
  const [finance, legal] = [crypto.randomUUID(), crypto.randomUUID()];
  for (const [roleId, name, memberIds] of [
    [finance, "Finance", [user.id]],
    [legal, "Legal", []],
  ] as const) {
    await callApi(
      mira,
      api.people.saveReadRole,
      { workspaceId, roleId },
      { name, unrestricted: false, memberIds: [...memberIds] },
    );
  }
  const desk = { workspaceId, agentId: crypto.randomUUID() };
  const helper = { workspaceId, agentId: crypto.randomUUID() };
  const told = { face: "🛟", instructions: "Say “Here.”", model, skillIds: [] };
  await callApi(mira, api.agents.create, desk, {
    ...told,
    name: "Desk",
    access: { kind: "public", reads: [], edits: [finance] },
  });
  await callApi(mira, api.agents.create, helper, {
    ...told,
    name: "Helper",
    access: { kind: "private" },
  });
  await callApi(mira, api.agents.share, helper, { userIds: [user.id] });
  // Ana stays on the first version until she updates.
  await callApi(mira, api.agents.save, helper, {
    ...told,
    name: "Helper",
    instructions: "Say “Newer.”",
    base: { version: 1, name: "Helper", face: told.face },
  });

  await mira.goto(`${workspace}/agents/${desk.agentId}`);
  await writeTo(mira, "Ana Rivera", "look at this");
  await mira.getByRole("button", { name: "Send" }).click();
  await mira.waitForURL(/\/threads\/[^/]+$/u);
  await expect(
    mira.getByRole("main").getByText("Mira Klein to Ana Rivera · starts no work"),
  ).toBeVisible();
  await expect(mira.getByRole("region", { name: "Answer" })).toHaveCount(0);
  await expect(mira.getByText("The answer is ready.")).toHaveCount(0);
  await messageBox(mira).fill("And now you");
  await mira.getByRole("button", { name: "Send" }).click();
  await expect(answer(mira)).toHaveText("Here.");
  await expect(mira.getByRole("region", { name: "Answer" })).toHaveCount(1);

  await ana.goto(`${workspace}/agents/${desk.agentId}/settings/roles`);
  await ana.getByRole("switch", { name: "Reads with Finance" }).click();
  await callApi(mira, api.agents.setRoles, desk, {
    reads: [],
    edits: [finance, legal],
    base: { reads: [], edits: [finance] },
  });
  await ana.getByRole("button", { name: "Save roles" }).click();
  await expect(ana.getByText("Someone else changed these roles")).toBeVisible();
  await expect(ana.getByText("Finance and Legal can edit it")).toBeVisible();
  await expect(ana.getByRole("switch", { name: "Reads with Finance" })).toBeChecked();
  await expect(ana.getByRole("switch", { name: "Legal can edit" })).not.toBeChecked();
  await ana.getByRole("button", { name: "Save over it" }).click();
  await expect(ana.getByText("Roles saved.")).toBeVisible();
  await expect(ana.getByRole("switch", { name: "Legal can edit" })).not.toBeChecked();

  // The question about opening it to everyone holds what it was asked for.
  const rolesOf = async () => (await callApi(mira, api.agents.read, desk, null)).access;
  await ana.getByRole("switch", { name: "Reads with Finance" }).click();
  await ana.getByRole("button", { name: "Save roles" }).click();
  const question = ana.getByRole("alertdialog", { name: "Let everyone use Desk?" });
  await expect(question).toBeVisible();
  const both = [finance, legal].toSorted((one, other) => one.localeCompare(other));
  await callApi(mira, api.agents.setRoles, desk, {
    reads: both,
    edits: both,
    base: { reads: [finance], edits: [finance] },
  });
  await question.getByRole("button", { name: "Save roles" }).click();
  await expect(question).toHaveCount(0);
  await expect(ana.getByText("Someone else changed these roles")).toBeVisible();
  await expect(ana.getByText("it reads with Finance and Legal")).toBeVisible();
  expect(await rolesOf()).toMatchObject({ reads: both, edits: both });
  await ana.getByRole("button", { name: "Save over it" }).click();
  await question.getByRole("button", { name: "Save roles" }).click();
  // The words of the first save can still be there, so they do not tell when this one is done.
  await expect.poll(rolesOf).toMatchObject({ reads: [], edits: [finance] });

  await ana.goto(`${workspace}/agents/${helper.agentId}`);
  await expect(ana.getByRole("main").getByRole("link", { name: "Settings" })).toHaveCount(0);
  await ana.getByRole("button", { name: "Actions for Helper" }).click();
  await ana.getByRole("menuitem", { name: "Copy as public agent" }).click();
  const dialog = ana.getByRole("dialog");
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue("Helper");
  await expect(dialog.getByLabel("Instructions")).toHaveValue("Say “Here.”");
  await dialog.getByRole("button", { name: "Let Finance edit it" }).click();
  await dialog.getByRole("button", { name: "Create agent" }).click();
  await expect(ana.getByText("A public copy of Helper is ready.")).toBeVisible();

  await mira.goto(workspace + "/settings/roles");
  const financeRole = mira.getByRole("listitem").filter({ hasText: "Ana Rivera" });
  await expect(financeRole).toContainText("Its people can edit Desk and Helper");
  await expect(financeRole).not.toContainText("with it");
});

test("the roles say when the agents that use them did not load", async ({
  team: { mira, workspace },
}) => {
  const workspaceId = workspaceIn(workspace);
  await callApi(
    mira,
    api.people.saveReadRole,
    { workspaceId, roleId: crypto.randomUUID() },
    { name: "Finance", unrestricted: false, memberIds: [] },
  );
  const list = `/api/workspaces/${workspaceId}/agents`;
  allowError(mira, `500 (Internal Server Error) at ${list}`);
  await mira.route("**" + list, (route) => route.fulfill({ status: 500, json: {} }));
  await mira.goto(workspace + "/settings/roles");
  const note = mira.getByText("The agents did not load.");
  await expect(note).toBeVisible();
  await expect(mira.getByRole("listitem").filter({ hasText: "Finance" })).toBeVisible();
  await mira.unroute("**" + list);
  await mira.getByRole("button", { name: "Try again" }).click();
  await expect(note).toHaveCount(0);
});

/** Ana is about to take away her own right to change an agent that Mira made for everyone. */
async function giveUpRight({ mira, ana, workspace }: { mira: Page; ana: Page; workspace: string }) {
  const target = { workspaceId: workspaceIn(workspace), agentId: crypto.randomUUID() };
  const roleId = crypto.randomUUID();
  const { user } = await callApi(ana, api.accounts.me, {}, null);
  await callApi(
    mira,
    api.people.saveReadRole,
    { workspaceId: target.workspaceId, roleId },
    { name: "Finance", unrestricted: false, memberIds: [user.id] },
  );
  await callApi(mira, api.agents.create, target, {
    name: "Desk",
    face: "🛟",
    instructions: "Help.",
    model: null,
    skillIds: [],
    access: { kind: "public", reads: [], edits: [roleId] },
  });
  await ana.goto(`${workspace}/agents/${target.agentId}/settings/roles`);
  await ana.getByRole("switch", { name: "Finance can edit" }).click();
  return target;
}

test("whoever takes away their own right to change an agent lands in its chat", async ({
  team,
}) => {
  const { ana } = team;
  const { agentId } = await giveUpRight(team);
  await ana.getByRole("button", { name: "Save roles" }).click();
  await expect(ana.getByText("Roles saved.")).toBeVisible();
  await ana.waitForURL(`**/agents/${agentId}`);
});

test("whoever leaves while their roles are saved stays where they went", async ({ team }) => {
  const { ana, workspace } = team;
  const { agentId } = await giveUpRight(team);
  const { arrived, release } = await delayAnswer(ana, "PUT", `**/agents/${agentId}/roles`);
  await ana.getByRole("button", { name: "Save roles" }).click();
  await arrived;
  await ana.getByRole("link", { name: "Inbox" }).click();
  await ana.getByRole("button", { name: "Leave without saving" }).click();
  const inbox = ana.getByRole("heading", { name: "Inbox", level: 1 });
  await expect(inbox).toBeVisible();
  // Everything loads again once the answer was used.
  const reloaded = ana.waitForResponse("**/api/me");
  release();
  await reloaded;
  await expect(inbox).toBeVisible();
  await expect(ana).toHaveURL(workspace + "/inbox");
});

test("whoever leaves while their agent is deleted stays where they went", async ({
  solo: { page, workspace },
}) => {
  await addAgent(page, workspace, "Helper", null);
  await page.goto(workspace + "/inbox");
  await page.getByRole("link", { name: "Agents", exact: true }).click();
  await page.getByRole("link", { name: "Helper" }).first().click();
  await page.getByRole("main").getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Delete agent" }).click();
  const { arrived, release } = await delayAnswer(page, "DELETE", "**/agents/*");
  await confirm(page, "Delete agent");
  await arrived;
  for (const left of ["/settings", "/agents/", "/agents"]) {
    await expect(page).toHaveURL(new RegExp(left, "u"));
    await page.goBack();
  }
  const inbox = page.getByRole("heading", { name: "Inbox", level: 1 });
  await expect(inbox).toBeVisible();
  release();
  await expect(page.getByText("Helper was deleted.")).toBeVisible();
  await expect(inbox).toBeVisible();
  await expect(page).toHaveURL(workspace + "/inbox");
});
