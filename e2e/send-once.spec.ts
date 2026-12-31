import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { z } from "zod";
import { api } from "../packages/shared/src/index.ts";
import { linkFor } from "./mail.ts";
import {
  addAgent,
  addIssue,
  addProject,
  callApi,
  choose,
  pickModel,
  test,
  workspaceIn,
} from "./person.ts";
import { add } from "./routines.ts";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const box = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });

/** Presses Enter twice while the window is so busy that both arrive before it can answer the first. */
async function pressTwice(page: Page) {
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
  const { keyboard } = page;
  await Promise.all([
    keyboard.down("Enter"),
    keyboard.up("Enter"),
    keyboard.down("Enter"),
    keyboard.up("Enter"),
  ]);
}

/** How often the window has sent something to an address with this ending. */
function countSent(page: Page) {
  const sent: Array<string> = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") {
      sent.push(new URL(request.url()).pathname);
    }
  });
  return (ending: string) => sent.filter((path) => path.endsWith(ending)).length;
}

test("Enter twice sends one invitation, makes one page and asks AI once", async ({
  solo: { page, workspace },
}) => {
  const sent = countSent(page);
  const email = `${randomUUID()}@example.com`;
  await page.goto(workspace + "/settings/members");
  await button(page, "Invite").click();
  const field = page.getByLabel("Email");
  await field.fill("nobody");
  await field.press("Enter");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  expect(sent("/invitations")).toBe(0);
  await field.fill(email);
  await pressTwice(page);
  await expect(page.getByText(`Invitation sent to ${email}.`)).toBeVisible();
  expect(sent("/invitations")).toBe(1);
  await linkFor(email);

  await page.goto(workspace + "/brain");
  // The page shows as text first. When its editor has loaded, the title takes the focus again.
  await expect(page.getByRole("toolbar", { name: "Formatting" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Home", level: 1 })).toBeFocused();
  await button(page, "New page").first().focus();
  await pressTwice(page);
  await expect(page.getByRole("heading", { name: "Untitled", level: 1 })).toBeVisible();
  expect(sent("/pages")).toBe(1);

  const { id } = await callApi(
    page,
    api.pages.create,
    { workspaceId: workspaceIn(workspace) },
    {
      title: "Launch",
      body: "A very late launch.",
      parentId: null,
      access: { kind: "everyone" },
    },
  );
  await page.goto(`${workspace}/brain/${id}`);
  await box(page, "Text").getByText("A very late launch.").click({ clickCount: 3 });
  await button(page, "Ask AI").click();
  await page.getByLabel("Instruction").fill("Make it shorter");
  await page.keyboard.down("ControlOrMeta");
  await pressTwice(page);
  await page.keyboard.up("ControlOrMeta");
  await expect(page.getByRole("group", { name: "Ask AI" }).getByRole("alert")).toBeVisible();
  expect(sent("/rewrite")).toBe(1);
});

test("Enter twice runs a routine once, without an error", async ({ solo: { page, workspace } }) => {
  const model = await pickModel(page, workspace, "teammate");
  const sent = countSent(page);
  await add(page, await addAgent(page, workspace, "Research", model), [{ name: "Figures" }]);
  await page.getByRole("link", { name: "Figures", exact: true }).first().click();
  await button(page, "Run now").focus();
  await pressTwice(page);
  await expect(page.getByRole("list", { name: "Last runs" })).toContainText("Done");
  expect(sent("/runs")).toBe(1);
});

test("what has an ID from the browser is there once, also when it is sent twice", async ({
  solo: { page, workspace },
}) => {
  await page.goto(await addIssue(page, workspace, { title: "Fix the invoice" }));
  const ids: Array<unknown> = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/comments")) {
      ids.push(z.object({ id: z.string() }).parse(request.postDataJSON()).id);
    }
  });
  await box(page, "Comment").fill("Looks good.");
  await page.keyboard.down("ControlOrMeta");
  await pressTwice(page);
  await page.keyboard.up("ControlOrMeta");
  await expect(box(page, "Comment")).toHaveValue("");
  // However many there were, they are one comment for the server.
  expect(new Set(ids).size).toBe(1);
  await page.reload();
  await expect(page.getByRole("main").getByText("Looks good.", { exact: true })).toHaveCount(1);

  await page.goto(workspace + "/issues");
  await choose(page, "Actions for FOR-1", "Labels…");
  await page.getByRole("option", { name: "Edit labels" }).click();
  await page.getByLabel("New label").fill("Question");
  await pressTwice(page);
  await expect(page.getByLabel("Name of Question")).toHaveCount(1);
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveCount(0);

  const { id } = await addProject(page, workspace, { name: "Billing" });
  await page.goto(`${workspace}/projects/${id}/updates`);
  await button(page, "Write update").click();
  await page.getByRole("combobox", { name: "Health" }).click();
  await page.getByRole("option", { name: "On track" }).click();
  await page.getByLabel("Update", { exact: true }).fill("All is well.");
  await button(page, "Post update").focus();
  await pressTwice(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Updates" }).getByRole("listitem")).toHaveCount(1);
});
