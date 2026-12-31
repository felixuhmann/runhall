import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import {
  addAgent,
  addIssue,
  callApi,
  choose,
  heading,
  pickModel,
  test,
  workspaceIn,
} from "./person.ts";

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

/** How often the window has sent these words. */
function countSent(page: Page) {
  const sent: Array<string> = [];
  page.on("request", (request) => {
    sent.push(request.postData() ?? "");
  });
  return (words: string) => sent.filter((body) => body.includes(words)).length;
}

test("Enter twice sends once, in a field and with the keys of a text", async ({
  solo: { page, workspace },
}) => {
  const issue = await addIssue(page, workspace, { title: "Fix the invoice" });
  const sent = countSent(page);
  await page.goto(workspace + "/sales/companies");
  await button(page, "New company").first().click();
  await box(page, "Name").fill("Northstar");
  await pressTwice(page);
  await expect(heading(page, "Northstar")).toBeVisible();
  expect(sent("Northstar")).toBe(1);

  await page.goto(issue);
  await box(page, "Comment").fill("Looks good.");
  await page.keyboard.down("ControlOrMeta");
  await pressTwice(page);
  await page.keyboard.up("ControlOrMeta");
  await expect(box(page, "Comment")).toHaveValue("");
  await expect(page.getByRole("main").getByText("Looks good.").first()).toBeVisible();
  expect(sent("Looks good.")).toBe(1);

  const target = { workspaceId: workspaceIn(workspace) };
  await callApi(page, api.labels.create, target, { id: randomUUID(), name: "Idea" });
  await page.goto(workspace + "/issues");
  await choose(page, "Actions for FOR-1", "Labels…");
  await page.getByRole("option", { name: "Edit labels" }).click();
  await page.getByLabel("New label").fill("Question");
  await pressTwice(page);
  await expect(page.getByLabel("Name of Question")).toBeVisible();
  expect(sent("Question")).toBe(1);
  await page.getByLabel("Name of Idea").fill("Defect");
  await pressTwice(page);
  await expect(page.getByLabel("Name of Defect")).toBeVisible();
  expect(sent("Defect")).toBe(1);

  const { id } = await callApi(page, api.pages.create, target, {
    title: "Launch",
    body: "A very late launch.",
    parentId: null,
    access: { kind: "everyone" },
  });
  await page.goto(`${workspace}/brain/${id}`);
  await box(page, "Text").getByText("A very late launch.").click({ clickCount: 3 });
  await button(page, "Ask AI").click();
  await page.getByLabel("Instruction").fill("Make it shorter");
  await page.keyboard.down("ControlOrMeta");
  await pressTwice(page);
  await page.keyboard.up("ControlOrMeta");
  await expect(page.getByRole("group", { name: "Ask AI" }).getByRole("alert")).toBeVisible();
  expect(sent("Make it shorter")).toBe(1);
});

test("Enter twice sends an answer and a message to an agent once", async ({
  solo: { page, workspace },
}) => {
  const model = await pickModel(page, workspace, "teammate");
  await page.goto(await addAgent(page, workspace, "Research", model));
  const sent = countSent(page);
  const input = { questions: [{ question: "Which month?", choices: [] }] };
  await box(page, "Message").fill("Calls: " + JSON.stringify([{ name: "ask_person", input }]));
  await pressTwice(page);
  const card = page.getByRole("group", { name: "Research asks: Which month?" });
  await expect(card).toHaveCount(1);
  expect(sent("Which month?")).toBe(1);
  await card.getByRole("textbox", { name: "Your answer" }).fill("In June");
  await pressTwice(page);
  await expect(card.getByText(/Answered by Mira Klein/u)).toBeVisible();
  expect(sent("In June")).toBe(1);
});

test("a form that was refused or did not arrive can be sent again", async ({
  solo: { page, workspace },
}) => {
  await page.goto(workspace + "/sales/companies");
  await button(page, "New company").first().click();
  const [name, create] = [box(page, "Name"), button(page, "Create company")];
  const sent = countSent(page);
  // The form itself refuses it, so no change ever says that it is on its way.
  await create.click();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await name.fill("Northstar");
  await page.route("**/companies", (route) =>
    route.request().method() === "POST" ? route.abort() : route.fallback(),
  );
  await create.click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  expect(sent("Northstar")).toBe(1);
  await page.unroute("**/companies");
  await create.click();
  await expect(heading(page, "Northstar")).toBeVisible();
  expect(sent("Northstar")).toBe(2);
});
