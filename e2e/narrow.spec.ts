import { expect, test } from "@playwright/test";
import { createWorkspace, heading, invite, newPerson, signUp } from "./person.ts";

const LONG = "W".repeat(80);

test("long names fit a narrow screen, and the table keeps its headings", async ({ browser }) => {
  const mira = await newPerson(browser, LONG);
  const { page } = mira;
  await page.setViewportSize({ width: 320, height: 640 });
  await signUp({ ...mira, email: "mira." + crypto.randomUUID() + "@forma.example" });
  const workspace = await createWorkspace(page, "Team", LONG);
  await invite(
    page,
    workspace,
    "ana." + crypto.randomUUID() + "@" + "forma".repeat(12) + ".example",
  );

  await expect(page.getByRole("columnheader")).toHaveText(["Name", "Email", "Role", "Actions"]);
  await page.goto(workspace + "/brain");
  await expect(heading(page, "Home")).toBeVisible();
  const home = new URL(page.url()).pathname;
  await page.getByRole("button", { name: "Toggle Sidebar" }).first().click();
  await page.getByRole("link", { name: "New page" }).click();
  await page.getByLabel("Title").fill(LONG);
  await page
    .getByLabel("Text")
    .fill(
      ["# " + LONG, "`" + LONG + "`", "| " + LONG + " | " + LONG + " |\n| - | - |"].join("\n\n"),
    );
  await page.getByRole("button", { name: "Save page" }).click();
  await expect(heading(page, LONG)).toBeVisible();
  const written = new URL(page.url()).pathname;
  const screens = {
    "/workspaces": "Your workspaces",
    "/workspaces/new": "Create workspace",
    [workspace + "/welcome"]: "Welcome to " + LONG,
    [workspace + "/inbox"]: "Inbox",
    [workspace + "/settings"]: "General",
    [workspace + "/settings/installation"]: "This item is unavailable",
    [workspace + "/settings/models"]: "Models",
    [workspace + "/settings/members"]: "Teammates",
    [home]: "Home",
    [home + "/edit"]: "Edit page",
    [written]: LONG,
    [written + "/edit"]: "Edit page",
    [written + "/history"]: "History",
    [workspace + "/brain/new"]: "New page",
    [workspace + "/brain/trash"]: "Trash",
  };
  for (const [path, title] of Object.entries(screens)) {
    await page.goto(path);
    await expect(heading(page, title)).toBeVisible();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect.soft(width, path).toBe(320);
  }
});
