import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { heading, test } from "./person.ts";

async function choose(page: Page, kind: string) {
  const search = page.getByPlaceholder(/^Search pages/u);
  // It fades out, and would come back with its words.
  await expect(search).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(search).toBeFocused();
  await page.keyboard.type(`new ${kind}`);
  await page.getByRole("option", { name: `New ${kind}`, exact: true }).click();
}

async function begin(page: Page, kind: string) {
  await choose(page, kind);
  const dialog = page.getByRole("dialog", { name: `New ${kind}`, exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

const nameIn = (form: Locator) => form.getByLabel("Name");

test("who begins another form in the search is asked about the words of the open one", async ({
  solo: { page, workspace },
}) => {
  await page.goto(workspace + "/inbox");
  await expect(heading(page, "Inbox")).toBeVisible();
  const question = page.getByRole("alertdialog", { name: "Leave without saving?" });
  const company = await begin(page, "company");
  await nameIn(company).fill("Lumo");

  await choose(page, "contact");
  await expect(question).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(nameIn(company)).toHaveValue("Lumo");

  // The same kind again is a new form, too.
  await choose(page, "company");
  await question.getByRole("button", { name: "Leave without saving" }).click();
  await expect(nameIn(company)).toHaveValue("");

  // Nothing is written, so nothing asks.
  const contact = await begin(page, "contact");
  await expect(company).toHaveCount(0);
  await nameIn(contact).fill("Ana");
  await contact.getByRole("button", { name: "Create contact" }).click();
  await expect(heading(page, "Ana")).toBeVisible();
  await expect(question).toHaveCount(0);
});
