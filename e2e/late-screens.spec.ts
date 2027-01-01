import { expect } from "@playwright/test";
import { delayAnswer, heading, test } from "./person.ts";

const FILE = "**/assets/sales-reports-*.js";

test("a screen has its title and the focus while its file loads", async ({
  solo: { page, workspace },
}) => {
  const file = await delayAnswer(page, "GET", FILE);
  await page.goto(workspace + "/sales/reports");
  await file.arrived;
  await expect(heading(page, "Reports")).toBeFocused();
  await expect(page).toHaveTitle("Reports · Forma Studio · Runhall");
  file.release();
  await expect(page.getByText("Nothing to count yet")).toBeVisible();
  await expect(heading(page, "Reports")).toBeFocused();
});

test("a screen whose file did not load opens with another try", async ({
  solo: { page, workspace },
}) => {
  // As after a release, when the file that this window knows is gone.
  await page.route(FILE, (route) => route.fulfill({ status: 404, body: "" }));
  await page.goto(workspace + "/sales/reports");
  await expect(heading(page, "This did not load")).toBeFocused();
  await page.unroute(FILE);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(heading(page, "Reports")).toBeVisible();
  await expect(page.getByText("Nothing to count yet")).toBeVisible();
});

test("a screen whose file did not load is asked for again on the next visit", async ({
  solo: { page, workspace },
}) => {
  await page.route(FILE, (route) => route.fulfill({ status: 404, body: "" }));
  await page.goto(workspace + "/sales/deals");
  const reports = page.getByRole("link", { name: "Reports", exact: true });
  await reports.click();
  await expect(heading(page, "This did not load")).toBeVisible();
  await page.goBack();
  await expect(heading(page, "Deals")).toBeVisible();
  await page.unroute(FILE);
  await reports.click();
  await expect(page.getByText("Nothing to count yet")).toBeVisible();
});
