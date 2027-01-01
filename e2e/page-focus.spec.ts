import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { addPage, delayAnswer, heading, test } from "./person.ts";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const textOf = (page: Page) => page.getByRole("textbox", { name: "Text", exact: true });

test("the editor of a page leaves the focus where someone moved it while it loaded", async ({
  solo: { page, workspace },
}) => {
  const editor = await delayAnswer(page, "GET", "**/assets/page-editor-*.js");
  await page.goto(workspace + "/brain");
  await expect(heading(page, "Home")).toBeFocused();
  const newPage = button(page, "New page").first();
  await newPage.focus();
  await editor.arrived;
  editor.release();
  await expect(page.getByRole("textbox", { name: "Title" })).toBeVisible();
  await expect(newPage).toBeFocused();
});

test("the focus goes to the title of the screen if the editor replaces the button it was on", async ({
  solo: { page, workspace },
}) => {
  const editor = await delayAnswer(page, "GET", "**/assets/page-editor-*.js");
  await page.goto(workspace + "/brain");
  await button(page, "More actions").focus();
  await editor.arrived;
  editor.release();
  await expect(page.getByRole("textbox", { name: "Title" })).toBeVisible();
  await expect(heading(page, "Home")).toBeFocused();
});

test("the focus goes to the title of the screen after someone discards their changes", async ({
  team: { mira, ana, workspace },
}) => {
  await mira.goto(workspace + "/brain");
  const plan = await addPage(mira, "Plan", "We launch on May 4.");
  await ana.goto(plan);
  await expect(textOf(ana)).toHaveText("We launch on May 4.");
  await textOf(mira).fill("We launch in June.");
  await mira.keyboard.press("ControlOrMeta+s");
  await expect(mira.getByTitle("Saved", { exact: true })).toBeVisible();
  await textOf(ana).fill("We launch on May 11.");
  await ana.keyboard.press("ControlOrMeta+s");
  await button(ana, "Discard my changes").press("Enter");
  await expect(textOf(ana)).toHaveText("We launch in June.");
  await expect(heading(ana, "Plan")).toBeFocused();
});
