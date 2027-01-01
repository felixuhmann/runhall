import { randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { readFile } from "node:fs/promises";
import { devices, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import {
  addAgent,
  allowError,
  callApi,
  confirm,
  delayAnswer,
  heading,
  loseAnswer,
  loseReloads,
  messageBox,
  pickModel,
  test,
  workspaceIn,
} from "./person.ts";

const GITHUB = "http://127.0.0.1:" + process.env.E2E_GITHUB_PORT;

const markdown = (name: string, body: string) =>
  `---\nname: ${name}\ndescription: Writes the ${name}\n---\n${body}`;

const repositoryWith = (body: string) => ({
  "reports/SKILL.md": markdown("reports", body),
  "reports/scripts/run.sh*": body,
  "broken/SKILL.md": "Nothing",
});

/** Moves a branch of the stand-in for GitHub and returns the new commit. */
async function push(page: Page, repository: string, files: Record<string, string>) {
  const answer = await page.request.put(`${GITHUB}/${repository}/main`, { data: files });
  return (await answer.text()).trim();
}

async function addSkill(
  page: Page,
  workspace: string,
  name: string,
  body: string,
  kind: "team" | "mine" = "team",
  files: Array<{ path: string; content: string; isExecutable: boolean }> = [],
) {
  const target = { workspaceId: workspaceIn(workspace), skillId: randomUUID() };
  const input = { name, description: `Writes the ${name}`, body, audience: { kind }, files };
  await callApi(page, api.skills.create, target, input);
  return { target, path: `${workspace}/connections/skills/${target.skillId}` };
}

/** What the page shows is asked for again, as when someone comes back to the tab. */
const comeBack = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));

const linkTo = (skillId: string) => new RegExp(skillId + "$", "u");

const message = (page: Page) => page.getByRole("textbox", { name: "Message" });

test("writes a skill, switches it on, starts it with /, edits it and restores it", async ({
  solo: { page, workspace },
}) => {
  await addAgent(page, workspace, "Helper", await pickModel(page, workspace, "skilled"));

  await page.goto(workspace + "/inbox");
  await page.getByRole("link", { name: "Connections" }).click();
  await expect(heading(page, "Skills")).toBeVisible();
  await page.getByRole("link", { name: "Add skill" }).click();
  await page.getByRole("tab", { name: "Write" }).click();
  await page.getByRole("button", { name: "Add skill" }).click();
  await expect(page.getByLabel("Name", { exact: true })).toBeFocused();
  await page.getByLabel("Name", { exact: true }).fill("weekly-report");
  await page.getByLabel("Description").fill("Writes the weekly report");
  await page.getByLabel("Instructions").fill("Say “First draft”.");
  await page.getByLabel("Name of a new file").fill("references/guide.md");
  await page.keyboard.press("Enter");
  await page.getByLabel("Text of references/guide.md").fill("Keep it short.");
  await page.getByRole("button", { name: "Close" }).first().click();
  // Leaving asks, and staying keeps everything.
  await page.getByRole("tab", { name: "Upload" }).click();
  await page.getByRole("button", { name: "Keep editing" }).click();
  await loseAnswer(page, "**/skills/*");
  await page.getByRole("button", { name: "Add skill" }).click();
  await expect(page.getByText("Check your connection and try again.")).toBeVisible();
  // That one was added, so something else must not look saved.
  await page.getByLabel("Instructions").fill("Say “Another draft”.");
  await page.getByRole("button", { name: "Add skill" }).click();
  await expect(page.getByText("An earlier try already added a skill")).toBeVisible();
  await expect(page.getByLabel("Instructions")).toHaveValue("Say “Another draft”.");
  await page.goto(workspace + "/connections/skills");
  await page.getByRole("link", { name: "weekly-report" }).click();
  await expect(heading(page, "weekly-report")).toBeVisible();
  const path = new URL(page.url()).pathname;

  await page.getByRole("link", { name: "Choose agents" }).click();
  await page.getByRole("switch", { name: "Helper" }).click();
  await expect(page.getByRole("switch", { name: "Helper" })).toBeChecked();
  await page.goto(workspace + "/agents");
  await page
    .getByRole("link", { name: /^Helper|Helper/u })
    .first()
    .click();

  await message(page).pressSequentially("/week");
  await expect(page.getByRole("option", { name: /weekly-report/u })).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.type("for June");
  await expect(message(page)).toHaveValue("/weekly-report for June");
  await page.keyboard.press("Enter");
  await expect(page.getByText("First draft", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Started weekly-report, version 1" })).toBeVisible();
  const thread = page.url();

  await page.goto(path);
  await page.getByLabel("Instructions").fill("Say “Second draft”.");
  await page.getByLabel("What changed").fill("Shorter");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved as version 2.")).toBeVisible();

  await page.goto(thread);
  await message(page).fill("load weekly-report now");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Second draft", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Used 1 skill" }).click();
  await expect(page.getByRole("button", { name: "Used weekly-report, version 2" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Started weekly-report, version 1" })).toBeVisible();

  await page.goto(path + "/versions");
  await expect(page.getByText(/Shorter/u)).toBeVisible();
  await page.getByRole("button", { name: "Restore version 1" }).click();
  await expect(page.getByText("Version 1 is back as version 3.")).toBeVisible();
  await page.getByRole("tab", { name: "Skill", exact: true }).click();
  await expect(page.getByLabel("Instructions")).toHaveValue("Say “First draft”.");
});

test("downloads a zip and uploads it, and archives a skill and brings it back", async ({
  solo: { page, workspace },
}) => {
  const first = await addSkill(page, workspace, "invoices", "Check each one.", "team", [
    { path: "scripts/check.sh", content: btoa("echo check"), isExecutable: true },
  ]);
  await page.goto(first.path);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download" }).click();
  const zip = await (await download).path();
  await callApi(page, api.skills.archive, first.target, null);

  await page.goto(workspace + "/connections/skills/new/upload");
  await page.getByLabel("Choose a file").setInputFiles({
    name: "invoices.zip",
    mimeType: "application/zip",
    buffer: await readFile(zip),
  });
  const offer = page.getByRole("group", { name: "invoices" });
  await expect(offer.getByText("Check each one.")).toBeVisible();
  await expect(offer.getByRole("listitem")).toHaveText(/scripts\/check\.sh.*Script/u);
  await page.getByRole("button", { name: "Install skill" }).click();
  await expect(heading(page, "invoices")).toBeVisible();
  await page.getByRole("button", { name: "Archive skill" }).click();
  await confirm(page, "Archive skill");
  await expect(page.getByText("Nobody can use this skill while it is archived.")).toBeVisible();
  const back = page.url();
  await page.goto(workspace + "/connections/skills");
  const archived = page.getByRole("region", { name: "Archived" });
  await expect(archived.getByRole("link", { name: "invoices" })).toHaveCount(2);
  await page.goto(back);
  await page.getByRole("button", { name: "Bring back" }).click();
  await expect(page.getByRole("textbox", { name: "Instructions" })).toHaveValue("Check each one.");
});

test("installs from GitHub what it showed, and updates only when someone applies it", async ({
  solo: { page, workspace },
}) => {
  const repository = "acme/skills-" + randomUUID().slice(0, 8);
  await push(page, repository, repositoryWith("First"));
  await page.goto(workspace + "/connections/skills/new");
  await page.getByLabel("Link").fill("https://github.com/acme/missing");
  await page.getByRole("button", { name: "Show skills" }).click();
  await expect(page.getByText("There is no public repository or branch")).toBeVisible();
  await page.getByLabel("Link").fill("https://github.com/" + repository);
  await page.getByRole("button", { name: "Show skills" }).click();
  await expect(page.getByRole("group", { name: "broken" }).getByRole("alert")).toBeVisible();
  await page.getByRole("switch", { name: "Install reports" }).click();
  await page.getByRole("button", { name: "Install skill" }).click();
  await expect(heading(page, "reports")).toBeVisible();
  await expect(page.getByLabel("Instructions").getByText("First")).toBeVisible();

  await push(page, repository, repositoryWith("Second"));
  await page.getByRole("button", { name: "Look for updates" }).click();
  await page.getByRole("button", { name: "See what changes" }).click();
  const changes = page.getByRole("dialog");
  await expect(changes.getByRole("region").first()).toContainText("scripts/run.sh");
  await expect(changes.getByText("+ Second").first()).toBeVisible();
  await changes.getByRole("button", { name: "Not now" }).click();
  await expect(page.getByLabel("Instructions").getByText("First")).toBeVisible();
  await page.getByRole("button", { name: "See what changes" }).click();
  await changes.getByRole("button", { name: "Apply update" }).click();
  await expect(page.getByText("Version 2 is in use from the next message on.")).toBeVisible();
  await expect(page.getByLabel("Instructions").getByText("Second")).toBeVisible();
  await expect(page.getByRole("button", { name: "See what changes" })).toHaveCount(0);
});

test("keeps the update on screen when another look finds a later one", async ({
  solo: { page, workspace },
}) => {
  const repository = "acme/skills-" + randomUUID().slice(0, 8);
  await push(page, repository, repositoryWith("First"));
  await page.goto(workspace + "/connections/skills/new");
  await page.getByLabel("Link").fill("https://github.com/" + repository);
  await page.getByRole("button", { name: "Show skills" }).click();
  await page.getByRole("switch", { name: "Install reports" }).click();
  await page.getByRole("button", { name: "Install skill" }).click();
  await expect(heading(page, "reports")).toBeVisible();
  const second = await push(page, repository, repositoryWith("Second"));
  await page.getByRole("button", { name: "Look for updates" }).click();
  await expect(page.getByRole("button", { name: "See what changes" })).toBeVisible();

  await push(page, repository, repositoryWith("Third"));
  const skillId = new URL(page.url()).pathname.split("/").at(-1) ?? "";
  const target = { workspaceId: workspaceIn(workspace), skillId };
  await callApi(page, api.skills.check, target, { isAsked: true });
  await page.getByRole("button", { name: "See what changes" }).click();
  const changes = page.getByRole("dialog");
  await expect(changes.getByText("to " + second.slice(0, 7))).toBeVisible();
  await expect(changes.getByText("+ Second").first()).toBeVisible();
  await comeBack(page);
  await expect(changes.getByText("+ Second").first()).toBeVisible();
  await changes.getByRole("button", { name: "Apply update" }).click();
  await expect(page.getByLabel("Instructions").getByText("Second")).toBeVisible();
  await page.getByRole("button", { name: "See what changes" }).click();
  await expect(changes.getByText("+ Third").first()).toBeVisible();
});

test("asks before archiving drops what someone writes, and keeps it when a teammate archives", async ({
  team: { mira, ana, workspace },
}) => {
  const { target, path } = await addSkill(mira, workspace, "notes", "First", "team", [
    { path: "a.txt", content: btoa("one"), isExecutable: false },
  ]);
  await mira.goto(path);
  await mira.getByRole("button", { name: "Edit a.txt" }).click();
  await mira.getByLabel("Text of a.txt").press("End");
  await mira.keyboard.type("abcde");
  await expect(mira.getByLabel("Text of a.txt")).toHaveValue("oneabcde");
  await mira.getByRole("button", { name: "Close" }).first().click();
  await mira.getByLabel("Instructions").fill("My draft");
  await mira.getByRole("button", { name: "Archive skill" }).click();
  await mira.getByRole("button", { name: "Keep editing" }).click();

  await callApi(ana, api.skills.archive, target, null);
  await mira.getByRole("button", { name: "Save changes" }).click();
  await expect(mira.getByText("Nobody can use this skill while it is archived.")).toBeVisible();
  await expect(mira.getByRole("textbox", { name: "Instructions" })).toHaveValue("My draft");
  await mira.getByRole("button", { name: "Bring back" }).click();
  await expect(mira.getByText("notes is back.")).toBeVisible();
  await mira.getByRole("button", { name: "Save changes" }).click();
  await expect(mira.getByText("Saved as version 2.")).toBeVisible();

  await mira.getByLabel("Instructions").fill("Not wanted");
  await mira.getByRole("button", { name: "Archive skill" }).click();
  await mira.getByRole("button", { name: "Leave without saving" }).click();
  await confirm(mira, "Archive skill");
  await expect(mira.getByRole("textbox", { name: "Instructions" })).toHaveCount(0);
  await mira.getByRole("button", { name: "Bring back" }).click();
  await expect(mira.getByRole("textbox", { name: "Instructions" })).toHaveValue("My draft");
});

test("starts the one of two skills with one name that someone chose", async ({
  team: { mira, ana, workspace },
}) => {
  const model = await pickModel(mira, workspace, "skilled");
  const own = await addSkill(ana, workspace, "notes", "Say “Mine”.", "mine");
  const team = await addSkill(mira, workspace, "notes", "Say “Ours”.");
  await ana.goto(await addAgent(ana, workspace, "Helper", model));
  await message(ana).fill("/no");
  await expect(ana.getByRole("option")).toHaveText([/^\/notesMine/u, /^\/notesTeam/u]);
  await ana.getByRole("option", { name: /Team/u }).click();
  await ana.keyboard.type("for June");
  await ana.keyboard.press("Enter");
  await expect(ana.getByText("Ours", { exact: true })).toBeVisible();
  const started = ana.getByRole("link", { name: "Started notes, version 1" });
  await expect(started).toHaveAttribute("href", linkTo(team.target.skillId));
  // A name that is only typed means the own one.
  await message(ana).fill("/notes again");
  await ana.keyboard.press("Enter");
  await expect(ana.getByText("Mine", { exact: true })).toBeVisible();
  await expect(started.last()).toHaveAttribute("href", linkTo(own.target.skillId));
});

test("a message that did not arrive still starts the skill that was picked", async ({
  team: { mira, ana, workspace },
}) => {
  const model = await pickModel(mira, workspace, "skilled");
  await addSkill(ana, workspace, "notes", "Say “Mine”.", "mine");
  const team = await addSkill(mira, workspace, "notes", "Say “Ours”.");
  await ana.goto(await addAgent(ana, workspace, "Helper", model));
  await message(ana).fill("/no");
  await ana.getByRole("option", { name: /Team/u }).click();
  await ana.keyboard.type("for June");
  await ana.route("**/conversations/*", (route) => route.abort(), { times: 1 });
  await ana.keyboard.press("Enter");
  // Its name alone would mean the own one.
  await expect(message(ana)).toHaveValue("/notes for June");
  await ana.getByRole("button", { name: "Send" }).click();
  await expect(ana.getByText("Ours", { exact: true })).toBeVisible();
  await expect(ana.getByRole("link", { name: "Started notes, version 1" })).toHaveAttribute(
    "href",
    linkTo(team.target.skillId),
  );
});

test("waits for the list of skills before it sends one", async ({ solo: { page, workspace } }) => {
  const helper = await addAgent(
    page,
    workspace,
    "Helper",
    await pickModel(page, workspace, "skilled"),
  );
  await addSkill(page, workspace, "weekly-report", "Say “In time”.");
  const question = "/weekly-report for June";
  await page.route(
    /\/skills$/u,
    async (route) => {
      // Until the message stands above the empty text field.
      await page.getByText(question, { exact: true }).waitFor();
      await route.continue();
    },
    { times: 1 },
  );
  await page.goto(helper);
  await message(page).pressSequentially("/week");
  await expect(page.getByText("Loading skills")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(message(page)).toHaveValue("/week");
  await message(page).fill(question);
  await page.keyboard.press("Enter");
  await expect(page.getByText("In time", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Started weekly-report, version 1" })).toBeVisible();
});

test("keeps what a teammate saved while the answer to an earlier save was on its way", async ({
  team: { mira, ana, workspace },
}) => {
  const { target, path } = await addSkill(ana, workspace, "notes", "First");
  await mira.goto(path);
  await mira.getByLabel("Instructions", { exact: true }).fill("By Mira");
  const { arrived, release } = await delayAnswer(mira, "PATCH", "**/skills/" + target.skillId);
  await mira.getByRole("button", { name: "Save changes" }).click();
  await arrived;
  const text = { name: "notes", description: "Writes the notes", body: "By Ana" };
  await callApi(ana, api.skills.save, target, { ...text, base: 2, reason: "", files: [] });
  release();
  await expect(mira.getByText("Saved as version 2.")).toBeVisible();
  await expect(mira.getByLabel("Instructions", { exact: true })).toHaveValue("By Ana");
});

test("knows its own save when the skill loads before the answer", async ({
  solo: { page, workspace },
}) => {
  const { target, path } = await addSkill(page, workspace, "notes", "First");
  await page.goto(path);
  await page.getByLabel("Name of a new file").fill("a.txt");
  await page.getByRole("button", { name: "New file" }).click();
  await page.getByLabel("Text of a.txt").fill("One");
  await page.getByRole("button", { name: "Close" }).first().click();
  const { arrived, release } = await delayAnswer(page, "PATCH", "**/skills/" + target.skillId);
  await page.getByRole("button", { name: "Save changes" }).click();
  await arrived;
  await comeBack(page);
  await expect(page.getByText("Version 2 by")).toBeVisible();
  await expect(page.getByText("Someone else changed this skill")).toHaveCount(0);
  release();
  await expect(page.getByText("Saved as version 2.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit a.txt" })).toBeVisible();
});

/** Lets no file be read until the returned function runs. */
async function holdFiles(page: Page) {
  await page.evaluate(() => {
    const { arrayBuffer } = Blob.prototype;
    Blob.prototype.arrayBuffer = async function read() {
      await new Promise((resolve) => {
        window.addEventListener("go-on", resolve, { once: true });
      });
      return arrayBuffer.call(this);
    };
  });
  return () => page.evaluate(() => window.dispatchEvent(new Event("go-on")));
}

for (const steps of [
  ["write", "choose"],
  ["choose", "write"],
] as const) {
  test(`keeps a file that is still being read when the skill is saved: ${steps.join(", ")}`, async ({
    solo: { page, workspace },
  }) => {
    const { target, path } = await addSkill(page, workspace, "notes", "First");
    await page.goto(path);
    const goOn = await holdFiles(page);
    const instructions = page.getByLabel("Instructions", { exact: true });
    const late = { name: "late.txt", mimeType: "text/plain", buffer: Buffer.from("Late") };
    const does = {
      write: () => instructions.fill("Second"),
      choose: () => page.getByLabel("Upload files").setInputFiles(late),
    };
    for (const step of steps) {
      await does[step]();
    }
    const { arrived, release } = await delayAnswer(page, "PATCH", "**/skills/" + target.skillId);
    await page.getByRole("button", { name: "Save changes" }).click();
    await arrived;
    await goOn();
    await expect(page.getByText("late.txt")).toBeVisible();
    release();
    await expect(page.getByText("Saved as version 2.")).toBeVisible();
    await expect(instructions).toHaveValue("Second");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Saved as version 3.")).toBeVisible();
    await expect(page.getByText("late.txt")).toBeVisible();
    await expect(instructions).toHaveValue("Second");
  });
}

test("keeps the text of someone who may no longer change or see the skill", async ({
  team: { mira, ana, workspace },
}) => {
  const workspaceId = workspaceIn(workspace);
  const model = await pickModel(mira, workspace, "works");
  const [agentId, roleId, skillId] = [randomUUID(), randomUUID(), randomUUID()];
  const { user } = await callApi(ana, api.accounts.me, {}, null);
  const role = { name: "Finance", unrestricted: false, memberIds: [user.id] };
  await callApi(mira, api.people.saveReadRole, { workspaceId, roleId }, role);
  const desk = { name: "Desk", face: "🛎️", instructions: "Help.", model, skillIds: [] };
  const access = { kind: "public" as const, reads: [], edits: [roleId] };
  const agent = { workspaceId, agentId };
  await callApi(mira, api.agents.create, agent, { ...desk, access });
  const skill = { name: "notes", description: "Writes the notes", body: "First", files: [] };
  const audience = { kind: "agent" as const, agentId };
  await callApi(mira, api.skills.create, { workspaceId, skillId }, { ...skill, audience });

  await ana.goto(`${workspace}/connections/skills/${skillId}`);
  await ana.getByLabel("Instructions", { exact: true }).fill("By Ana");
  await ana.getByLabel("Name of a new file").fill("letter.md");
  await ana.getByRole("button", { name: "New file" }).click();
  await ana.getByLabel("Text of letter.md").fill("Dear team");
  await ana.getByRole("button", { name: "Close" }).first().click();
  await ana.getByLabel("What changed").fill("Kinder");
  await callApi(mira, api.agents.setRoles, agent, {
    reads: [],
    edits: [],
    base: { reads: [], edits: [roleId] },
  });
  await comeBack(ana);
  await expect(ana.getByText("Whoever can edit Desk changes this skill.")).toBeVisible();
  await expect(ana.getByLabel("Your text")).toHaveValue(
    /By Ana\n\nletter\.md\nDear team\n\nWhat changed: Kinder/u,
  );

  await callApi(mira, api.people.saveReadRole, { workspaceId, roleId }, { ...role, memberIds: [] });
  await callApi(mira, api.agents.setRoles, agent, {
    reads: [roleId],
    edits: [],
    base: { reads: [], edits: [] },
  });
  await comeBack(ana);
  await expect(ana.getByRole("heading", { name: "This item is unavailable" })).toBeVisible();
  await expect(ana.getByLabel("Your text")).toHaveValue(/By Ana/u);
});

test("shows what was saved when nothing loads after it", async ({ solo: { page, workspace } }) => {
  const { target, path } = await addSkill(page, workspace, "notes", "First");
  await page.goto(path);
  await page.getByLabel("Instructions", { exact: true }).fill("Second");
  await loseReloads(page, "**/skills/" + target.skillId);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved as version 2.")).toBeVisible();
  await expect(page.getByLabel("Instructions", { exact: true })).toHaveValue("Second");
});

test("copies what was on screen", async ({ team: { mira, ana, workspace } }) => {
  const { target, path } = await addSkill(ana, workspace, "notes", "First");
  await mira.goto(path);
  await mira.getByRole("button", { name: "Make a copy" }).click();
  await callApi(ana, api.skills.save, target, {
    name: "notes",
    description: "Writes the notes",
    body: "By Ana",
    base: 1,
    reason: "",
    files: [],
  });
  await comeBack(mira);
  await expect(mira.getByLabel("Instructions", { exact: true })).toHaveValue("By Ana");
  await mira.getByRole("dialog").getByRole("button", { name: "Make a copy" }).click();
  await expect(heading(mira, "notes-copy")).toBeVisible();
  await expect(mira.getByLabel("Instructions")).toHaveValue("First");
});

test("keeps what two people write, and a Mine skill to its owner", async ({
  team: { mira, ana, workspace },
}) => {
  await pickModel(mira, workspace, "skilled");
  const shared = await addSkill(mira, workspace, "notes", "Old");
  await addSkill(ana, workspace, "my-notes", "Mine", "mine");

  await mira.goto(shared.path);
  await mira.getByLabel("Instructions").fill("By Mira");
  await callApi(ana, api.skills.save, shared.target, {
    name: "notes",
    description: "Writes the notes",
    body: "By Ana",
    base: 1,
    reason: "",
    files: [],
  });
  await mira.getByRole("button", { name: "Save changes" }).click();
  await expect(mira.getByText("Someone else changed this skill")).toBeVisible();
  await expect(mira.getByLabel("Instructions")).toHaveValue("By Mira");
  await mira.getByRole("button", { name: "Save over it" }).click();
  await expect(mira.getByText("Saved as version 3.")).toBeVisible();

  await mira.goto(workspace + "/connections/skills");
  await expect(mira.getByRole("link", { name: "notes", exact: true })).toBeVisible();
  await expect(mira.getByRole("link", { name: "my-notes" })).toHaveCount(0);
  await mira.goto(await addAgent(mira, workspace, "Helper", null));
  await message(mira).fill("/");
  await expect(mira.getByRole("option")).toHaveText([/^\/notes/u]);
  await ana.goto(await addAgent(ana, workspace, "Helper", null));
  await message(ana).fill("/");
  await expect(ana.getByRole("option")).toHaveCount(2);
  await ana.keyboard.press("Escape");
  await expect(ana.getByRole("option")).toHaveCount(0);
});

test.describe("on a phone", () => {
  const { viewport, userAgent, hasTouch, isMobile } = devices["Pixel 7"];

  test("starts a skill by touch", async ({ solo: { page, workspace }, browser }) => {
    const model = await pickModel(page, workspace, "skilled");
    const helper = await addAgent(page, workspace, "Helper", model);
    await addSkill(page, workspace, "weekly-report", "Say “From the phone”.");
    const long = "w".repeat(64);
    await addSkill(page, workspace, long, "Long");
    const storageState = await page.context().storageState();
    const phone = await browser.newContext({
      storageState,
      viewport,
      userAgent,
      hasTouch,
      isMobile,
    });
    const small = await phone.newPage();
    await small.goto(workspace + "/connections/skills");
    const [row, title] = await Promise.all(
      [small.getByRole("link", { name: long }), small.getByText(long, { exact: true })].map(
        async (it) => {
          await expect(it).toBeVisible();
          return it.boundingBox();
        },
      ),
    );
    expect(title!.x + title!.width).toBeLessThan(row!.x + row!.width);
    await small.goto(helper);
    await small.getByRole("button", { name: "Start a skill" }).tap();
    await small.getByRole("option", { name: /weekly-report/u }).tap();
    await expect(message(small)).toHaveValue("/weekly-report ");
    await message(small).pressSequentially("for June");
    await small.getByRole("button", { name: "Send" }).tap();
    await expect(small.getByText("From the phone", { exact: true })).toBeVisible();
  });
});

test("one message picks an agent with @ and a skill with /", async ({
  solo: { page, workspace },
}) => {
  await pickModel(page, workspace, "teammate");
  const target = { workspaceId: workspaceIn(workspace) };
  const { default: model } = await callApi(page, api.models.listChoices, target, null);
  const lead = await addAgent(page, workspace, "Research", model);
  await addAgent(page, workspace, "Finance", model);
  const own = await addSkill(page, workspace, "weekly-report", "Use the figures.", "mine");
  await page.goto(lead);
  await message(page).pressSequentially("@fin");
  await expect(page.getByRole("option", { name: /Finance/u })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(message(page)).toHaveValue("@Finance ");
  await page.keyboard.type("/week");
  // Only the list for / is open, and Enter picks from it.
  await expect(page.getByRole("option")).toHaveText([/^\/weekly-report/u]);
  await page.keyboard.press("Enter");
  await expect(message(page)).toHaveValue("@Finance /weekly-report ");
  await page.keyboard.type("for June");
  await page.keyboard.press("Enter");
  await expect(page.getByText("@Finance /weekly-report for June", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Started weekly-report, version 1" }),
  ).toHaveAttribute("href", linkTo(own.target.skillId));
  await expect(page.getByRole("button", { name: /Finance.*Check the figures/u })).toBeVisible();
  // The task has a private agent too, so a message there can start the same skills.
  await page.getByRole("button", { name: /Finance.*Check the figures/u }).click();
  const side = page.getByRole("dialog");
  await expect(side.getByText("Started weekly-report")).toHaveCount(0);
  await messageBox(side).pressSequentially("/week");
  await expect(side.getByRole("option", { name: /weekly-report/u })).toContainText("Mine");
});

test("writes a skill for one agent, which others start with it and only its editors change", async ({
  team: { ana, mira, workspace },
}) => {
  const model = await pickModel(mira, workspace, "skilled");
  const workspaceId = workspaceIn(workspace);
  const agentId = randomUUID();
  await callApi(
    mira,
    api.agents.create,
    { workspaceId, agentId },
    {
      name: "Desk",
      face: "🛎️",
      instructions: "Help.",
      model,
      skillIds: [],
      access: { kind: "public", reads: [], edits: [] },
    },
  );
  const helper = await addAgent(ana, workspace, "Helper", model);

  await mira.goto(`${workspace}/agents/${agentId}/settings`);
  await mira.getByRole("link", { name: "Add skill" }).click();
  await mira.getByRole("tab", { name: "Write" }).click();
  await expect(mira.getByRole("radio", { name: /One agent/u })).toBeChecked();
  await expect(mira.getByRole("combobox", { name: "Agent" })).toContainText("Desk");
  await mira.getByRole("radio", { name: /^Team/u }).click();
  await mira.getByRole("radio", { name: /One agent/u }).click();
  await expect(mira.getByRole("combobox", { name: "Agent" })).toContainText("Desk");
  await mira.getByLabel("Name", { exact: true }).fill("tickets");
  await mira.getByLabel("Description").fill("Answers tickets");
  await mira.getByLabel("Instructions").fill("Say “Be polite”.");
  await mira.getByRole("button", { name: "Add skill" }).click();
  await expect(heading(mira, "tickets")).toBeVisible();
  await expect(mira.getByRole("link", { name: "Only for Desk" })).toBeVisible();
  const path = new URL(mira.url()).pathname;
  await mira.getByRole("tab", { name: "Agents" }).click();
  await expect(mira.getByRole("switch")).toHaveCount(1);
  await expect(mira.getByRole("switch", { name: "Desk" })).toBeDisabled();
  await expect(mira.getByText("Archive the skill to take it away", { exact: false })).toBeVisible();

  // Ana uses Desk and cannot edit it.
  await ana.goto(path);
  await expect(ana.getByText("Only for Desk")).toBeVisible();
  await expect(ana.getByText("Whoever can edit Desk changes this skill.")).toBeVisible();
  await expect(ana.getByRole("button", { name: "Make a copy" })).toBeVisible();
  for (const name of ["Save changes", "Make team skill", "Archive skill"]) {
    await expect(ana.getByRole("button", { name })).toHaveCount(0);
  }
  await ana.getByRole("tab", { name: "Agents" }).click();
  await expect(ana.getByText("No other agent works with it.", { exact: true })).toBeVisible();
  await expect(ana.getByText("Archive the skill", { exact: false })).toHaveCount(0);
  await ana.goto(helper);
  await message(ana).pressSequentially("/tick");
  await expect(ana.getByText("Loading skills")).toHaveCount(0);
  await expect(ana.getByRole("option")).toHaveCount(0);
  await ana.goto(`${workspace}/agents/${agentId}`);
  await message(ana).pressSequentially("/tick");
  await expect(ana.getByRole("option", { name: /tickets/u })).toContainText("This agent");
  await ana.keyboard.press("Enter");
  await ana.keyboard.type("please");
  await ana.keyboard.press("Enter");
  await expect(ana.getByText("Be polite", { exact: true })).toBeVisible();
});

test("a public copy of an agent keeps the team skills and leaves out Mine", async ({
  solo: { page, workspace },
}) => {
  await pickModel(page, workspace, "skilled");
  const own = await addSkill(page, workspace, "my-notes", "Mine", "mine");
  const team = await addSkill(page, workspace, "weekly-report", "Ours");
  const target = { workspaceId: workspaceIn(workspace) };
  const { default: model } = await callApi(page, api.models.listChoices, target, null);
  const skillIds = [own.target.skillId, team.target.skillId];
  await page.goto(await addAgent(page, workspace, "Helper", model, skillIds));
  await page.getByRole("button", { name: "Actions for Helper" }).click();
  await page.getByRole("menuitem", { name: "Copy as public agent" }).click();
  const form = page.getByRole("dialog");
  await expect(form.getByText("weekly-report", { exact: true })).toBeVisible();
  await expect(form.getByText("my-notes")).toHaveCount(0);
  await form.getByRole("button", { name: "Create agent" }).click();
  await expect(page.getByText("A public copy of Helper is ready.")).toBeVisible();
  const { agents: after } = await callApi(page, api.skills.read, team.target, null);
  expect(after).toHaveLength(2);
});

test("a public copy of an agent waits for its skills, and says when they did not load", async ({
  solo: { page, workspace },
}) => {
  await pickModel(page, workspace, "skilled");
  const { target } = await addSkill(page, workspace, "weekly-report", "Ours");
  const { workspaceId, skillId } = target;
  const { default: model } = await callApi(page, api.models.listChoices, { workspaceId }, null);
  const agent = await addAgent(page, workspace, "Helper", model, [skillId]);
  const list = `**/api/workspaces/${workspaceId}/skills`;
  const answers = new EventEmitter();
  const fails = once(answers, "fail");
  allowError(page, `500 (Internal Server Error) at /api/workspaces/${workspaceId}/skills`);
  await page.route(list, async (route) => {
    await fails;
    await route.fulfill({ status: 500, json: {} });
  });
  await page.goto(agent);
  await page.getByRole("button", { name: "Actions for Helper" }).click();
  await page.getByRole("menuitem", { name: "Copy as public agent" }).click();
  const form = page.getByRole("dialog");
  const create = form.getByRole("button", { name: "Create agent" });
  await expect(create).toBeDisabled();
  answers.emit("fail");
  await expect(form.getByText(/^The skills did not load/u)).toBeVisible();
  await expect(create).toBeDisabled();
  await form.getByLabel("Name", { exact: true }).press("Enter");
  await page.unroute(list);
  await form.getByRole("button", { name: "Try again" }).click();
  await expect(form.getByText("weekly-report", { exact: true })).toBeVisible();
  await create.click();
  await expect(page.getByText("A public copy of Helper is ready.")).toBeVisible();
  const { agents: after } = await callApi(page, api.skills.read, target, null);
  expect(after).toHaveLength(2);
});
