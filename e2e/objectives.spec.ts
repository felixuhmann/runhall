import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { endpoints } from "../packages/shared/src/index.ts";
import { say, withDesk } from "./desk.ts";
import {
  addObjective,
  addProject,
  callApi,
  choose,
  confirm,
  delayAnswer,
  heading,
  loseAnswer,
  test,
  workspaceIn,
} from "./person.ts";

const dialog = (page: Page) => page.getByRole("dialog");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });
const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const widthOf = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);
const today = () =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(new Date());

async function pick(page: Page, menu: string, item: string) {
  await button(page, menu).click();
  await page.getByRole("menuitemradio", { name: item, exact: true }).click();
}

for (const width of [1280, 390]) {
  test(`an objective stays active when both its projects are completed, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    await addProject(mira, workspace, { name: "Billing v2", status: "in_progress" });
    await addProject(mira, workspace, { name: "Northstar", status: "in_progress" });
    for (const page of [mira, ana]) {
      await page.setViewportSize({ width, height: 820 });
    }
    await mira.goto(`${workspace}/projects/objectives`);
    await expect(mira.getByText("No objectives yet")).toBeVisible();
    await button(mira, "New objective").first().click();
    await expect(dialog(mira)).toContainText("Everyone can see the objective and its new home");
    await expect(button(mira, "Owner: Mira Klein")).toBeVisible();
    await expect(button(mira, "Status: Active")).toBeVisible();
    await dialog(mira).getByLabel("Name").fill("Ten paying teams");
    await loseAnswer(mira, "**/objectives");
    await button(mira, "Create objective").click();
    await expect(dialog(mira).getByRole("alert")).toBeVisible();
    await button(mira, "Create objective").click();
    await expect(heading(mira, "Ten paying teams")).toBeVisible();
    await expect(region(mira, "Progress")).toContainText("No projects to count");

    for (const name of ["Billing v2", "Northstar"]) {
      await button(mira, "Add project").click();
      await dialog(mira).getByRole("combobox", { name: "Add project" }).fill(name.slice(0, 4));
      await expect(dialog(mira).getByRole("option")).toHaveCount(1);
      await mira.keyboard.press("Enter");
      await expect(row(mira, name)).toBeVisible();
    }
    await expect(region(mira, "Progress")).toContainText("0 of 2 projects");
    await expect(region(mira, "Properties")).not.toContainText("Projects");
    await button(mira, "Add project").click();
    await expect(dialog(mira)).toContainText("No more projects to add.");
    await mira.keyboard.press("Escape");

    // Ana completes both, and Mira sees it without a reload.
    await ana.goto(`${workspace}/projects/objectives`);
    await ana.getByRole("link", { name: "Ten paying teams" }).click();
    for (const name of ["Billing v2", "Northstar"]) {
      await region(ana, "Projects").getByRole("link", { name }).click();
      await expect(heading(ana, name)).toBeVisible();
      await pick(ana, "Status: In progress", "Completed");
      await expect(button(ana, "Status: Completed")).toBeVisible();
      await region(ana, "Properties").getByRole("link", { name: "Ten paying teams" }).click();
      await expect(heading(ana, "Ten paying teams")).toBeVisible();
    }
    await expect(region(mira, "Progress")).toContainText("2 of 2 projects");
    await expect(button(mira, "Status: Active")).toBeVisible();
    expect(await widthOf(mira)).toBe(width);
    await mira.goto(`${workspace}/projects/objectives`);
    await expect(mira.getByRole("row")).toHaveCount(2);
    await expect(row(mira, "Ten paying teams")).toContainText("2 of 2 projects");
    await expect(row(mira, "Ten paying teams")).toContainText("Active");
    expect(await widthOf(mira)).toBe(width);
  });

  test(`a project at risk is under At risk and on its objective, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    const billing = await addProject(mira, workspace, {
      name: "Billing v2",
      status: "in_progress",
    });
    const old = await addProject(mira, workspace, { name: "Old shop", status: "completed" });
    const objective = await addObjective(mira, workspace, [billing.id]);
    const workspaceId = workspaceIn(workspace);
    await callApi(
      mira,
      endpoints.postProjectUpdate,
      { workspaceId, projectId: old.id },
      { id: crypto.randomUUID(), health: "off_track", body: "It ended badly." },
    );
    for (const page of [mira, ana]) {
      await page.setViewportSize({ width, height: 820 });
    }
    await ana.goto(`${workspace}/projects?view=at-risk`);
    await expect(ana.getByText("No projects at risk")).toBeVisible();

    await mira.goto(`${workspace}/projects/${billing.id}`);
    await expect(region(mira, "Latest update")).toHaveText("No update yet");
    await button(mira, "Write update").click();
    await expect(dialog(mira)).toContainText("Nobody can change or delete it.");
    await button(mira, "Post update").click();
    await expect(dialog(mira)).toContainText("Choose how it stands.");
    await expect(dialog(mira)).toContainText("Write an update.");
    await dialog(mira).getByRole("combobox", { name: "Health" }).click();
    await mira.getByRole("option", { name: "At risk" }).click();
    const words = `Card payments are not retried yet.\n\nhttps://example.com/${"a".repeat(80)}`;
    await dialog(mira).getByLabel("Update").fill(words);
    // The answer gets lost, and the same words are posted once.
    await loseAnswer(mira, "**/updates");
    await button(mira, "Post update").click();
    await expect(dialog(mira).getByRole("alert")).toHaveText(
      "We could not confirm the post. Post again with the same words, and it is there only once.",
    );
    await button(mira, "Post update").click();
    await expect(dialog(mira)).toHaveCount(0);
    await expect(region(mira, "Latest update")).toContainText("Card payments are not retried yet.");
    expect(await widthOf(mira)).toBe(width);
    await mira.getByRole("link", { name: "All updates" }).click();
    await expect(mira.getByRole("list", { name: "Updates" }).getByRole("listitem")).toHaveCount(1);

    // Ana's open list follows. She sees who said so and when, there and on the objective.
    await expect(row(ana, "Billing v2")).toBeVisible();
    for (const place of ["projects?view=at-risk", `projects/objectives/${objective.id}`]) {
      await ana.goto(`${workspace}/${place}`);
      const shown = row(ana, "Billing v2");
      await expect(shown, place).toContainText("At risk");
      await expect(shown, place).toContainText(`Mira Klein · ${today()}`);
      await expect(row(ana, "Old shop"), place).toHaveCount(0);
      expect(await widthOf(ana), place).toBe(width);
    }
  });
}

test("an update is written with the keyboard, and its words are not lost", async ({
  team: { mira, ana, workspace },
}) => {
  const project = await addProject(mira, workspace, { name: "Billing v2" });
  const target = { workspaceId: workspaceIn(workspace), projectId: project.id };
  await mira.setViewportSize({ width: 390, height: 820 });
  await mira.goto(`${workspace}/projects/${project.id}/updates`);
  await expect(mira.getByText("No update yet")).toBeVisible();
  await button(mira, "Write update").focus();
  await mira.keyboard.press("Enter");
  const health = dialog(mira).getByRole("combobox", { name: "Health" });
  await expect(health).toBeFocused();
  // Without health or words the focus goes to the first that is missing.
  await button(mira, "Post update").press("Enter");
  await expect(health).toBeFocused();
  await mira.keyboard.press("Enter");
  await expect(mira.getByRole("option", { name: "On track" })).toBeFocused();
  await mira.keyboard.press("End");
  await expect(mira.getByRole("option", { name: "Off track" })).toBeFocused();
  await mira.keyboard.press("Enter");
  await expect(health).toContainText("Off track");
  await button(mira, "Post update").press("Enter");
  await expect(dialog(mira).getByLabel("Update")).toBeFocused();
  await mira.keyboard.type("The bank says no.");
  await mira.keyboard.press("Escape");
  await button(mira, "Keep editing").click();

  // Ana puts the project into Trash meanwhile. The words stay until it is back.
  await callApi(ana, endpoints.trashProject, target, null);
  await button(mira, "Post update").click();
  await expect(dialog(mira).getByRole("alert")).toHaveText(
    "Someone moved this project to Trash. Your update was not posted.",
  );
  await expect(dialog(mira).getByLabel("Update")).toHaveValue("The bank says no.");
  await callApi(ana, endpoints.restoreProject, target, null);
  await button(mira, "Post update").press("Enter");
  await expect(dialog(mira)).toHaveCount(0);
  await expect(button(mira, "Write update")).toBeFocused();
  const shown = mira.getByRole("list", { name: "Updates" });
  await expect(shown.getByRole("listitem")).toHaveCount(1);

  // The next one corrects it. Nothing changes or deletes an update.
  await button(mira, "Write update").click();
  await dialog(mira).getByRole("combobox", { name: "Health" }).click();
  await mira.getByRole("option", { name: "On track" }).click();
  await dialog(mira).getByLabel("Update").fill("The bank said yes.");
  await loseAnswer(mira, "**/updates");
  await button(mira, "Post update").click();
  await expect(dialog(mira).getByRole("alert")).toBeVisible();
  // Other words are another update.
  await dialog(mira).getByLabel("Update").fill("The bank said yes on Monday.");
  await button(mira, "Post update").click();
  await expect(shown.getByRole("listitem")).toHaveCount(3);
  await expect(shown.getByRole("listitem").first()).toContainText("The bank said yes on Monday.");
  await expect(shown.getByRole("button")).toHaveCount(0);
});

/** Tries every way out of a dialog whose request is on its way. */
async function staysOpen(page: Page) {
  await page.keyboard.press("Escape");
  await page.mouse.click(4, 4);
  await expect(button(page, "Close")).toHaveCount(0);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(dialog(page)).toBeVisible();
}

test("nothing that is on its way can be left without saving", async ({
  team: { mira, workspace },
}) => {
  const project = await addProject(mira, workspace, { name: "Billing v2" });
  await mira.goto(`${workspace}/projects/${project.id}`);
  await button(mira, "Write update").click();
  await dialog(mira).getByRole("combobox", { name: "Health" }).click();
  await mira.getByRole("option", { name: "On track" }).click();
  await dialog(mira).getByLabel("Update").fill("It goes well.");
  const post = await delayAnswer(mira, "POST", "**/updates");
  await button(mira, "Post update").click();
  await post.arrived;
  await staysOpen(mira);
  await expect(button(mira, "Cancel")).toBeDisabled();
  post.release();
  await expect(dialog(mira)).toHaveCount(0);
  await expect(region(mira, "Latest update")).toContainText("It goes well.");

  await mira.goto(`${workspace}/projects/objectives`);
  await button(mira, "New objective").first().click();
  await dialog(mira).getByLabel("Name").fill("Ten paying teams");
  const objective = await delayAnswer(mira, "POST", "**/objectives");
  await button(mira, "Create objective").click();
  await objective.arrived;
  await staysOpen(mira);
  await expect(button(mira, "Cancel")).toBeDisabled();
  objective.release();
  await expect(heading(mira, "Ten paying teams")).toBeVisible();

  await mira.goto(`${workspace}/issues`);
  await button(mira, "New issue").first().click();
  await dialog(mira).getByLabel("Title").fill("Fix the invoice");
  const issue = await delayAnswer(mira, "POST", "**/issues");
  await button(mira, "Create issue").click();
  await issue.arrived;
  await staysOpen(mira);
  issue.release();
  await expect(dialog(mira)).toHaveCount(0);
  await expect(mira.getByText("FOR-1 created")).toBeVisible();
});

test("the updates load again only when there is a newer one", async ({
  team: { mira, ana, workspace },
}) => {
  const project = await addProject(mira, workspace, { name: "Billing v2" });
  const target = { workspaceId: workspaceIn(workspace), projectId: project.id };
  const post = (body: string) =>
    callApi(mira, endpoints.postProjectUpdate, target, {
      id: crypto.randomUUID(),
      health: "on_track",
      body,
    });
  await post("It goes well.");
  const loads: Array<string> = [];
  ana.on("request", (request) => {
    if (request.url().endsWith("/updates") && request.resourceType() === "fetch") {
      loads.push(request.url());
    }
  });
  await ana.goto(`${workspace}/projects/${project.id}/updates`);
  const shown = ana.getByRole("list", { name: "Updates" }).getByRole("listitem");
  await expect(shown).toHaveCount(1);
  // The project itself asks every five seconds.
  for (const _ of [1, 2]) {
    await ana.waitForResponse((answer) => answer.url().endsWith(`/projects/${project.id}`));
  }
  expect(loads).toHaveLength(1);
  await post("It still does.");
  await expect(shown).toHaveCount(2);
  expect(loads).toHaveLength(2);
});

test("an objective loses a project, goes to Trash and comes back", async ({
  team: { mira, ana, workspace },
}) => {
  const [web, app] = [
    await addProject(mira, workspace, { name: "Web" }),
    await addProject(mira, workspace, { name: "App", status: "canceled" }),
  ];
  const objective = await addObjective(mira, workspace, [web.id, app.id]);
  const address = `${workspace}/projects/objectives/${objective.id}`;
  await ana.goto(address);
  await mira.goto(address);
  await expect(row(mira, "App")).toContainText("Canceled");
  await expect(region(mira, "Progress")).toContainText("0 of 1 project");
  await choose(mira, "Actions for Web", "Remove from objective");
  await confirm(mira, "Remove from objective");
  await expect(row(mira, "Web")).toHaveCount(0);
  await expect(button(mira, "Add project")).toBeFocused();
  await expect(region(mira, "Progress")).toContainText("No projects to count");
  await expect(row(ana, "Web")).toHaveCount(0);

  await choose(mira, "More actions", "Move to Trash");
  await confirm(mira, "Move to Trash");
  await expect(mira.getByText("No objectives yet")).toBeVisible();
  await expect(heading(ana, "Ten paying teams is in Trash")).toBeVisible();
  await mira.getByRole("link", { name: "Trash", exact: true }).click();
  await expect(row(mira, "Ten paying teams")).toContainText("Objective");
  await button(mira, "Restore Ten paying teams").click();
  await expect(mira.getByText("Trash is empty")).toBeVisible();
  await expect(heading(ana, "Ten paying teams")).toBeVisible();
  await expect(row(ana, "App")).toBeVisible();

  await ana.keyboard.press("ControlOrMeta+k");
  await ana.getByRole("combobox", { name: "Search" }).fill("paying");
  await ana
    .getByRole("group", { name: "Objectives" })
    .getByRole("option", { name: "Ten paying teams" })
    .click();
  await expect(heading(ana, "Ten paying teams")).toBeVisible();
});

test("an agent posts an update, and the thread leads to the project and back", async ({
  team: { mira, ana, workspace },
}) => {
  const project = await addProject(mira, workspace, { name: "Billing v2", status: "in_progress" });
  const { path } = await withDesk(mira, workspace);
  await mira.goto(path);
  await say(
    mira,
    [{ name: "read_project", input: { kind: "project", id: project.id } }],
    [
      {
        name: "post_update",
        input: { kind: "project", id: project.id, health: "at_risk", text: "The bank is slow." },
      },
    ],
  );
  await mira
    .getByRole("button", { name: /^Read 1 project and posted an update on 1 project/u })
    .press("Enter");
  const thread = mira.url();
  await mira
    .getByRole("button", { name: "Posted an update on the project “Billing v2”: At risk." })
    .press("Enter");
  await mira.getByRole("link", { name: "Open Billing v2" }).click();
  await expect(region(mira, "Latest update")).toContainText("Desk");
  await expect(region(mira, "Latest update")).toContainText("The bank is slow.");
  await region(mira, "Latest update").getByRole("link", { name: "Open thread" }).click();
  await expect(mira).toHaveURL(thread);
  await ana.goto(`${workspace}/projects?view=at-risk`);
  await expect(row(ana, "Billing v2")).toContainText(`Desk · ${today()}`);
});
