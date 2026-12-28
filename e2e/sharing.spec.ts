import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import {
  addAgent,
  callApi,
  choose,
  holdAnswer,
  loseAnswer,
  newMark,
  pickModel,
  test,
  workspaceIn,
} from "./person.ts";

const ITEM = "Share with workspace…";
const dialog = (page: Page) => page.getByRole("dialog", { name: "Share with workspace" });
const share = (page: Page) =>
  dialog(page).getByRole("button", { name: "Share with workspace", exact: true });
const rows = (page: Page) =>
  dialog(page).getByRole("list", { name: "Messages" }).getByRole("listitem");

/** A private agent Desk of whoever has the window, and two for everyone. Office has no model. */
async function agents(page: Page, workspace: string) {
  const model = await pickModel(page, workspace, "obeys");
  for (const name of ["Helpdesk", "Office"]) {
    const target = { workspaceId: workspaceIn(workspace), agentId: crypto.randomUUID() };
    await callApi(page, endpoints.createAgent, target, {
      name,
      face: "🛟",
      instructions: "Say “Done.”",
      model: name === "Office" ? null : model,
      skillIds: [],
      access: { kind: "public", reads: [], edits: [] },
    });
  }
  return addAgent(page, workspace, "Desk", model);
}

async function ask(page: Page, question: string) {
  await page.getByLabel("Message").fill(question);
  await page.getByRole("button", { name: "Send" }).click();
}

async function pickAgent(page: Page, name = "Helpdesk") {
  await dialog(page).getByRole("combobox", { name: "Agent" }).click();
  await page.getByRole("option", { name }).click();
}

test("a finished Only me thread is shared as one copy, without what was left out", async ({
  team: { mira, ana, workspace },
}) => {
  const words = `Who gets paid ${newMark()}?`;
  await mira.goto(await agents(mira, workspace));
  const held = await holdAnswer(words, {});
  const picker = mira.waitForEvent("filechooser");
  await mira.getByRole("button", { name: "Add files" }).click();
  await (
    await picker
  ).setFiles([
    { name: "budget.csv", mimeType: "text/csv", buffer: Buffer.from("March,900") },
    { name: "salaries.csv", mimeType: "text/csv", buffer: Buffer.from("Ana,1") },
  ]);
  await expect(mira.getByRole("list", { name: "Files" })).toContainText(/9 bytes.*5 bytes/u);
  await ask(mira, words);
  await mira.waitForURL(/\/threads\//u);
  const source = mira.url();

  // Nothing is shared while it works.
  await mira.getByRole("button", { name: "Actions for this thread" }).click();
  await expect(mira.getByRole("menuitem", { name: "Rename" })).toBeVisible();
  await expect(mira.getByRole("menuitem", { name: ITEM })).toHaveCount(0);
  await mira.keyboard.press("Escape");
  await held.release();
  await expect(mira.getByText("Nothing to say.")).toBeVisible();
  await ask(mira, "What does Ana earn?");
  await expect(mira.getByText("Nothing to say.")).toHaveCount(2);

  await choose(mira, "Actions for this thread", ITEM);
  await expect(share(mira)).toBeDisabled();
  await pickAgent(mira);
  await expect(dialog(mira)).toContainText("into a new Shared thread in Forma Studio");
  await expect(dialog(mira)).toContainText("Everyone who can use Helpdesk: Ana Rivera and Mira");
  await rows(mira).nth(2).getByRole("checkbox").click();
  await expect(dialog(mira).getByRole("status")).toHaveText("3 of 4 messages");
  await rows(mira)
    .first()
    .getByRole("checkbox", { name: /budget\.csv/u })
    .click();

  // It arrives, but its answer does not. Pressing again finds the same copy.
  await loseAnswer(mira, "**/share");
  await share(mira).click();
  await expect(dialog(mira).getByRole("alert")).toContainText("it may be shared already");
  await share(mira).click();
  await expect(dialog(mira)).toBeHidden();
  await expect(mira).not.toHaveURL(source);
  const threads = mira.getByRole("navigation", { name: "Threads" });
  await expect(threads.getByRole("link", { name: words })).toHaveCount(1);

  await ana.goto(mira.url());
  const history = ana.getByRole("region", { name: "History" });
  await expect(history).toContainText("Shared by Mira Klein from a private thread");
  await expect(history.locator("ol > li")).toHaveText([
    new RegExp(`Mira Klein.*${words.replace("?", String.raw`\?`)}.*budget\\.csv`, "u"),
    /Desk.*Nothing to say\./u,
    /Desk.*Nothing to say\./u,
  ]);
  await expect(ana.getByText("salaries.csv")).toHaveCount(0);
  await expect(ana.getByText("What does Ana earn?")).toHaveCount(0);

  // She goes on there. What was said before stays where it was.
  await ask(ana, "And in June?");
  await expect(ana.getByRole("region", { name: "Answer" })).toContainText("Done.");
  await ana.getByRole("button", { name: "Actions for this thread" }).click();
  await expect(ana.getByRole("menuitem", { name: "Rename" })).toBeVisible();
  await expect(ana.getByRole("menuitem", { name: ITEM })).toHaveCount(0);
  await ana.goto(source);
  await expect(ana.getByText("This item is unavailable")).toBeVisible();
  await mira.goto(source);
  await expect(mira.getByText("What does Ana earn?").last()).toBeVisible();
  await expect(mira.getByText("And in June?")).toHaveCount(0);
});

test("a page that closes while someone looks takes its message out until they decide again", async ({
  solo: { page, workspace },
}) => {
  const target = { workspaceId: workspaceIn(workspace) };
  const { id: pageId } = await callApi(page, endpoints.createPage, target, {
    title: "Pay bands",
    body: "",
    parentId: null,
    access: { kind: "everyone" },
  });
  await page.goto(await agents(page, workspace));
  await ask(page, "What is new?");
  await expect(page.getByText("Nothing to say.")).toBeVisible();
  await ask(page, `Read [Pay bands](page:${pageId}).`);
  await expect(page.getByText("Nothing to say.")).toHaveCount(2);
  await choose(page, "Actions for this thread", ITEM);
  await pickAgent(page);
  await expect(rows(page).nth(2)).toContainText("Pay bands");

  await callApi(
    page,
    endpoints.setPageAccess,
    { ...target, pageId },
    { base: { kind: "everyone" }, access: { kind: "selected", readerIds: [], roleIds: [] } },
  );
  await share(page).click();
  await expect(dialog(page).getByRole("alert")).toContainText("Something here changed");
  await expect(dialog(page).getByRole("status")).toHaveText("3 of 4 messages");
  await expect(rows(page).nth(2)).toContainText("New or changed");
  await expect(rows(page).nth(2)).not.toContainText("Pay bands");
  await rows(page).nth(2).getByRole("checkbox").click();
  await share(page).click();
  const history = page.getByRole("region", { name: "History" });
  await expect(history).toContainText("Read (link removed).");
  await expect(history).not.toContainText("Pay bands");
});

test("what reads otherwise with another agent stays out until someone looks", async ({
  solo: { page, workspace },
}) => {
  const target = { workspaceId: workspaceIn(workspace) };
  const { id: pageId } = await callApi(page, endpoints.createPage, target, {
    title: "Pay bands",
    body: "",
    parentId: null,
    access: { kind: "everyone" },
  });
  await page.goto(await agents(page, workspace));
  await ask(page, `Read [Pay bands](page:${pageId}).`);
  await expect(page.getByText("Nothing to say.")).toBeVisible();
  await choose(page, "Actions for this thread", ITEM);
  await pickAgent(page);
  await expect(rows(page).first()).toContainText("Pay bands");
  await callApi(
    page,
    endpoints.setPageAccess,
    { ...target, pageId },
    { base: { kind: "everyone" }, access: { kind: "selected", readerIds: [], roleIds: [] } },
  );
  await pickAgent(page, "Office");
  await expect(rows(page).first()).toContainText("Read (link removed).");
  await expect(rows(page).first()).toContainText("New or changed");
  await expect(rows(page).first().getByRole("checkbox")).not.toBeChecked();
  await expect(dialog(page).getByRole("status")).toHaveText("1 of 2 messages");
});

test("the dialog and the copy say what is true of a renamed agent without a model", async ({
  solo: { page, workspace },
}) => {
  await page.goto(await agents(page, workspace));
  await ask(page, "What is new?");
  await expect(page.getByText("Nothing to say.")).toBeVisible();
  await choose(page, "Actions for this thread", ITEM);
  await pickAgent(page, "Office");
  await expect(dialog(page)).toContainText("Everyone who can use Office");
  const target = { workspaceId: workspaceIn(workspace) };
  const listed = await callApi(page, endpoints.agents, target, null);
  const office = listed.find(({ name }) => name === "Office");
  // The list of agents stays as old as it was when the dialog opened.
  await page.route("**/agents", (route) => route.fulfill({ json: listed }));
  await callApi(
    page,
    endpoints.saveAgent,
    { ...target, agentId: office?.id ?? "" },
    {
      name: "Reception",
      face: "🛟",
      instructions: "Say “Done.”",
      model: null,
      skillIds: [],
      base: { version: 1, name: "Office", face: "🛟" },
    },
  );
  await share(page).click();
  await expect(dialog(page)).toContainText("Everyone who can use Reception");
  await expect(dialog(page).getByRole("combobox", { name: "Agent" })).toContainText("Reception");
  await share(page).click();
  await expect(page.getByRole("region", { name: "History" })).toBeVisible();
  await expect(page.getByText("This thread has no model. Pick one to go on.")).toBeVisible();
});

test("three hundred messages leave the buttons in view on a phone, and none is cut without a sign", async ({
  solo: { page, workspace },
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(await agents(page, workspace));
  await ask(page, "What is new?");
  await expect(page.getByText("Nothing to say.")).toBeVisible();
  await page.route("**/share/preview", async (route) => {
    const response = await route.fetch();
    const preview = endpoints.sharePreview.output.parse(await response.json());
    const messages = Array.from({ length: 300 }, (_, position) => ({
      ...preview.messages[position % 2],
      ...(position === 0 && { text: "WWWWWWWWW ".repeat(11).trim() }),
      ...(position === 2 && { text: "Another word ".repeat(40).trim() }),
      ...(position === 4 && {
        text: "",
        files: [{ id: crypto.randomUUID(), name: "plan.txt", size: 3 }],
      }),
      position,
    }));
    await route.fulfill({ response, json: { ...preview, messages } });
  });
  await choose(page, "Actions for this thread", ITEM);
  await pickAgent(page);
  // A message with nothing but a file goes along once that file is chosen.
  await expect(dialog(page).getByRole("status")).toHaveText("299 of 300 messages");
  await dialog(page)
    .getByRole("checkbox", { name: /plan\.txt/u })
    .click();
  await expect(dialog(page).getByRole("status")).toHaveText("300 of 300 messages");
  const isCut = (index: number) =>
    rows(page)
      .nth(index)
      .getByRole("paragraph")
      .first()
      .evaluate((text) => text.scrollHeight > text.clientHeight);
  expect(await isCut(0)).toBe(false);
  await expect(rows(page).first().getByRole("button")).toHaveCount(0);
  expect(await isCut(2)).toBe(true);
  await expect(rows(page).nth(2).getByRole("button", { name: "Show all" })).toBeVisible();
  await rows(page).last().scrollIntoViewIfNeeded();
  await expect(rows(page).last()).toBeInViewport();
  await expect(share(page)).toBeInViewport({ ratio: 1 });
  await expect(dialog(page).getByRole("button", { name: "Cancel" })).toBeInViewport({ ratio: 1 });
  await rows(page).last().getByRole("checkbox").click();
  await expect(dialog(page).getByRole("status")).toHaveText("299 of 300 messages");
});
