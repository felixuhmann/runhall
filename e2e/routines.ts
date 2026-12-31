import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

/** Every Friday at 16:00. */
export const WEEKLY = {
  on: "time",
  days: { week: ["friday"] },
  times: { at: ["16:00"] },
  timeZone: "Europe/Vienna",
};
export const calls = (list: Array<object>) => `Calls: ${JSON.stringify(list)}`;

/** Asks the agent for these routines, all of them in one message. */
export async function add(
  page: Page,
  path: string,
  routines: Array<{ name: string; instruction?: string; when?: object }>,
) {
  await page.goto(path);
  const list = routines.map(({ name, instruction = "Look.", when = WEEKLY }) => ({
    name: "save_routine",
    input: { name, instruction, when: [when], answersIn: "new_threads" },
  }));
  await page.getByRole("textbox", { name: "Message", exact: true }).fill(calls(list));
  await page.keyboard.press("Enter");
  for (const { name } of routines) {
    await expect(page.getByRole("link", { name, exact: true }).first()).toBeVisible();
  }
}

/** The row of one in a list of routines. */
export const row = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("link", { name, exact: true }) });
export const act = async (page: Page, name: string, action: string) => {
  await page.getByRole("button", { name: `Actions for ${name}` }).click();
  await page.getByRole("menuitem", { name: action }).click();
};
