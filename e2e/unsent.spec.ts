import { EventEmitter, once } from "node:events";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import {
  addAgent,
  callApi,
  delayAnswer,
  loseAnswer,
  messageBox,
  pickModel,
  test,
  workspaceIn,
  writeTo,
} from "./person.ts";

/** What stands in the thread, and not in the list beside it. */
const said = (page: Page, words: string) =>
  page.getByRole("main").locator("[data-message-id]").getByText(words, { exact: true });

/** Opens a thread in which the agent has answered once. */
async function inThread(page: Page, workspace: string) {
  const model = await pickModel(page, workspace, "teammate");
  await page.goto(await addAgent(page, workspace, "Helper", model));
  await messageBox(page).fill("Hello. Continue.");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Continued.", { exact: true })).toBeVisible();
}

test("what someone writes while a message is on its way stays below it when that fails", async ({
  solo: { page, workspace },
}) => {
  await inThread(page, workspace);
  const signals = new EventEmitter();
  const arrived = once(signals, "arrived");
  const failed = once(signals, "fail");
  await page.route(
    "**/conversations/*/messages",
    async (route) => {
      signals.emit("arrived");
      await failed;
      await route.abort();
    },
    { times: 1 },
  );
  await messageBox(page).fill("The first line");
  await page.keyboard.press("Enter");
  await arrived;
  await expect(messageBox(page)).toHaveValue("");
  await messageBox(page).fill("The second line");
  signals.emit("fail");
  const both = "The first line\nThe second line";
  await expect(messageBox(page)).toHaveValue(both);
  await page.keyboard.press("Enter");
  await expect(messageBox(page)).toHaveValue("");
  await expect(said(page, both)).toHaveCount(1);
});

test("a message whose answer was lost is said once, also when it is sent again", async ({
  solo: { page, workspace },
}) => {
  await inThread(page, workspace);
  await loseAnswer(page, "**/conversations/*/messages");
  await messageBox(page).fill("Only once. Continue.");
  await page.keyboard.press("Enter");
  // It did arrive, but nobody here can know that.
  await expect(messageBox(page)).toHaveValue("Only once. Continue.");
  await page.keyboard.press("Enter");
  await expect(messageBox(page)).toHaveValue("");
  await expect(page.getByText("Continued.", { exact: true })).toHaveCount(2);
  await page.reload();
  await expect(said(page, "Only once. Continue.")).toHaveCount(1);
});

/** An agent that everyone uses together, so that a message can go to a teammate. */
async function shared(page: Page, workspace: string) {
  const model = await pickModel(page, workspace, "works");
  const target = { workspaceId: workspaceIn(workspace), agentId: crypto.randomUUID() };
  await callApi(page, api.agents.create, target, {
    name: "Desk",
    face: "🛟",
    instructions: "Help.",
    model,
    skillIds: [],
    access: { kind: "public", reads: [], edits: [] },
  });
  await page.goto(`${workspace}/agents/${target.agentId}`);
}

test("a note that does not arrive is still a note when it is sent again", async ({
  team: { mira, workspace },
}) => {
  await shared(mira, workspace);
  await writeTo(mira, "Ana Rivera", "look at this");
  const note = mira.getByText("A note to Ana Rivera. It starts no work.");
  await expect(note).toBeVisible();
  await mira.route("**/conversations/*", (route) => route.abort(), { times: 1 });
  await mira.keyboard.press("Enter");
  await expect(messageBox(mira)).toHaveValue("@Ana Rivera look at this");
  await expect(note).toBeVisible();
  await mira.getByRole("button", { name: "Send" }).click();
  await mira.waitForURL(/\/threads\/[^/]+$/u);
  await expect(
    mira.getByRole("main").getByText("Mira Klein to Ana Rivera · starts no work"),
  ).toBeVisible();
});

test("nothing is sent before the names have loaded, and Escape makes a name plain words", async ({
  team: { mira, workspace },
}) => {
  await shared(mira, workspace);
  const { arrived, release } = await delayAnswer(mira, "GET", "**/mentions");
  await messageBox(mira).pressSequentially("@An");
  await arrived;
  await expect(mira.getByText("Looking up names…")).toBeVisible();
  await mira.keyboard.press("Enter");
  await expect(messageBox(mira)).toHaveValue("@An");
  release();
  const name = mira.getByRole("option", { name: /Ana Rivera/u });
  await expect(name).toBeVisible();
  await mira.keyboard.press("Escape");
  await expect(name).toHaveCount(0);
  // It stays closed while someone goes on with this word.
  await mira.keyboard.type("a");
  await expect(messageBox(mira)).toHaveValue("@Ana");
  await expect(name).toHaveCount(0);
  await messageBox(mira).fill("");
  await mira.keyboard.type("@Ana");
  await expect(name).toBeVisible();
  await mira.keyboard.press("Escape");
  await mira.keyboard.press("Enter");
  await mira.waitForURL(/\/threads\/[^/]+$/u);
  await expect(said(mira, "@Ana")).toBeVisible();
  await expect(mira.getByText("starts no work")).toHaveCount(0);
});
