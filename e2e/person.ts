import { randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { expect, test as base } from "@playwright/test";
import type {
  APIRequestContext,
  Browser,
  BrowserContext,
  Locator,
  Page,
  PlaywrightWorkerArgs,
} from "@playwright/test";
import type { z } from "zod";
import { answerIn } from "../apps/api/test/contracts.ts";
import type { AnswerOf, BodyOf } from "../apps/api/test/contracts.ts";
import { api } from "../packages/shared/src/index.ts";
import type {
  Answering,
  CreateCompanyInput,
  CreateContactInput,
  CreateDealInput,
  CreateObjectiveInput,
  CreateProjectInput,
  PickedModel,
  createIssueInput,
} from "../packages/shared/src/index.ts";
import { linkFor } from "./mail.ts";

const ORIGIN = "http://127.0.0.1:" + process.env.E2E_WEB_PORT;
export const MODELS = "http://127.0.0.1:" + process.env.E2E_MODEL_PORT;

interface Person {
  name: string;
  email: string;
  password: string;
  page: Page;
}

/** The address of a page or a request as errors name it. Links in emails carry a long token. */
const withoutQuery = (url: string) => url.replace(ORIGIN, "").replace(/\?.*$/u, "");

/**
 * The browser itself logs each request that was refused or cut off. The journeys cause many of them on
 * purpose, and none is a crash. An answer with 500 or higher is not among them.
 */
const REFUSED_OR_CUT_OFF =
  /^Failed to load resource: (?:net::ERR_|the server responded with a status of 4\d\d )/u;

const allowances = new WeakMap<BrowserContext, Array<string>>();

/** Lets the windows of this person report an error that the test causes on purpose. Its first line ends so. */
export function allowError(page: Page, ending: string) {
  const context = page.context();
  allowances.set(context, [...(allowances.get(context) ?? []), ending]);
}

type Account = Awaited<ReturnType<typeof newAccount>>;

export const test = base.extend<
  {
    closesWindows: undefined;
    /** Mira owns a new workspace. */
    solo: { page: Page; workspace: string };
    /** Ana is a member of it too. */
    team: { mira: Page; ana: Page; workspace: string };
  },
  { accounts: { mira: Account; ana: Account } }
>({
  /**
   * Closes the windows of a test when it ends. They would go on working and slow down the next ones.
   * Fails the test if one of its pages threw an error that nothing caught, or logged one.
   */
  closesWindows: [
    async ({ browser }, provide) => {
      const errors: Array<{ context: BrowserContext; text: string }> = [];
      const listen = (context: BrowserContext) => {
        const report = (page: Page | null, text: string) => {
          const place = page ? withoutQuery(page.url()) : "a page that is gone";
          errors.push({ context, text: `On ${place}: ${text}` });
        };
        context.on("weberror", (event) => {
          const error = event.error();
          report(event.page(), "Uncaught " + (error.stack || String(error)));
        });
        context.on("console", (message) => {
          if (message.type() === "error" && !REFUSED_OR_CUT_OFF.test(message.text())) {
            const text = message.text();
            // Only the browser leaves out what its error is about. Ours come with the lines of code.
            const about = text.startsWith("Failed to load resource")
              ? " at " + withoutQuery(message.location().url)
              : "";
            report(message.page(), text + about);
          }
        });
      };
      browser.on("context", listen);
      await provide(undefined);
      browser.off("context", listen);
      // Read before the windows close, which may break off a request.
      const unexpected = errors.flatMap(({ context, text }) =>
        allowances.get(context)?.some((ending) => text.split("\n", 1)[0]?.endsWith(ending))
          ? []
          : [text],
      );
      await Promise.all(browser.contexts().map((context) => context.close()));
      expect([...new Set(unexpected)], "Errors on the pages of this test").toEqual([]);
    },
    { auto: true },
  ],
  /** Every test of a worker shares these. One that signs out or lists workspaces needs its own. */
  accounts: [
    async ({ playwright }, provide) => {
      await provide({
        mira: await newAccount(playwright, "Mira Klein"),
        ana: await newAccount(playwright, "Ana Rivera"),
      });
    },
    { scope: "worker" },
  ],
  solo: async ({ browser, accounts: { mira } }, provide) => {
    const page = await openWindow(browser, mira);
    const workspaceId = randomUUID();
    const input = { name: "Forma Studio", timeZone: "UTC" };
    await callApi(page, api.workspaces.create, { workspaceId }, input);
    await provide({ page, workspace: "/w/" + workspaceId });
  },
  team: async ({ browser, accounts, solo: { page: mira, workspace } }, provide) => {
    const workspaceId = workspaceIn(workspace);
    const { email } = accounts.ana;
    const ana = await openWindow(browser, accounts.ana);
    await callApi(mira, api.people.invite, { workspaceId }, { email, role: "member" });
    accounts.ana.emails += 1;
    const [, token = ""] = (await linkFor(email, accounts.ana.emails)).split(workspaceId + "/");
    await callApi(ana, api.accounts.acceptInvitation, {}, { workspaceId, token });
    await provide({ mira, ana, workspace });
  },
});

const PASSWORD = "a long enough password";
const newEmail = (name: string) =>
  name.toLowerCase().split(" ", 1)[0] + "." + randomUUID() + "@forma.example";

/** An account that signed up, confirmed its address and signed in without a browser. */
async function newAccount({ request }: PlaywrightWorkerArgs["playwright"], name: string) {
  const context = await request.newContext({
    baseURL: ORIGIN,
    extraHTTPHeaders: { origin: ORIGIN },
    failOnStatusCode: true,
  });
  const email = newEmail(name);
  const data = { name, email, password: PASSWORD };
  await context.post("/api/auth/sign-up/email", { data });
  await context.get("/api/auth/verify-email" + new URL(await linkFor(email)).search);
  await context.post("/api/auth/sign-in/email", { data: { email, password: PASSWORD } });
  const storageState = await context.storageState();
  await context.dispose();
  return { email, emails: 1, storageState };
}

const openWindow = async (browser: Browser, { storageState }: Account) =>
  (await browser.newContext({ storageState })).newPage();

/** A person with their own browser profile and an address no other test uses. */
export async function newPerson(browser: Browser, name: string): Promise<Person> {
  const context = await browser.newContext();
  return {
    name,
    email: newEmail(name),
    password: PASSWORD,
    page: await context.newPage(),
  };
}

export const heading = (page: Page, name: string) =>
  page.getByRole("heading", { level: 1, name, exact: true });

async function confirmEmail(person: Person) {
  const { page, email } = person;
  await page.goto(await linkFor(email));
  await expect(heading(page, "Email confirmed")).toBeVisible();
  await page.getByRole("link", { name: "Sign in" }).click();
  await signIn(person);
}

/** Fills in the sign-up form and stops at the emailed link. */
export async function register({ page, name, email, password }: Person) {
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(heading(page, "Confirm your email")).toBeVisible();
}

export async function signUp(person: Person) {
  await register(person);
  await confirmEmail(person);
  await expect(heading(person.page, "Create workspace")).toBeVisible();
}

export async function signIn({ page, email, password }: Person) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Returns the path of the new workspace, such as /w/<id>. */
export async function createWorkspace(page: Page, name: string) {
  await page.goto("/workspaces/new");
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(/\/w\/[^/]+\/welcome$/u);
  return new URL(page.url()).pathname.replace(/\/[^/]+$/u, "");
}

export async function invite(page: Page, workspace: string, email: string) {
  await page.goto(workspace + "/settings/members");
  await page.getByRole("button", { name: "Invite" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText(`Invitation sent to ${email}.`)).toBeVisible();
}

/** Opens the emailed invitation, creates the invited account and joins. */
export async function joinAsNewAccount({ page, name, password }: Person, link: string) {
  await page.goto(link);
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account and join" }).click();
  await expect(heading(page, "Inbox")).toBeVisible();
}

/** Calls the API with the session of a window, for what a test needs and does not prove. */
export async function callApi<E extends Answering>(
  { request }: { request: APIRequestContext },
  endpoint: E,
  params: Record<string, string>,
  input: BodyOf<E>,
): Promise<AnswerOf<E>> {
  const path = endpoint.path.replaceAll(/:(\w+)/gu, (_, name: string) => params[name] ?? "");
  const answer = await request.fetch(path, {
    method: endpoint.method,
    headers: { origin: ORIGIN },
    data: input,
  });
  expect(answer.status(), path).toBe(200);
  return answerIn(endpoint, await answer.json());
}

/** The ID in the address of a workspace or of anything in it. */
export const workspaceIn = (path: string) => path.split("/")[2] ?? "";

/** Connects the scripted models and makes this one the default. The window belongs to the owner. */
export async function pickModel(
  page: Page,
  workspace: string,
  model: string,
  provider = "Scripted",
) {
  const target = { workspaceId: workspaceIn(workspace), connectionId: randomUUID() };
  const connection = { name: provider, address: MODELS + "/v1", key: null };
  const connected = await callApi(page, api.models.saveConnection, target, connection);
  expect(connected.saved).toBe(true);
  const added = await callApi(page, api.models.add, target, { name: model });
  expect(added.saved).toBe(true);
  const choice = { connectionId: target.connectionId, model };
  await callApi(page, api.models.setDefault, target, choice);
  return choice;
}

/** A private agent of whoever has this window. Returns the path of its page. */
export async function addAgent(
  page: Page,
  workspace: string,
  name: string,
  model: PickedModel | null,
  skillIds: Array<string> = [],
) {
  const target = { workspaceId: workspaceIn(workspace), agentId: randomUUID() };
  await callApi(page, api.agents.create, target, {
    name,
    face: "🛟",
    instructions: "Help.",
    model,
    skillIds,
    access: { kind: "private" },
  });
  return `${workspace}/agents/${target.agentId}`;
}

/**
 * Tells what one test writes from the same words in another. Two groups of four letters, because the
 * scripted researcher looks for the longest word, and takes a whole UUID for the ID of a page.
 */
export const newMark = () => randomUUID().slice(4, 13);

/**
 * Keeps a scripted answer from ending until `release`, like `holdAnswer` in the tests of the API. It is
 * the next one to a request with these words, or with `until` what comes after that part of it. All
 * tests share the scripted models, so the words need a mark of their own.
 */
export async function holdAnswer(words: string, which: { to?: "task"; until?: string }) {
  const address = MODELS + "/holds/" + randomUUID();
  const send = async (method: string, body: object) => {
    const { status } = await fetch(address, { method, body: JSON.stringify(body) });
    expect(status).toBe(200);
  };
  await send("POST", { words, ...which });
  return { release: () => send("DELETE", {}) };
}

/**
 * Lets the next request to this address reach the server and drops the answer. The route stays,
 * because Playwright can fail to report a request that is sent while its last route goes away.
 */
export async function loseAnswer(page: Page, url: string) {
  let isLost = false;
  await page.route(url, async (route) => {
    if (isLost) {
      await route.fallback();
      return;
    }
    isLost = true;
    await route.fetch();
    await route.abort();
  });
}

/**
 * Lets requests of this kind reach the server and keeps their answers until `release`.
 * `delivered` ends when the first is out of our hands, also if the window wants it no more.
 */
export async function delayAnswer(page: Page, method: string, url: string) {
  const signals = new EventEmitter();
  const arrived = once(signals, "arrived");
  const released = once(signals, "released");
  const delivered = once(signals, "delivered");
  let isReleased = false;
  await page.route(url, async (route) => {
    // Whatever comes later may still be on its way when the test ends.
    if (isReleased || route.request().method() !== method) {
      await route.fallback();
      return;
    }
    const response = await route.fetch();
    signals.emit("arrived");
    await released;
    await route.fulfill({ response });
    signals.emit("delivered");
  });
  const release = () => {
    isReleased = true;
    signals.emit("released");
  };
  return { arrived, release, delivered };
}

/** Keeps requests of this kind from the server until `release`. `sent` ends when the first is here. */
export async function holdRequest(page: Page, method: string, url: string) {
  const signals = new EventEmitter();
  const sent = once(signals, "sent");
  const released = once(signals, "released");
  await page.route(url, async (route) => {
    if (route.request().method() === method) {
      signals.emit("sent");
      await released;
    }
    await route.fallback();
  });
  return { sent, release: () => signals.emit("released") };
}

/** Lets nothing of this address load any more, while changes still arrive. */
export const loseReloads = (page: Page, url: string) =>
  page.route(url, (route) =>
    route.request().method() === "GET" ? route.abort() : route.fallback(),
  );

/** Where someone writes to an agent. The link "New message" has the word in its name too. */
export const messageBox = (within: Page | Locator) =>
  within.getByRole("textbox", { name: "Message", exact: true });

/** Chooses a teammate from the list that typing @ opens, and writes to them. */
export async function writeTo(page: Page, name: string, words: string) {
  const box = messageBox(page);
  await box.fill("@" + name.slice(0, 3));
  await page.getByRole("option", { name: new RegExp(name, "u") }).click();
  await expect(box).toHaveValue(`@${name} `);
  await page.keyboard.insertText(words);
}

/** Adds a page at the top level, or below another one, and returns its address. */
export async function addPage(page: Page, title: string, text: string, parent?: string) {
  await page
    .getByRole("button", { name: parent ? `Add a page below ${parent}` : "New page", exact: true })
    .click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Untitled");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("textbox", { name: "Text", exact: true }).fill(text);
  await page.keyboard.press("ControlOrMeta+s");
  await expect(heading(page, title)).toBeVisible();
  await expect(page.getByTitle("Saved", { exact: true })).toBeVisible();
  return new URL(page.url()).pathname;
}

/** Adds an issue as an agent would. Returns the address of it. */
export async function addIssue(
  page: Page,
  workspace: string,
  more: Partial<z.input<typeof createIssueInput>>,
) {
  const { number } = await callApi(
    page,
    api.issues.create,
    { workspaceId: workspaceIn(workspace) },
    {
      id: randomUUID(),
      title: "Fix the invoice",
      body: "",
      status: "todo",
      priority: "none",
      assigneeId: null,
      dueOn: null,
      labelIds: [],
      assignment: null,
      dealId: null,
      companyId: null,
      parent: null,
      ...more,
    },
  );
  return `${workspace}/issues/${number}`;
}

/** Adds a project as an agent would. */
export const addProject = (page: Page, workspace: string, more: Partial<CreateProjectInput> = {}) =>
  callApi(
    page,
    api.projects.create,
    { workspaceId: workspaceIn(workspace) },
    {
      id: randomUUID(),
      name: "Mobile launch",
      summary: null,
      leadId: null,
      status: "backlog",
      startOn: null,
      targetOn: null,
      companyId: null,
      ...more,
    },
  );

/** Adds a company as an agent would. */
export const addCompany = (page: Page, workspace: string, more: Partial<CreateCompanyInput> = {}) =>
  callApi(
    page,
    api.companies.create,
    { workspaceId: workspaceIn(workspace) },
    {
      id: randomUUID(),
      name: "Northstar",
      website: null,
      about: null,
      relationship: "prospect",
      ownerId: null,
      labelIds: [],
      ...more,
    },
  );

/** Adds a contact as an agent would. */
export const addContact = (page: Page, workspace: string, more: Partial<CreateContactInput> = {}) =>
  callApi(
    page,
    api.contacts.create,
    { workspaceId: workspaceIn(workspace) },
    {
      id: randomUUID(),
      name: "Ren Ito",
      emails: [],
      role: null,
      phone: null,
      link: null,
      company: { kind: "none" },
      ownerId: null,
      doNotContact: false,
      ...more,
    },
  );

/** Adds a deal as an agent would, to the first stage unless `stageId` says otherwise. */
export async function addDeal(
  page: Page,
  workspace: string,
  more: Pick<CreateDealInput, "companyId"> & Partial<CreateDealInput>,
) {
  const target = { workspaceId: workspaceIn(workspace) };
  const { stages } = await callApi(page, api.deals.list, target, null);
  return callApi(page, api.deals.create, target, {
    id: randomUUID(),
    name: "Customer portal",
    description: "",
    stageId: stages[0]?.id ?? "",
    ownerId: null,
    once: null,
    monthly: null,
    closesOn: null,
    source: null,
    sentById: null,
    contactIds: [],
    labelIds: [],
    ...more,
  });
}

/** Opens a menu and chooses from it. */
export async function choose(page: Page, menu: string, item: string) {
  await page.getByRole("button", { name: menu, exact: true }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

/** Chooses from the menu of one person in Teammates. */
export async function actOn(page: Page, workspace: string, name: string, item: string) {
  await page.goto(workspace + "/settings/members");
  await choose(page, `Actions for ${name}`, item);
}

/** Goes ahead with what a dialog asks about. */
export const confirm = (page: Page, action: string) =>
  page.getByRole("alertdialog").getByRole("button", { name: action, exact: true }).click();

/** Saves a monthly budget in US dollars on the Models screen. An empty one removes the limit. */
export async function setBudget(page: Page, amount: string, provider = "Scripted") {
  await page.getByRole("button", { name: `Set budget of ${provider}` }).click();
  await page.getByLabel("Monthly budget in US dollars").fill(amount);
  await page.getByRole("button", { name: "Save budget" }).click();
}

/** Adds an objective as an agent would, with the projects that serve it. */
export async function addObjective(
  page: Page,
  workspace: string,
  projectIds: Array<string> = [],
  more: Partial<CreateObjectiveInput> = {},
) {
  const workspaceId = workspaceIn(workspace);
  const objective = await callApi(
    page,
    api.objectives.create,
    { workspaceId },
    {
      id: randomUUID(),
      name: "Ten paying teams",
      summary: null,
      leadId: null,
      status: "in_progress",
      startOn: null,
      targetOn: null,
      ...more,
    },
  );
  for (const projectId of projectIds) {
    await callApi(
      page,
      api.objectives.change,
      { workspaceId, objectiveId: objective.id },
      { property: "project", projectId, isServed: true },
    );
  }
  return objective;
}
