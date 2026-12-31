import { expect } from "@playwright/test";
import { delayAnswer, test } from "./person.ts";

test("the editor of a page leaves the focus where someone moved it while it loaded", async ({
  solo: { page, workspace },
}) => {
  const editor = await delayAnswer(page, "GET", "**/assets/page-editor-*.js");
  await page.goto(workspace + "/brain");
  await expect(page.getByRole("heading", { name: "Home", level: 1 })).toBeFocused();
  const newPage = page.getByRole("button", { name: "New page", exact: true }).first();
  await newPage.focus();
  await editor.arrived;
  editor.release();
  await expect(page.getByRole("textbox", { name: "Title" })).toBeVisible();
  await expect(newPage).toBeFocused();
});
