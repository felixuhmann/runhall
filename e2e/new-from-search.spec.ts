import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { heading, test } from "./person.ts";

async function begin(page: Page, kind: string) {
  const search = page.getByPlaceholder(/^Search pages/u);
  // It fades out, and would come back with its words.
  await expect(search).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(search).toBeFocused();
  await page.keyboard.type(`new ${kind}`);
  await page.getByRole("option", { name: `New ${kind}`, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: `New ${kind}`, exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("who begins a contact in the search keeps the company they were writing", async ({
  solo: { page, workspace },
}) => {
  await page.goto(workspace + "/inbox");
  await expect(heading(page, "Inbox")).toBeVisible();
  const company = await begin(page, "company");
  await company.getByLabel("Name").fill("Lumo");
  const contact = await begin(page, "contact");
  await contact.getByLabel("Name").fill("Ana");
  await contact.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Leave without saving" }).click();
  await expect(contact).toHaveCount(0);
  await expect(company.getByLabel("Name")).toHaveValue("Lumo");

  // Escape closes only the dialog in front.
  await begin(page, "deal");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "New deal" })).toHaveCount(0);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(company.getByLabel("Name")).toHaveValue("Lumo");
  await company.getByRole("button", { name: "Create company" }).click();
  await expect(page.getByText("Lumo created")).toBeVisible();
});
