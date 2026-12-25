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

  await page.goto(workspace + "/teammates");
  await expect(page.getByRole("columnheader")).toHaveText(["Name", "Email", "Role or status"]);
  const teammate = new URL(
    (await page.getByRole("link", { name: LONG }).last().getAttribute("href")) ?? "",
    page.url(),
  ).pathname;
  const screens = {
    "/workspaces": "Your workspaces",
    "/workspaces/new": "Create workspace",
    "/installation": "This item is unavailable",
    [workspace + "/welcome"]: "Welcome to " + LONG,
    [workspace + "/inbox"]: "Inbox",
    [workspace + "/settings"]: "Settings",
    [workspace + "/teammates"]: "Teammates",
    [workspace + "/teammates/invite"]: "Invite a teammate",
    [teammate]: LONG,
  };
  for (const [path, title] of Object.entries(screens)) {
    await page.goto(path);
    await expect(heading(page, title)).toBeVisible();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width, path).toBe(320);
  }
});
