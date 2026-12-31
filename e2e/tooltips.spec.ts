import { expect } from "@playwright/test";
import { createWorkspace, heading, newPerson, signUp, test } from "./person.ts";

test("a button with only an icon tells its name under the pointer and by keyboard", async ({
  browser,
}) => {
  const mira = await newPerson(browser, "Mira Klein");
  const { page } = mira;
  await signUp(mira);
  const workspace = await createWorkspace(page, "Forma Studio");
  await page.goto(workspace + "/brain");
  await expect(heading(page, "Home")).toBeVisible();
  // One that fades out can stand beside it.
  const tooltip = page.locator("[data-slot=tooltip-content][data-open]");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  // The editor replaces what stands around the text when it has loaded.
  await expect(button("Bold")).toBeVisible();

  await button("New page").hover();
  await expect(tooltip).toHaveText("New page");
  await heading(page, "Home").hover();
  await expect(tooltip).toBeHidden();

  // A button that opens a menu tells it too, and the menu takes its place.
  await button("More actions").focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(button("More actions")).toBeFocused();
  await expect(tooltip).toHaveText("More actions");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(tooltip).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(button("More actions")).toBeFocused();

  // The keys that do the same stand beside the name.
  await button("Bold").hover();
  await expect(tooltip).toHaveText(/^Bold (?:⌘|Ctrl\+?)B$/u);
  await expect(button("Bold")).toHaveAttribute("aria-keyshortcuts", /^(?:Meta|Control)\+B$/u);
});
