import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import { newAgent } from "./desk.ts";
import {
  addIssue,
  addProject,
  callApi,
  choose,
  heading,
  holdAnswer,
  test,
  workspaceIn,
} from "./person.ts";

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name });
const box = (page: Page) => page.getByRole("textbox", { name: "Comment", exact: true });
const threads = (page: Page) => page.getByRole("region", { name: "Threads" });
/** Whom the menu of the comment box offers. */
const options = (page: Page) =>
  page.getByRole("listbox", { name: "Teammates and agents" }).getByRole("option");
const numberOf = (path: string) => path.split("/").at(-1) ?? "";

/** Opens the menu of agents and chooses one, with only the keyboard. */
async function give(page: Page, name: string) {
  await button(page, /^Agent: /u).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByPlaceholder("Find an agent")).toBeFocused();
  await page.keyboard.type(name);
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
}

test("someone gives an issue to an agent, which reads what they just wrote and answers there", async ({
  team: { mira, ana, workspace },
}) => {
  const cleo = await newAgent(mira, workspace, "Cleo");
  const path = await addIssue(mira, workspace, { title: "Figures for May" });
  await mira.goto(path);
  await ana.goto(path);
  await button(mira, /^Assignee: /u).click();
  await mira.getByRole("menuitemradio", { name: "Ana Rivera" }).click();
  await expect(button(mira, "Assignee: Ana Rivera")).toBeVisible();

  const { release } = await holdAnswer("Work on FOR-1.", {});
  const words = `Take the numbers from ${randomUUID()}`;
  await mira.getByRole("textbox", { name: "Text", exact: true }).fill(words);
  await button(mira, "Agent: No agent").click();
  await expect(mira.getByText("It starts right away and answers here.")).toContainText(
    "Ana Rivera stays responsible.",
  );
  await mira.keyboard.press("Escape");
  await expect(button(mira, "Agent: No agent")).toBeFocused();
  await give(mira, "cle");
  await expect(button(mira, "Status: In progress")).toBeVisible();
  await expect(threads(mira).getByRole("link", { name: /^Cleo Working/u })).toBeVisible();
  // It was saved before the agent heard of it.
  const target = { workspaceId: workspaceIn(workspace), number: numberOf(path) };
  expect((await callApi(ana, api.issues.read, target, null)).body).toBe(words);
  await release();

  await expect(ana.getByText("The figures are ready.")).toBeVisible();
  await expect(button(ana, "Status: In review")).toBeVisible();
  await expect(button(ana, "Agent: Cleo")).toBeVisible();
  await expect(button(ana, "Assignee: Ana Rivera")).toBeVisible();
  await expect(ana.getByText("Mira Klein gave it to Cleo")).toBeVisible();
  const thread = threads(ana).getByRole("link", { name: /^Cleo Finished/u });
  await thread.focus();
  await ana.keyboard.press("Enter");
  await expect(ana).toHaveURL(new RegExp(`/agents/${cleo}/threads/`, "u"));
  await expect(ana.getByText("I reported on the issue.")).toBeVisible();
  await ana.getByRole("link", { name: "FOR-1", exact: true }).click();
  await expect(heading(ana, "FOR-1")).toBeVisible();

  // The menu offers a way back to nobody.
  await give(mira, "remove");
  await expect(button(ana, "Agent: No agent")).toBeVisible();
  await expect(threads(ana).getByRole("link")).toHaveCount(1);
});

test("the thread with an agent of one person stays theirs, and everyone reads its comment", async ({
  team: { mira, ana, workspace },
}) => {
  await newAgent(mira, workspace, "Scout", "private");
  const path = await addIssue(mira, workspace, { title: "Offer" });
  await mira.goto(path);
  await ana.goto(path);
  await button(ana, "Agent: No agent").click();
  await expect(ana.getByText("No agents found.")).toBeVisible();
  await ana.keyboard.press("Escape");
  await give(mira, "Scout");
  await expect(ana.getByText("The figures are ready.")).toBeVisible();
  await expect(button(ana, "Agent: Scout")).toBeVisible();
  await expect(threads(ana)).toHaveCount(0);
  await expect(threads(mira).getByRole("link", { name: /^Scout/u })).toBeVisible();
});

test("someone names an agent in a comment, and keeps their words when it cannot start", async ({
  team: { mira, ana, workspace },
}) => {
  const cleo = await newAgent(mira, workspace, "Ana Rivera", "public", "works");
  const lost = await newAgent(mira, workspace, "Lost", "public", "");
  const path = await addIssue(mira, workspace, { title: "Offer" });
  await mira.goto(path);
  await box(mira).fill("@ana");
  const menu = mira.getByRole("listbox", { name: "Teammates and agents" });
  await expect(menu.getByRole("option")).toHaveCount(2);
  await expect(menu.getByRole("option", { name: /Agent · For everyone/u })).toBeVisible();
  await mira.keyboard.press("ArrowDown");
  await mira.keyboard.press("Enter");
  await expect(box(mira)).toHaveValue("@Ana Rivera (For everyone) ");
  await mira.keyboard.type(`see ${new URL(mira.url()).origin}${path}`);
  await mira.keyboard.press("ControlOrMeta+Enter");
  await expect(mira.getByRole("article").getByText("@Ana Rivera")).toBeVisible();
  await expect(button(mira, "Status: To do")).toBeVisible();
  await threads(mira).getByRole("link").click();
  await expect(mira).toHaveURL(new RegExp(`/agents/${cleo}/threads/`, "u"));
  // The link in the comment is one here too.
  await expect(mira.getByText("Comment on FOR-1:")).toContainText("@Ana Rivera see FOR-1 Offer");

  await mira.goto(path);
  await box(mira).fill("@lost");
  await expect(menu.getByRole("option")).toHaveCount(1);
  await mira.keyboard.press("Enter");
  await mira.keyboard.type("please look");
  await button(mira, /^Comment$/u).click();
  await expect(mira.getByText(/has no model to work with/u)).toBeVisible();
  await expect(box(mira)).toHaveValue("@Lost please look");
  // No agent hears about a change to a comment, so the menu there offers none.
  await choose(mira, "Actions for your comment", "Edit");
  await expect(mira.getByRole("textbox", { name: "Your comment" })).toBeFocused();
  await mira.keyboard.type(" @ana");
  await expect(
    mira.getByRole("listbox", { name: "Teammates", exact: true }).getByRole("option"),
  ).toHaveCount(1);
  await mira.keyboard.press("Escape");
  await button(mira, "Cancel").click();
  await ana.goto(path);
  await expect(ana.getByRole("article")).toHaveCount(1);
  // The menu says it too, and the issue has no agent.
  await give(mira, "Lost");
  await expect(mira.getByText(/has no model to work with/u)).toHaveCount(2);
  await expect(button(mira, "Agent: No agent")).toBeVisible();

  // Someone deletes it while its name stands in the box.
  await mira.goto(path);
  await box(mira).fill("@lost");
  await expect(menu.getByRole("option")).toHaveCount(1);
  await mira.keyboard.press("Enter");
  await callApi(
    mira,
    api.agents.delete,
    { workspaceId: workspaceIn(workspace), agentId: lost },
    null,
  );
  await button(mira, /^Comment$/u).click();
  await expect(mira.getByText(/is an agent you can’t use/u)).toBeVisible();
  await expect(box(mira)).toHaveValue("@Lost ");
});

test("a comment reaches exactly the agents that were picked and still stand in it", async ({
  team: { mira, ana, workspace },
}) => {
  const [first, second] = [
    await newAgent(mira, workspace, "Robin"),
    await newAgent(mira, workspace, "Robin"),
  ];
  const path = await addIssue(mira, workspace, { title: "Offer" });
  await mira.goto(path);
  await ana.goto(path);
  const target = { workspaceId: workspaceIn(workspace), number: numberOf(path) };
  /** Of the last comment that a person wrote. */
  const lastBody = async () => {
    const { activity } = await callApi(mira, api.issues.read, target, null);
    return activity
      .flatMap((line) => (line.kind === "comment" && line.by.face === null ? [line.body] : []))
      .at(-1);
  };
  /** Deletes the beginning of the comment, as someone who selects it with the mouse. */
  const deleteBefore = async (words: string) => {
    await box(mira).evaluate((input: HTMLTextAreaElement, rest) => {
      input.setSelectionRange(0, input.value.indexOf(rest));
    }, words);
    await mira.keyboard.press("Backspace");
  };

  // What is left is an address that contains the name.
  await box(mira).fill("@rob");
  await expect(options(mira)).toHaveCount(2);
  await mira.keyboard.press("Enter");
  await mira.keyboard.type("is it right? Contact support@Robin.example");
  await deleteBefore("Contact");
  await expect(box(mira)).toHaveValue("Contact support@Robin.example");
  await mira.keyboard.press("ControlOrMeta+Enter");
  await expect(mira.getByRole("article")).toHaveCount(1);
  expect(await lastBody()).toBe("Contact support@Robin.example");
  await expect(threads(mira)).toHaveCount(0);

  // Two with one name and one note have numbers, and the second stays the second.
  const pickBoth = async () => {
    await box(mira).fill("@rob");
    await mira.keyboard.press("Enter");
    await mira.keyboard.type("and @rob");
    await expect(options(mira).nth(1)).toContainText("Agent · For everyone, 2");
    await mira.keyboard.press("ArrowDown");
    await mira.keyboard.press("Enter");
    await expect(box(mira)).toHaveValue("@Robin (For everyone, 1) and @Robin (For everyone, 2) ");
  };
  await pickBoth();
  await deleteBefore("and");
  await mira.keyboard.press("ControlOrMeta+Enter");
  await expect(threads(mira).getByRole("link")).toHaveCount(1);
  expect(await lastBody()).toBe(`and <agent:${second}>`);
  await pickBoth();
  await mira.keyboard.press("ControlOrMeta+Enter");
  await expect(threads(mira).getByRole("link")).toHaveCount(2);
  const both = `<agent:${first}> and <agent:${second}>`;
  expect(await lastBody()).toBe(both);
  await mira.getByRole("button", { name: "Actions for your comment" }).last().click();
  await mira.getByRole("menuitem", { name: "Edit" }).click();
  const editing = mira.getByRole("textbox", { name: "Your comment" });
  await expect(editing).toHaveValue("@Robin (For everyone, 1) and @Robin (For everyone, 2)");
  await mira.keyboard.type(", thank you.");
  await mira.getByRole("button", { name: "Save", exact: true }).click();
  await expect(editing).toHaveCount(0);
  expect(await lastBody()).toBe(`${both}, thank you.`);

  // Whoever is deleted goes from every menu without a reload.
  await box(ana).fill("@rob");
  await expect(options(ana)).toHaveCount(2);
  await callApi(mira, api.agents.delete, { workspaceId: target.workspaceId, agentId: first }, null);
  await expect(options(ana)).toHaveCount(1, { timeout: 20_000 });
  await expect(options(ana)).not.toContainText("1");
  await mira.goto(`/w/${target.workspaceId}/agents/${second}`);
  await mira.getByRole("textbox", { name: "Message" }).fill("Look at <issue:1>, please.");
  await mira.keyboard.press("Enter");
  // In any thread a person can write what a comment brings along.
  await expect(mira.getByRole("link", { name: /FOR-1 Offer|Offer/u }).first()).toBeVisible();
  await expect(mira.getByText("Look at FOR-1 Offer, please.")).toBeVisible();
});

test("nobody works on a comment that replaced the name of the agent", async ({
  solo: { page, workspace },
}) => {
  await newAgent(page, workspace, "Research", "public", "works");
  const operations = await newAgent(page, workspace, "Research Ops", "public", "works");
  const path = await addIssue(page, workspace, { title: "Offer" });
  await page.goto(path);
  const target = { workspaceId: workspaceIn(workspace), number: numberOf(path) };
  /** Sends the comment and says what was saved. */
  const send = async () => {
    const before = await page.getByRole("article").count();
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(page.getByRole("article")).toHaveCount(before + 1);
    const { activity } = await callApi(page, api.issues.read, target, null);
    return activity.flatMap((line) => (line.kind === "comment" ? [line.body] : [])).at(-1);
  };
  const pickResearch = async () => {
    await box(page).focus();
    await page.keyboard.type("@rese");
    await expect(options(page)).toHaveCount(2);
    await page.keyboard.press("Enter");
    await expect(box(page)).toHaveValue("@Research ");
  };

  // Pasting over everything, with words that begin with the same name.
  const old = "@Research.example is the old address.";
  await box(page).fill(old);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+x");
  await pickResearch();
  await page.keyboard.type("check the list");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+v");
  await expect(box(page)).toHaveValue(old);
  expect(await send()).toBe(old);

  // An accent that is a character of its own makes an address of it.
  await pickResearch();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.type(".example");
  await box(page).evaluate((input: HTMLTextAreaElement) => {
    input.setSelectionRange(0, 0);
  });
  await page.keyboard.insertText("cafe\u0301");
  expect((await send())?.trim()).toBe("cafe\u0301@Research.example");
  await expect(threads(page)).toHaveCount(0);

  // Another name in the place of the first one.
  await pickResearch();
  await page.keyboard.press("ArrowLeft");
  await expect(options(page)).toHaveCount(2);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(box(page)).toHaveValue("@Research Ops ");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("check the dates");
  expect(await send()).toBe(`<agent:${operations}> check the dates`);
  await expect(threads(page).getByRole("link")).toHaveCount(1);
  await expect(threads(page)).toContainText("Research Ops");
});

test("an agent does not start on a text that is not saved", async ({
  solo: { page, workspace },
}) => {
  await newAgent(page, workspace, "Cleo");
  const path = await addIssue(page, workspace, { title: "Offer" });
  await page.goto(path);
  await page.route("**/text", (route) => route.abort());
  await page.getByRole("textbox", { name: "Text", exact: true }).fill("Only here");
  await give(page, "Cleo");
  await expect(page.getByText(/is not saved, so the agent did not start/u)).toBeVisible();
  await expect(button(page, "Agent: No agent")).toBeVisible();
  await box(page).fill("@cleo");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page.getByText(/^The text of the issue is not saved/u)).toBeVisible();
  await page.unroute("**/text");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(threads(page).getByRole("link", { name: /^Cleo/u })).toBeVisible();
  await expect(box(page)).toHaveValue("");
});

test("a list shows, filters and groups by agent, and nobody starts one there by accident", async ({
  team: { mira, ana, workspace },
}) => {
  const scout = await newAgent(mira, workspace, "Scout", "private", "works");
  const first = await addIssue(mira, workspace, { title: "With Scout" });
  await addIssue(mira, workspace, { title: "Alone" });
  await callApi(
    mira,
    api.issues.change,
    { workspaceId: workspaceIn(workspace), number: numberOf(first) },
    { property: "agent", from: null, to: scout },
  );
  await ana.goto(`${workspace}/issues?view=all&group=agent&layout=board`);
  const group = (name: string) => ana.getByRole("region", { name, exact: true });
  await expect(group("Scout").getByRole("link")).toContainText("With Scout");
  await expect(group("Scout").getByRole("link")).toContainText("Agent Scout");
  await expect(group("No agent").getByRole("link")).toContainText("Alone");
  await expect(button(ana, /^New issue in/u)).toHaveCount(0);
  await group("No agent").getByRole("listitem").dragTo(group("Scout"));
  await expect(group("No agent").getByRole("link")).toContainText("Alone");
  await button(ana, "Filter").click();
  await ana.getByRole("menuitem", { name: "Agent" }).click();
  await ana.getByRole("menuitemcheckbox", { name: "Scout" }).click();
  await ana.keyboard.press("Escape");
  await ana.keyboard.press("Escape");
  await expect(ana.getByText("Agent: Scout")).toBeVisible();
  await expect(ana.getByText("Alone")).toHaveCount(0);
  // The address follows a moment after the list.
  await expect(ana).toHaveURL(new RegExp(`agent=${scout}`, "u"));
  await ana.reload();
  await expect(ana.getByText("Agent: Scout")).toBeVisible();
  await expect(ana.getByRole("link", { name: /With Scout/u })).toBeVisible();

  // Its name leaves the issues with it.
  const target = { workspaceId: workspaceIn(workspace), agentId: scout };
  await callApi(mira, api.agents.delete, target, null);
  await expect(ana.getByText("Agent: Unavailable agent")).toBeVisible();
  await expect(ana.getByText("No issues match these filters")).toBeVisible();
});

test("an issue moves to another project on the board while its agent works", async ({
  team: { mira, ana, workspace },
}) => {
  await newAgent(mira, workspace, "Cleo");
  const { id: projectId } = await addProject(mira, workspace, { name: "Mobile" });
  await addProject(mira, workspace, { name: "Web" });
  const path = await addIssue(mira, workspace, {
    title: "Figures for May",
    priority: "high",
    assignment: { projectId, milestoneId: null },
  });
  await mira.goto(path);
  const { release } = await holdAnswer("Work on FOR-1.", {});
  await give(mira, "cle");
  await expect(threads(mira).getByRole("link", { name: /^Cleo Working/u })).toBeVisible();

  await ana.goto(`${workspace}/issues?view=all&group=project&layout=board`);
  const group = (name: string) => ana.getByRole("region", { name, exact: true });
  await group("Mobile").getByRole("listitem").dragTo(group("Web"));
  await expect(group("Web").getByRole("link")).toContainText("Agent Cleo");
  await expect(button(mira, "Project: Web")).toBeVisible();
  await expect(button(mira, "Agent: Cleo")).toBeVisible();

  await button(mira, "Add sub-issue").click();
  const dialog = mira.getByRole("dialog", { name: "New sub-issue of FOR-1" });
  await expect(dialog.getByRole("button", { name: "Priority: High" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Project: Web" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^Agent: /u })).toHaveCount(0);
  await mira.keyboard.type("A part");
  await mira.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await release();
  await expect(button(mira, "Status: In review")).toBeVisible();
  await expect(button(mira, "Project: Web")).toBeVisible();
  await expect(threads(mira).getByRole("link")).toHaveCount(1);

  await mira.getByRole("link", { name: /A part/u }).click();
  await expect(heading(mira, "FOR-2")).toBeVisible();
  await expect(button(mira, "Project: Web")).toBeVisible();
  await expect(button(mira, "Agent: No agent")).toBeVisible();
  await expect(threads(mira)).toHaveCount(0);
});
