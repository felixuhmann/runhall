import { expect } from "@playwright/test";
import { api, endpoints } from "../packages/shared/src/index.ts";
import {
  addCompany,
  addContact,
  addDeal,
  addIssue,
  addPage,
  addProject,
  callApi,
  createWorkspace,
  heading,
  invite,
  newPerson,
  signUp,
  test,
  workspaceIn,
} from "./person.ts";

const LONG = "W".repeat(80);

test("long names fit a narrow screen, and the table keeps its headings", async ({ browser }) => {
  const mira = await newPerson(browser, LONG);
  const { page } = mira;
  await page.setViewportSize({ width: 320, height: 640 });
  await signUp({ ...mira, email: "mira." + crypto.randomUUID() + "@forma.example" });
  const workspace = await createWorkspace(page, LONG);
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
  const written = await addPage(
    page,
    LONG,
    ["# " + LONG, "`" + LONG + "`", "| " + LONG + " | " + LONG + " |\n| - | - |"].join("\n\n"),
  );
  const agent = { workspaceId: workspaceIn(workspace), agentId: crypto.randomUUID() };
  await callApi(page, endpoints.createAgent, agent, {
    name: LONG.slice(40),
    face: "🧮",
    instructions: LONG,
    model: null,
    skillIds: [],
    access: { kind: "public", reads: [], edits: [] },
  });
  const skills = workspace + "/connections/skills";
  const { id: skillId } = await callApi(
    page,
    endpoints.createSkill,
    { workspaceId: workspaceIn(workspace), skillId: crypto.randomUUID() },
    {
      name: "w".repeat(64),
      description: LONG,
      body: LONG,
      audience: { kind: "team" },
      files: [{ path: LONG + ".md", content: "", isExecutable: false }],
    },
  );
  await callApi(
    page,
    api.issues.create,
    { workspaceId: workspaceIn(workspace) },
    {
      id: crypto.randomUUID(),
      title: LONG,
      body: LONG,
      status: "in_progress",
      priority: "urgent",
      assigneeId: null,
      dueOn: "2031-03-05",
      parent: null,
      labelIds: [],
      assignment: null,
      dealId: null,
      companyId: null,
    },
  );
  const project = await addProject(page, workspace, {
    name: LONG,
    summary: LONG,
    targetOn: "2031-03-05",
  });
  const target = { workspaceId: workspaceIn(workspace), projectId: project.id };
  await callApi(page, endpoints.changeProject, target, {
    property: "milestone",
    id: crypto.randomUUID(),
    from: null,
    to: { name: LONG, dueOn: "2031-03-05" },
  });
  await callApi(page, endpoints.changeProject, target, {
    property: "link",
    to: { kind: "web", url: "https://example.com/" + LONG, title: LONG },
  });
  const company = await addCompany(page, workspace, {
    name: LONG,
    website: "https://example.com/" + LONG,
    about: LONG,
  });
  const contact = await addContact(page, workspace, {
    name: LONG,
    emails: ["w".repeat(60) + "@example.com"],
    role: LONG,
    phone: "+49 40 1234567890123456789",
    link: "https://example.com/" + LONG,
    company: { kind: "known", id: company.id },
  });
  const deal = await addDeal(page, workspace, {
    name: LONG,
    description: LONG,
    companyId: company.id,
    once: 99_999_999_999,
    monthly: 99_999_999_999,
    contactIds: [contact.id],
    sentById: contact.id,
  });
  await addIssue(page, workspace, { title: LONG, dealId: deal.id, dueOn: "2031-03-05" });
  await addDeal(page, workspace, { name: LONG, companyId: company.id });
  const { id: goneId } = await addContact(page, workspace, { name: LONG });
  await callApi(
    page,
    endpoints.trashContact,
    { workspaceId: workspaceIn(workspace), contactId: goneId },
    null,
  );
  const { id: requestId } = await callApi(
    page,
    endpoints.requestDevice,
    {},
    {
      name: LONG.slice(0, 60),
      platform: "macos",
      keyHash: "0".repeat(64),
      folder: "~/.runhall/devices",
    },
  );
  const screens = {
    "/workspaces": "Your workspaces",
    "/workspaces/new": "Create workspace",
    [workspace + "/welcome"]: "Welcome to " + LONG,
    [workspace + "/inbox"]: "Inbox",
    [workspace + "/issues"]: "Active",
    [workspace + "/issues/1"]: "WWW-1",
    [workspace + "/issues?view=trash"]: "Trash",
    [workspace + "/projects"]: "Projects",
    [`${workspace}/projects/${project.id}`]: LONG,
    [`${workspace}/projects/${project.id}/issues`]: LONG,
    [workspace + "/projects?view=trash"]: "Trash",
    [workspace + "/sales/companies"]: "Companies",
    [`${workspace}/sales/companies/${company.id}`]: LONG,
    [`${workspace}/sales/companies/${company.id}/deals`]: LONG,
    [`${workspace}/sales/companies/${company.id}/contacts`]: LONG,
    [workspace + "/sales/deals"]: "Deals",
    [workspace + "/sales/deals?layout=table"]: "Deals",
    [`${workspace}/sales/deals/${deal.id}`]: LONG,
    [workspace + "/sales/follow-ups?view=all&group=due"]: "Follow-ups",
    [workspace + "/sales/contacts"]: "Contacts",
    [`${workspace}/sales/contacts/${contact.id}`]: LONG,
    [workspace + "/sales/trash"]: "Trash",
    [workspace + "/settings"]: "General",
    [workspace + "/settings/installation"]: "This item is unavailable",
    [workspace + "/settings/models"]: "Models",
    [workspace + "/settings/members"]: "Teammates",
    [workspace + "/settings/roles"]: "Roles",
    [workspace + "/settings/spending"]: "Spending",
    [workspace + "/settings/sales"]: "Sales",
    [workspace + "/settings/usage"]: "Your usage",
    [workspace + "/settings/devices"]: "Your devices",
    [`/connect/${requestId}`]: "Connect a computer",
    [home]: "Home",
    [written]: LONG,
    [written + "/history"]: "History",
    [workspace + "/brain/trash"]: "Trash",
    [workspace + "/agents"]: "All agents",
    [`${workspace}/agents/${agent.agentId}/note`]: `What ${LONG.slice(40)} knows about you`,
    [skills]: "Skills",
    [skills + "/new"]: "Add skill",
    [skills + "/new/write"]: "Add skill",
    [`${skills}/${skillId}`]: "w".repeat(64),
    [`${skills}/${skillId}/agents`]: "w".repeat(64),
    [`${skills}/${skillId}/versions`]: "w".repeat(64),
  };
  for (const [path, title] of Object.entries(screens)) {
    await page.goto(path);
    await expect(heading(page, title)).toBeVisible();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect.soft(width, path).toBe(320);
  }
  // The ways to the deals beside it come once the list is there, and must not take the room of the name.
  await page.goto(`${workspace}/sales/deals/${deal.id}`);
  await expect(page.getByText(/^\d+ of 2$/u)).toBeAttached();
  await expect(heading(page, LONG)).toBeVisible();
});
