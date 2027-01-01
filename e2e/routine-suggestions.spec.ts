import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { api } from "../packages/shared/src/index.ts";
import { newAgent } from "./desk.ts";
import { addIssue, callApi, messageBox, test, workspaceIn } from "./person.ts";
import { act, calls, connectMail, row, WEEKLY } from "./routines.ts";

// Its end is what a short row would leave out.
const INSTRUCTION = `List the deals that moved, were won or were lost. ${"Say what changed. ".repeat(20)}Write to nobody else.`;
/** Asks the agent for something, and it suggests these routines beside its answer. */
async function propose(
  page: Page,
  path: string,
  names: Array<string>,
  when: object = WEEKLY,
  more: object = {},
) {
  await page.goto(path);
  await messageBox(page).fill(
    calls(
      names.map((name) => ({
        name: "suggest_routine",
        input: { name, instruction: INSTRUCTION, when: [when], ...more },
      })),
    ),
  );
  await page.keyboard.press("Enter");
  for (const name of names) {
    await expect(card(page, name)).toBeVisible();
  }
}
const card = (page: Page, name: string) =>
  page.getByRole("group", { name: `Cleo suggests a routine: ${name}` });
const group = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const form = (page: Page, name = "Suggested routine") => page.getByRole("dialog", { name });

for (const width of [1440, 390]) {
  test(`an agent suggests routines, and nothing runs before someone adds one, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    test.slow();
    const agentId = await newAgent(mira, workspace, "Cleo", "public", "teammate");
    const path = `${workspace}/agents/${agentId}`;
    for (const page of [mira, ana]) {
      await page.setViewportSize({ width, height: 900 });
    }
    const alsoHear = ["Ana Rivera"];
    await propose(mira, path, ["Deals of the week", "Mail", "Reports"], WEEKLY, { alsoHear });
    const deals = card(mira, "Deals of the week");
    // It says all that it would do, and who gets it.
    await expect(deals).toContainText(INSTRUCTION);
    await expect(deals).toContainText(/Fridays at 16:00.*First run/u);
    await expect(deals).toContainText("Everyone with access to Cleo");
    await expect(mira.getByRole("textbox", { name: "Message", exact: true })).toBeEnabled();

    // Ana finds the same ones on the page, and none of them is a routine yet.
    await ana.goto(`${workspace}/agents/routines`);
    const suggested = group(ana, "Suggested");
    await expect(suggested.getByRole("listitem")).toHaveCount(3);
    await expect(group(ana, "Scheduled")).toHaveCount(0);
    await expect(row(ana, "Mail")).toContainText("Everyone with access to Cleo");
    // The row has no room for all of it, so it only leads to the form.
    await expect(row(ana, "Mail").getByRole("button", { name: "Add" })).toHaveCount(0);
    await row(ana, "Mail").getByRole("button", { name: "Dismiss" }).click();
    await expect(suggested.getByRole("listitem")).toHaveCount(2);
    await expect(card(mira, "Mail")).toContainText("Dismissed by Ana");
    await expect(card(mira, "Mail").getByRole("button")).toHaveCount(0);

    // A click opens the form with all of it, so that she can change it first.
    await row(ana, "Reports").getByRole("link", { name: "Add…" }).click();
    await expect(form(ana).getByLabel("Name")).toHaveValue("Reports");
    await expect(form(ana).getByLabel("Instruction")).toHaveValue(INSTRUCTION);
    await expect(form(ana).getByRole("status")).toContainText("Fridays at 16:00");
    await form(ana).getByLabel("Name").fill("Reports of June");
    await form(ana).getByRole("button", { name: "Add", exact: true }).click();
    await expect(form(ana)).toHaveCount(0);
    await expect(ana).not.toHaveURL(/suggestion=/u);
    await expect(group(ana, "Scheduled")).toContainText("Reports of June");
    await expect(card(mira, "Reports")).toContainText("Added by Ana");

    // Who else would hear of it stands in the form without a click. The card says it too.
    await expect(deals).toContainText("Also hears about it");
    await deals.getByRole("link", { name: "Edit" }).click();
    await expect(form(mira).getByRole("option", { name: /Ana Rivera/u })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await mira.keyboard.press("Escape");
    await deals.getByRole("button", { name: "Add", exact: true }).click();
    await expect(deals).toContainText("Added by you");
    await expect(deals).toBeFocused();
    await deals.getByRole("link", { name: "Open routine" }).click();
    await expect(
      mira.getByRole(width < 1024 ? "dialog" : "complementary", { name: "Routine", exact: true }),
    ).toContainText("Deals of the week");
    await expect(ana.getByRole("region", { name: "Suggested" })).toHaveCount(0);
    await expect(group(ana, "Scheduled").getByRole("listitem")).toHaveCount(2);
  });

  test(`someone begins with an example, at ${width}px`, async ({
    team: { mira, ana, workspace },
  }) => {
    const agentId = await newAgent(mira, workspace, "Cleo", "public", "teammate");
    await connectMail(mira, { workspace, agentId }, []);
    await mira.setViewportSize({ width, height: 900 });
    await mira.goto(`${workspace}/agents/routines`);
    await mira.getByRole("button", { name: "New routine" }).click();
    const fresh = form(mira, "New routine");
    await expect(fresh.getByRole("combobox", { name: "Agent" })).toContainText("Cleo");
    await fresh.getByLabel("Name").fill("My own");
    await fresh.getByRole("button", { name: "Example", exact: true }).click();
    const examples = fresh.getByRole("group", { name: "Examples" });
    await expect(examples.getByRole("button")).toHaveCount(6);
    await examples.getByRole("button", { name: "Morning brief" }).click();
    await expect(fresh.getByLabel("Name")).toHaveValue("Morning brief");
    await expect(fresh.getByLabel("Instruction")).toHaveValue(/at most ten lines/u);
    await expect(fresh.getByRole("status")).toContainText("Weekdays at 07:30");
    // It has mail and no calendar.
    await expect(fresh.getByText("Cleo has no working tools for a calendar.")).toBeVisible();
    await fresh.getByLabel("Name").fill("Brief");
    await examples.getByRole("button", { name: "Important mail" }).click();
    await expect(fresh.getByText("has no working tools for")).toHaveCount(0);
    // Nothing that someone wrote is lost on the way.
    await examples.getByRole("button", { name: "Morning brief" }).click();
    await expect(fresh.getByLabel("Name")).toHaveValue("Brief");
    await fresh.getByRole("button", { name: "Blank", exact: true }).click();
    await expect(fresh.getByLabel("Name")).toHaveValue("My own");
    await fresh.getByRole("button", { name: "Example", exact: true }).click();
    await fresh.getByRole("button", { name: "Save" }).click();
    await expect(mira.getByRole("heading", { name: "Brief", exact: true })).toBeVisible();

    // Ana cannot see the accounts of the agent, so the form does not say that one is missing.
    await ana.goto(`${workspace}/agents/routines`);
    await ana.getByRole("button", { name: "New routine" }).click();
    await form(ana, "New routine").getByRole("button", { name: "Example", exact: true }).click();
    await form(ana, "New routine").getByRole("button", { name: "Important mail" }).click();
    await expect(form(ana, "New routine")).toContainText("This example needs a mail account.");
  });
}

test("the form says all that a tool is asked, and who hears of it, before the rest has loaded", async ({
  team: { mira, workspace },
}) => {
  const agentId = await newAgent(mira, workspace, "Cleo", "public", "teammate");
  await connectMail(mira, { workspace, agentId }, []);
  const place = { workspaceId: workspaceIn(workspace), agentId };
  const [mail] = await callApi(mira, api.routines.listWatchable, place, null);
  const when = { on: "change", tool: mail?.tool, input: { subject: "Invoice" }, every: 30 };
  await propose(mira, `${workspace}/agents/${agentId}`, ["New emails"], when, {
    alsoHear: ["Ana Rivera"],
  });
  for (const path of ["watchable-tools", "mentions*", "people"]) {
    await mira.route(`**/api/workspaces/**/${path}`, (route) => route.abort());
  }
  await mira.reload();
  await card(mira, "New emails").getByRole("link", { name: "Edit" }).click();
  await expect(form(mira)).toContainText(/Also asked: .*Invoice/u);
  await expect(form(mira).getByRole("option", { name: /Ana Rivera/u })).toBeVisible();
});

test("a suggestion for one person is theirs, and Edit in the chat keeps what they write", async ({
  team: { mira, ana, workspace },
}) => {
  const agentId = await newAgent(mira, workspace, "Cleo", "public", "teammate");
  await propose(ana, `${workspace}/agents/${agentId}?for=me`, ["Deals of the week"]);
  const deals = card(ana, "Deals of the week");
  await expect(deals).toContainText("Only me");
  await mira.goto(`${workspace}/agents/routines`);
  await expect(mira.getByText("No routines yet")).toBeVisible();

  await deals.getByRole("link", { name: "Edit" }).click();
  await expect(form(ana).getByLabel("Name")).toHaveValue("Deals of the week");
  // Closing asks only when something was changed.
  await ana.keyboard.press("Escape");
  await expect(form(ana)).toHaveCount(0);
  await deals.getByRole("link", { name: "Edit" }).click();
  await form(ana).getByLabel("Name").fill("Deals");
  await ana.keyboard.press("Escape");
  await ana.getByRole("button", { name: "Keep editing" }).click();
  await form(ana).getByRole("combobox", { name: "Who can use it" }).click();
  await ana.getByRole("option", { name: "Everyone with access to Cleo" }).click();
  // The chat would add it a second time, beside the suggestion.
  await expect(form(ana).getByRole("button", { name: "Create in chat" })).toHaveCount(0);
  await form(ana).getByRole("button", { name: "Add", exact: true }).click();
  await expect(deals).toContainText("Added by you");
  await expect(group(mira, "Scheduled")).toContainText("Deals");
});

test("what someone wrote stays when the suggestion was added meanwhile", async ({
  team: { mira, ana, workspace },
}) => {
  const agentId = await newAgent(mira, workspace, "Cleo", "public", "teammate");
  await propose(mira, `${workspace}/agents/${agentId}`, ["Deals of the week"]);
  const other = await mira.context().newPage();
  await other.goto(`${workspace}/agents/routines`);
  await ana.goto(`${workspace}/agents/routines`);
  for (const page of [other, ana]) {
    await page.getByRole("link", { name: "Deals of the week", exact: true }).click();
    await form(page).getByLabel("Instruction").fill("List only what we won.");
  }
  await card(mira, "Deals of the week").getByRole("button", { name: "Add", exact: true }).click();
  await expect(card(mira, "Deals of the week")).toContainText("Added by you");
  for (const [page, who] of [
    [other, "You"],
    [ana, "Someone else"],
  ] as const) {
    await form(page).getByRole("button", { name: "Add", exact: true }).click();
    await expect(form(page)).toContainText(`${who} added this routine already`);
    await expect(form(page).getByLabel("Instruction")).toHaveValue("List only what we won.");
    await expect(form(page).getByRole("button", { name: "Add", exact: true })).toHaveCount(0);
    await expect(form(page).getByRole("link", { name: "Open the routine" })).toHaveAttribute(
      "href",
      /\/agents\/routines\/[\w-]+$/u,
    );
  }
});

test("what someone wrote stays when the routine of the suggestion is in Trash", async ({
  team: { mira, workspace },
}) => {
  const agentId = await newAgent(mira, workspace, "Cleo", "public", "teammate");
  await propose(mira, `${workspace}/agents/${agentId}`, ["Deals of the week"]);
  const other = await mira.context().newPage();
  await other.goto(`${workspace}/agents/routines`);
  await other.getByRole("link", { name: "Deals of the week", exact: true }).click();
  await form(other).getByLabel("Instruction").fill("List only what we won.");
  const routineId = new URL(other.url()).searchParams.get("suggestion") ?? "";
  await card(mira, "Deals of the week").getByRole("button", { name: "Add", exact: true }).click();
  await expect(card(mira, "Deals of the week")).toContainText("Added by you");
  await callApi(mira, api.routines.trash, { workspaceId: workspaceIn(workspace), routineId }, null);
  await form(other).getByRole("button", { name: "Add", exact: true }).click();
  await expect(form(other)).toContainText("is in Trash now");
  await expect(form(other)).not.toContainText("adds it again");
  await expect(form(other).getByLabel("Instruction")).toHaveValue("List only what we won.");
  await expect(form(other).getByRole("button", { name: "Add", exact: true })).toHaveCount(0);
  await expect(form(other).getByRole("link", { name: "Open Trash" })).toHaveAttribute(
    "href",
    /\/agents\/routines\/trash$/u,
  );
});

test("a suggestion whose time has passed says so and leads to the form", async ({
  team: { mira, workspace },
}) => {
  const agentId = await newAgent(mira, workspace, "Cleo", "public", "teammate");
  const at = `${new Date().getFullYear() + 1}-06-01T09:00`;
  const path = `${workspace}/agents/${agentId}?for=me`;
  await propose(mira, path, ["Look again"], { on: "once", at });
  await expect(card(mira, "Look again")).toContainText("This thread");
  await mira.clock.setFixedTime(new Date(`${new Date().getFullYear() + 1}-06-02T09:00:00Z`));
  await mira.reload();
  await expect(card(mira, "Look again")).toContainText("Give a time after that");
  await expect(
    card(mira, "Look again").getByRole("button", { name: "Add", exact: true }),
  ).toHaveCount(0);
  await card(mira, "Look again").getByRole("link", { name: "Edit" }).click();
  await expect(form(mira).getByText("The thread where Cleo suggested it")).toBeVisible();
  // That thread says where it runs.
  await form(mira).getByRole("button", { name: /^More/u }).click();
  await expect(form(mira).getByText("Where the thread runs in which it answers")).toBeVisible();
  await expect(form(mira).getByRole("combobox", { name: "Where it runs" })).toHaveCount(0);

  // Without the agents it cannot say whether the agent of the suggestion is still there.
  await mira.route("**/api/workspaces/*/agents", (route) => route.abort());
  await mira.reload();
  const again = form(mira).getByRole("button", { name: "Try again" });
  await expect(again).toBeVisible();
  await mira.unroute("**/api/workspaces/*/agents");
  await again.click();
  await expect(form(mira).getByText("The thread where Cleo suggested it")).toBeVisible();
});

test("a suggestion that does not load says so and loads again", async ({
  team: { mira, workspace },
}) => {
  const agentId = await newAgent(mira, workspace, "Cleo", "public", "teammate");
  await propose(mira, `${workspace}/agents/${agentId}`, ["Deals of the week"]);
  await expect(mira).toHaveURL(/threads/u);
  const thread = mira.url();
  const all = "**/routine-suggestions**";
  for (const { at, back } of [
    { at: thread, back: card(mira, "Deals of the week") },
    { at: `${workspace}/agents/routines`, back: row(mira, "Deals of the week") },
  ]) {
    await mira.route(all, (route) => route.abort());
    await mira.goto(at);
    await expect(mira.getByRole("alert").filter({ hasText: "did not load" })).toBeVisible();
    await expect(mira.getByText("No routines yet")).toHaveCount(0);
    await mira.unroute(all);
    await mira.getByRole("button", { name: "Try again" }).click();
    await expect(back).toBeVisible();
    await expect(mira.getByRole("alert").filter({ hasText: "did not load" })).toHaveCount(0);
  }
});

test("a thread and an issue become routines from their menus", async ({
  team: { mira, workspace },
}) => {
  const agentId = await newAgent(mira, workspace, "Cleo", "public", "teammate");
  await mira.goto(`${workspace}/agents/${agentId}`);
  await messageBox(mira).fill("Sum up the deals.");
  await mira.keyboard.press("Enter");
  await expect(mira).toHaveURL(/threads/u);
  await act(mira, "this thread", "Make this a routine");
  await expect(messageBox(mira)).toHaveValue(/^Make a routine of what you did in this thread/u);
  await expect(messageBox(mira)).toBeFocused();

  const issue = { title: "Check the backups", body: "Restore one of them." };
  await mira.goto(await addIssue(mira, workspace, issue));
  await mira.getByRole("button", { name: "More actions" }).click();
  await mira.getByRole("menuitem", { name: "Repeat…" }).click();
  const fresh = form(mira, "New routine");
  await expect(fresh.getByLabel("Name")).toHaveValue("Check the backups");
  await expect(fresh.getByLabel("Instruction")).toHaveValue(
    /^Create a new issue like #\d+ “Check the backups”/u,
  );
  await expect(fresh.getByRole("status")).toContainText("Mondays at 09:00");
  await fresh.getByRole("button", { name: "Save" }).click();
  await expect(mira.getByRole("heading", { name: "Check the backups" })).toBeVisible();
});
