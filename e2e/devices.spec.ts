import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { expect } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";
import { z } from "zod";
import { api } from "../packages/shared/src/index.ts";
import type { PlanPeriod, PlanUsage } from "../packages/shared/src/index.ts";
import { databaseUrl, runSql } from "../scripts/fresh-database.mjs";
import { linkFor } from "./mail.ts";
import {
  MODELS,
  test as base,
  callApi,
  choose,
  confirm,
  createWorkspace,
  delayAnswer,
  heading,
  invite,
  joinAsNewAccount,
  newPerson,
  pickModel,
  signUp,
  workspaceIn,
  messageBox,
} from "./person.ts";

interface Computer {
  link: string;
  code: string;
  /** What the runner said so far. */
  said: () => string;
  /** The exit code. */
  ended: Promise<unknown>;
  devices: () => Promise<Array<string>>;
  /** Runs another command there and waits for the link that it prints. */
  open: (command: string) => Promise<{ link: string; said: () => string }>;
  /** It loses its power, and later starts its runner again. One of the tests can get another last argument. */
  away: () => Promise<void>;
  back: (last?: string) => Promise<void>;
  /** The folder of the runner. */
  data: string;
}

/** What the model of Claude Code answers, one after the other. */
type Script = Array<{ text?: string; calls?: Array<[tool: string, input: object]> }>;

const environment = z.record(z.string(), z.string());

type Connect = (
  command: string,
  name: string,
  script?: Script,
  options?: Array<string>,
) => Promise<Computer>;

const test = base.extend<{ connect: Connect }>({
  /**
   * Runs the command as a person would, on a computer with nothing on it but Claude Code. That asks a
   * stand-in for its model.
   */
  // oxlint-disable-next-line no-empty-pattern -- Playwright reads what a fixture needs from here.
  connect: async ({}, provide) => {
    const home = await mkdtemp(resolve(tmpdir(), "runhall-test-"));
    const stops: Array<() => void> = [];
    await provide(async (command, name, script = [], options = []) => {
      const data = resolve(home, name);
      const standIn = spawn(
        // fallow-ignore-next-line boundary-violation -- A program of its own, like the other stand-ins.
        "node",
        ["apps/runner/test/claude-home.ts", home, JSON.stringify(script)],
        { stdio: ["ignore", "pipe", "inherit"] },
      );
      stops.push(() => {
        standIn.kill();
      });
      const [printed] = z.tuple([z.instanceof(Buffer)]).parse(await once(standIn.stdout, "data"));
      const env = {
        ...environment.parse(JSON.parse(printed.toString())),
        HOME: home,
        RUNHALL_HOME: data,
        // It opens no browser of the person at this computer.
        SSH_CONNECTION: "1",
        npm_config_cache: resolve(home, "cache"),
        npm_config_update_notifier: "false",
      };
      const start = (program: string, args: Array<string>) => {
        // A group of its own, because npx starts others.
        const child = spawn(program, args, {
          detached: true,
          env,
          stdio: ["ignore", "pipe", "pipe"],
        });
        const ended = once(child, "exit").then(([code]: Array<unknown>) => code);
        const kill = async () => {
          if (child.exitCode === null && child.signalCode === null && child.pid) {
            process.kill(-child.pid, "SIGKILL");
            await ended;
          }
        };
        stops.push(() => void kill());
        let said = "";
        for (const output of [child.stdout, child.stderr]) {
          output.on("data", (text: Buffer) => {
            said += text.toString();
          });
        }
        return { ended, kill, said: () => said };
      };
      const open = async (line: string, ...more: Array<string>) => {
        const [program = "", ...args] = line.split(" ");
        const it = start(program, [...args, ...more]);
        await expect.poll(it.said, { timeout: 60_000 }).toMatch(/Open\s+\S+\s/u);
        const [, link = ""] = /Open\s+(\S+)/u.exec(it.said()) ?? [];
        return { ...it, link };
      };
      const { kill: away, ...runner } = await open(
        command,
        "--foreground",
        "--name",
        name,
        ...options,
      );
      await expect.poll(runner.said).toMatch(/Code\s+\S+/u);
      const [, code = ""] = /Code\s+(\S+)/u.exec(runner.said()) ?? [];
      const devices = () => readdir(resolve(data, "devices"));
      const [program, file = "", , ...rest] = [...command.split(" "), ...options];
      const back = async (last = rest.at(-1) ?? "") => {
        const [id = ""] = await devices();
        const folder = resolve(data, "devices", id);
        // A runner of the tests is a file of this repository, and the other the program in its folder.
        const args =
          program === "node"
            ? [file, "run", folder, ...rest.slice(0, -1), last]
            : [resolve(folder, "runhall.mjs"), "run", folder];
        start("node", args);
      };
      return { ...runner, code, devices, data, open, away, back };
    });
    for (const stop of stops) {
      stop();
    }
    await rm(home, { recursive: true, force: true, maxRetries: 5 });
  },
});

async function commandIn(page: Page, workspace: string) {
  await page.goto(workspace + "/settings/devices");
  return page.getByText(/^npx /u).innerText();
}

const devices = (page: Page) => page.getByRole("list", { name: "Devices" }).getByRole("listitem");

async function enter(page: Page, code: string) {
  await page.getByLabel("Code").fill(code);
  await page.getByRole("button", { name: "Allow", exact: true }).click();
}

async function publicAgent(page: Page, workspace: string) {
  const workspaceId = workspaceIn(workspace);
  const agentId = randomUUID();
  await callApi(
    page,
    api.agents.create,
    { workspaceId, agentId },
    {
      name: "Support",
      face: "🛟",
      instructions: "Help.",
      model: null,
      skillIds: [],
      access: { kind: "public", reads: [], edits: [] },
    },
  );
  return agentId;
}

/** Looks at the card for the offer and allows it. Until then the computer does not have the file. */
async function allowOffer(page: Page, files: () => Promise<Array<string>>) {
  const card = page.getByRole("group", { name: /Write offer\.txt/u });
  await expect(card).toContainText("Nine euros");
  await expect(card).toContainText(/, in ~\/\S+\/devices\/[\w-]+\/threads\/[\w-]+\./u);
  await expect(card).toContainText("Parts are hidden");
  await expect(card).not.toContainText("hunter2000");
  await expect(card.getByRole("button", { name: "Allow once" })).toBeVisible();
  await expect(card.getByRole("button", { name: /this thread|always/iu })).toHaveCount(0);
  await expect(page.getByText("It waits for you.")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 820 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.setViewportSize({ width: 1280, height: 800 });
  expect((await files()).join()).not.toContain("offer.txt");
  await card.getByRole("button", { name: "Allow once" }).click();
  await expect(page.getByText("The offer is written.")).toBeVisible();
  expect((await files()).join()).toContain("offer.txt");
}

test("a computer becomes a device of the person who allowed it, until they disconnect it", async ({
  solo: { page: mira, workspace },
  browser,
  connect,
}) => {
  const sam = await newPerson(browser, "Sam Ortiz");
  const { page } = sam;
  await invite(mira, workspace, sam.email);
  await joinAsNewAccount(sam, await linkFor(sam.email));
  const own = { workspaceId: randomUUID() };
  await callApi(page, api.workspaces.create, own, { name: "Sam alone", timeZone: "UTC" });
  await choose(page, "Sam Ortiz", "Your devices");
  const computer = await connect(await commandIn(page, workspace), "Studio");

  await page.goto(computer.link);
  await expect(page.getByText("Studio (")).toBeVisible();
  await expect(page.getByText(`You are signed in as ${sam.email}.`)).toBeVisible();
  await page.getByLabel("Workspace").click();
  await page.getByRole("option", { name: "Forma Studio" }).click();
  await enter(page, "AAAA-AAAA");
  await expect(page.getByText("You have 4 tries left.")).toBeVisible();
  await enter(page, computer.code.toLowerCase().replace("-", " "));

  await expect(heading(page, "Your devices")).toBeVisible();
  const device = devices(page);
  await expect(device).toContainText("Studio");
  await expect(device).toContainText("Online");
  await expect.poll(computer.said).toContain("Connected to Forma Studio as Sam Ortiz.");
  await expect(computer.devices()).resolves.toHaveLength(1);

  await mira.goto(workspace + "/settings/devices");
  await expect(mira.getByText("Add a device")).toBeVisible();
  await expect(devices(mira)).toHaveCount(0);

  await device.getByRole("button", { name: "Disconnect Studio" }).click();
  await expect(page.getByRole("alertdialog")).toContainText(
    "Work under way on this computer pauses.",
  );
  await confirm(page, "Disconnect");
  await expect(device).toHaveCount(0);
  await expect(computer.ended).resolves.toBe(0);
  await expect(computer.devices()).resolves.toEqual([]);

  await page.goto(computer.link);
  await expect(page.getByText("This request is over")).toBeVisible();
});

test("whoever leaves while a computer is allowed stays where they went", async ({
  browser,
  connect,
}) => {
  // With one workspace, which the page then does not ask about.
  const mira = await newPerson(browser, "Mira Klein");
  const { page } = mira;
  await signUp(mira);
  const workspace = await createWorkspace(page, "Forma Studio");
  const computer = await connect(await commandIn(page, workspace), "Studio");
  await page.goto(computer.link);
  const { arrived, release } = await delayAnswer(page, "POST", "**/api/workspaces/*/devices");
  await enter(page, computer.code);
  await arrived;
  await page.getByRole("banner").getByRole("link").click();
  await page.waitForURL(`${workspace}/inbox`);
  release();
  await expect(page.getByText("Studio is one of your devices now.")).toBeVisible();
  await expect(page.waitForURL(/\/devices$/u, { timeout: 1000 })).rejects.toThrow("Timeout");
});

test("the page to allow a computer notices that someone else has signed in", async ({
  browser,
  connect,
}) => {
  const sam = await newPerson(browser, "Sam Ortiz");
  const { page } = sam;
  await signUp(sam);
  const workspace = await createWorkspace(page, "Forma Studio");
  const computer = await connect(await commandIn(page, workspace), "Studio");
  await page.goto(computer.link);
  await page.getByLabel("Code").fill(computer.code);
  const lea = await newPerson(browser, "Lea Brandt");
  await signUp(lea);
  await page.context().clearCookies();
  await page.context().addCookies(await lea.page.context().cookies());
  await page.getByRole("button", { name: "Allow", exact: true }).click();
  await expect(page.getByText("Another account is signed in now.")).toBeVisible();
  await expect(page.getByText(`You are signed in as ${lea.email}.`)).toBeVisible();
  expect(computer.said()).not.toContain("Connected");
});

test("a computer that nobody allows ends, and keeps nothing", async ({
  solo: { page, workspace },
  connect,
}) => {
  const computer = await connect(await commandIn(page, workspace), "Studio");
  await page.goto(computer.link);
  await page.getByRole("button", { name: "Do not allow" }).click();
  await expect(page.getByText("This request is over")).toBeVisible();
  await expect(computer.ended).resolves.toBe(1);
  expect(computer.said()).toContain("Not connected.");
  await expect(computer.devices()).resolves.toEqual([]);
});

/** A new person with an agent for everyone, and a computer that they have allowed. */
async function withComputer(
  { browser, connect }: { browser: Browser; connect: Connect },
  command: (page: Page, workspace: string) => string | Promise<string>,
  script?: Script,
) {
  const mira = await newPerson(browser, "Mira Klein");
  const { page } = mira;
  await signUp(mira);
  const workspace = await createWorkspace(page, "Forma Studio");
  const agentId = randomUUID();
  await callApi(
    page,
    api.agents.create,
    { workspaceId: workspaceIn(workspace), agentId },
    {
      name: "Support",
      face: "🛟",
      instructions: "Help.",
      model: null,
      skillIds: [],
      access: { kind: "public", reads: [], edits: [] },
    },
  );
  const computer = await connect(await command(page, workspace), "Studio", script);
  await page.goto(computer.link);
  await enter(page, computer.code);
  await expect(devices(page)).toContainText("Online");
  /** Asks in an Only me thread on this model. */
  const ask = async (question: string, model: string) => {
    await page.goto(`${workspace}/agents/${agentId}`);
    await page.getByRole("button", { name: "Who sees this thread: Shared" }).click();
    await page.getByRole("menuitemradio", { name: /^Only me/u }).click();
    await page.getByRole("button", { name: /^(Pick a model$|Model: )/u }).click();
    await page.getByRole("option", { name: model, exact: true }).click();
    await send(page, question);
  };
  return { page, workspace, agentId, computer, ask };
}

async function send(page: Page, words: string) {
  await messageBox(page).fill(words);
  await page.getByRole("button", { name: "Send" }).click();
}

const scriptedOn = (baseURL: string | undefined, models: string) =>
  `node apps/runner/test/main.ts ${baseURL} --url ${MODELS}/v1 --models ${models}`;

/** What stands in the thread itself, and not in the list beside it. */
const waiting = (page: Page) =>
  page
    .getByRole("main")
    .getByRole("paragraph")
    .filter({ hasText: /^Waiting for Studio$/u });

/** Nothing is cut off or scrolls sideways on a phone and on a small window. */
async function fits(page: Page) {
  for (const width of [390, 1024]) {
    await page.setViewportSize({ width, height: 820 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const tables = page.locator("[data-slot=table-container]");
    expect(
      await tables.evaluateAll((all) =>
        all.flatMap((it) => (it.scrollWidth > it.clientWidth ? [it.textContent] : [])),
      ),
    ).toEqual([]);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
}

test("whoever connected a computer sees what comes next, and what stays there", async ({
  browser,
  connect,
  baseURL,
}) => {
  const { page, workspace } = await withComputer({ browser, connect }, () =>
    scriptedOn(baseURL, "steps-2"),
  );
  const main = page.getByRole("main");
  await expect(main.getByText("Next, start an Only me thread.")).toBeVisible();
  await fits(page);
  await main.getByRole("link", { name: "New Only me thread" }).click();
  const audience = page.getByRole("button", { name: /^Who sees this thread/u });
  const model = page.getByRole("button", { name: /^(Pick a model$|Model: )/u });
  const hint = page.getByText("The models of your own computer are only in Only me threads.");
  const offered = page.getByRole("option", { name: "steps-2", exact: true });
  await expect(audience).toHaveAccessibleName("Who sees this thread: Only me");
  await audience.click();
  await page.getByRole("menuitemradio", { name: /^Shared/u }).click();
  await model.click();
  await expect(hint).toBeVisible();
  await expect(offered).toHaveCount(0);
  await page.keyboard.press("Escape");
  await audience.click();
  await page.getByRole("menuitemradio", { name: /^Only me/u }).click();
  await model.click();
  await expect(hint).toHaveCount(0);
  await offered.click();
  await send(page, "Look it up");
  await expect(page.getByRole("region", { name: "Answer" })).toContainText("Done after 2 steps");

  await page.goto(workspace + "/settings/devices");
  await page.getByRole("button", { name: "Disconnect Studio" }).click();
  await expect(page.getByRole("alertdialog")).toContainText(
    /The files of your threads stay there, in ~\/Studio\/devices\/[\w-]+\/threads\./u,
  );
  await fits(page);
});

test("work waits for one's own computer and goes on by itself", async ({
  browser,
  connect,
  baseURL,
}) => {
  const { page, computer, ask } = await withComputer({ browser, connect }, () =>
    scriptedOn(baseURL, "steps-2"),
  );
  await ask("Look it up", "steps-2");
  await expect(page.getByRole("region", { name: "Answer" })).toContainText("Done after 2 steps");

  await computer.away();
  await send(page, "Look again");
  const main = page.getByRole("main");
  await expect(waiting(page)).toBeVisible();
  await expect(
    main.getByText("Work continues automatically when it’s back.", { exact: true }),
  ).toHaveCount(1);
  await expect(main.getByText("Thinking")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
  const row = page.getByRole("navigation", { name: "Threads" }).getByRole("listitem");
  await expect(row).toContainText("Waiting for Studio");
  await send(page, "And hurry");
  await expect(main.getByText("And hurry")).toBeVisible();
  await expect(waiting(page)).toBeVisible();
  await fits(page);

  await computer.back();
  await expect(waiting(page)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Answer" })).toHaveCount(2);
  await expect(row).not.toContainText("Waiting");
});

test("someone chooses their own computer for a routine in its form", async ({
  browser,
  connect,
  baseURL,
}) => {
  const { page, workspace } = await withComputer({ browser, connect }, () =>
    scriptedOn(baseURL, "steps-2"),
  );
  await page.goto(`${workspace}/agents/routines`);
  await page.getByRole("button", { name: "New routine" }).click();
  const added = page.getByRole("dialog", { name: "New routine" });
  await added.getByLabel("Name").fill("Brief");
  await added.getByLabel("Instruction").fill("Look it up");
  await added.getByRole("button", { name: /^More/u }).click();
  await added.getByRole("combobox", { name: "Where it runs" }).click();
  await page.getByRole("option", { name: "Studio" }).click();
  await expect(added.getByRole("combobox", { name: "Model" })).toContainText("steps-2");
  await added.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Brief", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Run now" }).click();
  await expect(page.getByText("Done", { exact: true })).toBeVisible();

  // One that is disconnected meanwhile is an error, and the workspace does not get its work.
  await page.goto(`${workspace}/agents/routines`);
  await page.getByRole("button", { name: "New routine" }).click();
  await added.getByLabel("Name").fill("Too late");
  await added.getByLabel("Instruction").fill("Look it up");
  await added.getByRole("button", { name: /^More/u }).click();
  const chosen = added.getByRole("combobox", { name: "Where it runs" });
  await chosen.click();
  await page.getByRole("option", { name: "Studio" }).click();
  const other = await page.context().newPage();
  await other.goto(`${workspace}/settings/devices`);
  await other.getByRole("button", { name: "Disconnect Studio" }).click();
  await confirm(other, "Disconnect");
  await expect(devices(other)).toHaveCount(0);
  await other.close();
  await added.getByRole("button", { name: "Save" }).click();
  await expect(added.getByText("Your computer does not offer this model now.")).toBeVisible();
  await expect(chosen).not.toContainText("In the workspace");
  await added.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Leave without saving" }).click();
  await expect(added).toHaveCount(0);
  await page.getByRole("link", { name: "Brief", exact: true }).click();
  await page.getByRole("button", { name: "Edit" }).click();
  const edited = page.getByRole("dialog", { name: "Edit routine" });
  const where = edited.getByRole("combobox", { name: "Where it runs" });
  await expect(where).toContainText("On a computer that was disconnected");
  await where.click();
  await page.getByRole("option", { name: "In the workspace" }).click();
  await edited.getByRole("button", { name: "Save" }).click();
  await expect(edited).toHaveCount(0);
  await expect(page.getByText("On a computer that was disconnected")).toHaveCount(0);
});

test("a routine from a thread on one's own computer waits for it, and nobody else sees it", async ({
  browser,
  connect,
  baseURL,
}) => {
  const { page, workspace, agentId, computer, ask } = await withComputer({ browser, connect }, () =>
    scriptedOn(baseURL, "teammate"),
  );
  const times = { days: { week: ["friday"] }, times: { at: ["16:00"] }, timeZone: "UTC" };
  const input = {
    name: "Weekly",
    instruction: "Look at the projects.",
    when: [{ on: "time", ...times }],
  };
  await ask(`Calls: ${JSON.stringify([{ name: "save_routine", input }])}`, "teammate");
  await expect(page.getByText("Created routine")).toBeVisible();
  await page.getByRole("link", { name: "Weekly" }).first().click();
  const routine = page.getByRole("complementary", { name: "Routine" });
  await expect(routine.getByText("Studio", { exact: true })).toBeVisible();

  await computer.away();
  await routine.getByRole("button", { name: "Run now" }).click();
  const run = routine.getByRole("list", { name: "Last runs" }).getByRole("listitem");
  await expect(run).toContainText("Waits for a computer");
  await expect(run).toContainText("Begins once Studio is back");

  const sam = await newPerson(browser, "Sam Ortiz");
  await invite(page, workspace, sam.email);
  await joinAsNewAccount(sam, await linkFor(sam.email));
  await sam.page.goto(`${workspace}/agents/${agentId}`);
  await expect(messageBox(sam.page)).toBeVisible();
  await expect(sam.page.getByText("No threads yet")).toBeVisible();
  const target = { workspaceId: workspaceIn(workspace), agentId };
  await expect(callApi(sam.page, api.routines.listOfAgent, target, null)).resolves.toEqual([]);
  await expect(sam.page.getByRole("region", { name: "Routines" })).toHaveCount(0);

  await computer.back();
  await page.goto(`${workspace}/agents/${agentId}`);
  await page.getByRole("region", { name: "Routines" }).getByRole("link").click();
  await expect(run).toContainText("Done");
});

test("one's own plan shows what its work would cost, its tokens and what is left", async ({
  browser,
  connect,
  baseURL,
}) => {
  const { page, workspace, ask } = await withComputer({ browser, connect }, () =>
    scriptedOn(baseURL, "steps-2,steps-0"),
  );
  const answer = page.getByRole("region", { name: "Answer" });
  const main = page.getByRole("main");
  await choose(page, "Mira Klein", "Your usage");
  await page.getByRole("tab", { name: "Your plans" }).click();
  await expect(page.getByText("Nothing used yet")).toBeVisible();
  await ask("Look it up", "steps-2");
  await expect(answer).toContainText("Done after 2 steps");
  await ask("Say hello", "steps-0");
  await expect(answer).toContainText("Done after 0 steps");

  await choose(page, "Mira Klein", "Your usage");
  await expect(main.getByRole("table", { name: "Agents" })).toContainText("Nothing was used");
  await page.getByRole("tab", { name: "Your plans" }).click();
  await expect(main).toContainText("$1.35What it would cost through the API, not what you pay.");
  await expect(main).toContainText("Without 25 tokens that have no known price");
  const models = main.getByRole("table", { name: "Models" }).getByRole("row");
  await expect(models).toHaveText([/^Name/u, "steps-2$1.3575100%", "steps-0No known price25"]);
  await expect(page.getByRole("application", { name: "Daily cost" })).toBeVisible();
  await fits(page);

  await main.getByRole("button", { name: "Tokens" }).click();
  await main.getByRole("button", { name: "24h" }).click();
  await expect(main).toContainText("100Tokens processed");
  await expect(models.last()).toHaveText("steps-0No known price2525%");
  await expect(main.getByRole("table", { name: "Hours" }).getByRole("row").nth(1)).toContainText(
    /, \d\d:00/u,
  );
  await page.reload();
  await expect(main).toContainText("100Tokens processed");
  await fits(page);

  await main.getByRole("button", { name: "Limits" }).click();
  const left = main.getByRole("list", { name: "What is left" }).getByRole("listitem");
  await expect(left).toHaveText([
    /^Session62% left.*Resets in 2h \d+m, (on \w+ \d+ )?at \d\d:\d\d · Slower than even$/u,
    /^Weekly40% left.*Resets in (5d|4d 23h), on \w+ \d+ at \d\d:\d\d · Faster than even$/u,
  ]);
  await expect(main).toContainText("Read on Studio, ");
  await expect(main.getByRole("button", { name: "24h" })).toHaveCount(0);
  await fits(page);
  const workspaceId = workspaceIn(workspace);
  const usage = (period: PlanPeriod) =>
    callApi(page, api.devices.readPlanUsage, { workspaceId }, { period });
  const readAt = async () => (await usage("7d")).plans[0]?.limits?.readAt;
  const before = await readAt();
  await main.getByRole("button", { name: "Refresh" }).click();
  await expect(main.getByRole("button", { name: "Reading" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Refresh" })).toBeVisible();
  expect(await readAt()).not.toBe(before);

  // Both plans at once make the widest table.
  await page.route("**/plan-usage", async (route) => {
    const { rows, ...rest }: PlanUsage = await (await route.fetch()).json();
    await route.fulfill({
      json: {
        ...rest,
        rows: rows.flatMap((row) => [
          { ...row, harness: "claude", input: 123_400_000, cost: row.cost && 345.67 },
          { ...row, harness: "codex", input: 123_400_000, cost: 345.67 },
        ]),
      },
    });
  });
  for (const [period, name] of [
    ["7d", "Days"],
    ["24h", "Hours"],
  ] as const) {
    for (const view of ["cost", "tokens"]) {
      await page.goto(`${workspace}/settings/usage?tab=plans&view=${view}&period=${period}`);
      await expect(main.getByRole("table", { name })).toContainText("ChatGPT");
      await fits(page);
    }
  }
  await page.unroute("**/plan-usage");

  // The admin sees nothing of it, only that they have no plan here themselves.
  const ana = await newPerson(browser, "Ana Rivera");
  await invite(page, workspace, ana.email);
  await joinAsNewAccount(ana, await linkFor(ana.email));
  const { members } = await callApi(page, api.people.list, { workspaceId }, null);
  const userId = members.find(({ name }) => name === "Ana Rivera")?.userId ?? "";
  await callApi(page, api.people.changeRole, { workspaceId, userId }, { role: "admin" });
  await ana.page.goto(workspace + "/settings/usage?tab=plans&view=tokens");
  await expect(ana.page.getByText("No plan is connected")).toBeVisible();
  await ana.page.getByRole("main").getByRole("link", { name: "Your devices" }).click();
  await expect(heading(ana.page, "Your devices")).toBeVisible();
});

test("each pause of a plan says what to do, and only a choice lets the workspace pay", async ({
  browser,
  connect,
  baseURL,
}) => {
  const { page, workspace, computer, ask } = await withComputer({ browser, connect }, () =>
    scriptedOn(baseURL, "steps-0"),
  );
  const main = page.getByRole("main");
  const go = page.getByRole("button", { name: "Continue", exact: true });
  await ask("Refuse: signed_out", "steps-0");
  await expect(
    main.getByText("Scripted is signed out on Studio. Sign in there, then press Continue.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(go).toBeVisible();
  await send(page, "Refuse: limit");
  await expect(
    main.getByText(
      /^Your Scripted plan is used up\. It resets on 29 Dec at .* Press Continue then\./u,
    ),
  ).toBeVisible();
  await send(page, "Refuse: third_party");
  await expect(main.getByText(/^Scripted says .* Runhall stopped here\./u)).toBeVisible();
  await send(page, "Refuse: extra_usage");
  // Also above the composer, because writing there can cost the same.
  await expect(
    main.getByText(
      /^The last request may have cost money\. .* Try again or a new message goes on with this thread and all its tasks/u,
    ),
  ).toHaveCount(2);
  await expect(go).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await fits(page);

  // Nobody has added a model yet.
  const leave = main.getByRole("button", { name: "Continue on company server" });
  await leave.click();
  const dialog = page.getByRole("dialog", { name: "Continue on company server" });
  const confirmed = dialog.getByRole("button", { name: "Continue on company server" });
  await expect(dialog).toContainText("There is no model yet.");
  await expect(confirmed).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await pickModel(page, workspace, "steps-2");
  await page.reload();

  await messageBox(page).fill("Not sent yet");
  await leave.click();
  await expect(dialog).toContainText("This thread stays Only me. The workspace pays.");
  await expect(dialog).toContainText("Refuse: signed_out");
  // The only one is not chosen by itself.
  await expect(confirmed).toBeDisabled();
  await dialog.getByRole("button", { name: "Pick a model" }).click();
  await expect(page.getByText("Studio · Scripted")).toHaveCount(0);
  await page.getByRole("option", { name: "steps-2" }).click();
  await fits(page);
  const { pathname } = new URL(page.url());
  await confirmed.click();
  await expect(dialog).toHaveCount(0);
  await expect(
    main.getByText("You continued on the company server with steps-2.", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Answer" })).toContainText("Done after 2 steps");
  await expect(messageBox(page)).toHaveValue("Not sent yet");
  expect(new URL(page.url()).pathname).toBe(pathname);

  // The next message can go back to the computer, also while that is away.
  await computer.away();
  await page.reload();
  await page.getByRole("button", { name: /^Model: steps-2/u }).click();
  await page.getByRole("option", { name: /^Studio · Scripted/u }).click();
  await expect(page.getByText("Offline. Work waits until it is back.")).toBeVisible();
  await page.getByRole("option", { name: "steps-0", exact: true }).click();
  await send(page, "Back home");
  // The plan there cost extra before, and nobody has said yet that it may do so again.
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(waiting(page)).toBeVisible();
  await computer.back();
  await expect(page.getByRole("region", { name: "Answer" })).toHaveCount(2);
});

test("a model that is gone when the workspace should pay is not said about the next pick", async ({
  browser,
  connect,
  baseURL,
}) => {
  const { page, workspace, ask } = await withComputer({ browser, connect }, () =>
    scriptedOn(baseURL, "steps-0"),
  );
  await ask("Refuse: limit", "steps-0");
  await pickModel(page, workspace, "steps-1");
  await pickModel(page, workspace, "steps-2");
  await page.reload();
  const name = "Continue on company server";
  await page.getByRole("main").getByRole("button", { name }).click();
  const dialog = page.getByRole("dialog", { name });
  const pick = async (model: string) => {
    await dialog.getByRole("button", { name: "Pick a model" }).click();
    // Each stands in a list of its own, and the search goes over all.
    await page.getByPlaceholder("Search models").fill(model);
    await page.getByRole("option", { name: model }).click();
  };
  await pick("steps-1");
  await page.route("**/conversations/*/company", (route) =>
    route.fulfill({ status: 409, json: { error: "model_removed" } }),
  );
  const { arrived, release, delivered } = await delayAnswer(page, "GET", "**/model-choices");
  await dialog.getByRole("button", { name }).click();
  const refusal = dialog.getByText("This model is not offered now. Pick another one.");
  await expect(refusal).toBeVisible();
  await arrived;
  await pick("steps-2");
  await expect(refusal).toHaveCount(0);
  release();
  await delivered;
  await expect(dialog.getByRole("button", { name: "Model: steps-2" })).toBeVisible();
  await expect(refusal).toHaveCount(0);
  await expect(dialog.getByRole("button", { name })).toBeEnabled();
});

test("what someone allows while the computer is away says when it happens", async ({
  browser,
  connect,
}) => {
  const write: Script[number]["calls"] = [
    ["Write", { file_path: "offer.txt", content: "Nine euros" }],
  ];
  const report = { title: "Report", body: "Costs fell.", readers: "everyone" };
  const { page, workspace, agentId, computer, ask } = await withComputer(
    { browser, connect },
    commandIn,
    [
      { calls: [...write, ["mcp__runhall__write_page", report]] },
      { text: "Both wait for you." },
      { calls: write },
      { text: "Both are done." },
    ],
  );
  await callApi(
    page,
    api.agentTools.set,
    { workspaceId: workspaceIn(workspace), agentId, tool: "write_page" },
    { rule: "ask", base: "on" },
  );
  await ask("Write the offer and a report", "Sonnet");
  await expect(page.getByText("Both wait for you.")).toBeVisible();
  await computer.away();
  const [onMac, inRunhall] = [
    page.getByRole("group", { name: /Write offer\.txt/u }),
    page.getByRole("group", { name: /Report/u }),
  ];
  const later = "It happens when Studio is back.";
  for (const card of [onMac, inRunhall]) {
    await card.getByRole("button", { name: "Allow once" }).click();
    await expect(card).toContainText(later);
  }
  await expect(waiting(page)).toBeVisible();
  for (const card of [onMac, inRunhall]) {
    await expect(card).toContainText(later);
    await expect(card).not.toContainText("Doing it now");
  }
  await fits(page);

  await computer.back();
  await expect(page.getByText("Both are done.")).toBeVisible();
  for (const card of [onMac, inRunhall]) {
    await expect(card).toContainText("Done.");
    await expect(card).not.toContainText(later);
  }
});

/** What `teammate` does with a message. */
const calls = (name: string, input: object) => "Calls: " + JSON.stringify([{ name, input }]);

test("tasks of an agent on one's own computer stay there, wait with it and pause with its plan", async ({
  browser,
  connect,
  baseURL,
}) => {
  const { page, computer, ask } = await withComputer({ browser, connect }, () =>
    scriptedOn(baseURL, "teammate"),
  );
  const questions = [{ question: "Which month?", choices: ["May", "June"] }];
  const tasks = [
    { title: "Figures", task: calls("ask_person", { questions }) },
    { title: "Outline", task: "Refuse: limit" },
  ];
  // The words that make the plan refuse are for the task alone.
  await ask(calls("delegate", { tasks }).replace("Refuse:", String.raw`Refuse\u003a`), "teammate");
  const main = page.getByRole("main");
  const row = (title: string) =>
    main.getByRole("listitem").filter({ has: page.getByRole("button", { name: `Stop ${title}` }) });
  await expect(row("Figures")).toContainText("Waiting for your decision");
  await expect(row("Outline")).toContainText("is used up");

  // Its own thread says what to do, so nothing is asked of the plan before that.
  await row("Outline").getByRole("button", { name: "Continue Outline" }).click();
  const thread = page.getByRole("dialog");
  await expect(thread.getByRole("button", { name: "Continue on company server" })).toBeVisible();
  await expect(thread.getByRole("button", { name: "Continue", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");

  await computer.away();
  await main.getByRole("button", { name: /^May/u }).click();
  await expect(row("Figures")).toContainText("Waiting for Studio");
  await fits(page);
  await computer.back();
  await expect(main.getByText(/ · Figures/u).first()).toBeVisible();
  await expect(row("Figures")).toHaveCount(0);
  await expect(main.getByText("Done ·")).toBeVisible();

  const extra = [{ title: "Extras", task: "Refuse: extra_usage" }];
  await send(
    page,
    calls("delegate", { tasks: extra }).replace("Refuse:", String.raw`Refuse\u003a`),
  );
  await row("Extras").getByRole("button", { name: "Try again Extras" }).click();
  await expect(thread.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("what someone showed in a thread on one's own computer becomes a draft there", async ({
  browser,
  connect,
  baseURL,
}) => {
  const { page, workspace, computer, ask } = await withComputer({ browser, connect }, () =>
    scriptedOn(baseURL, "follows"),
  );
  await ask("Begin", "follows");
  await expect(page.getByRole("region", { name: "Answer" })).toHaveCount(1);
  const thread = page.url();
  // As if the computer had been away after Done, without the computer of the agent.
  const recordingId = randomUUID();
  await runSql(databaseUrl("runhall_test_e2e"), {
    text: `INSERT INTO recording (workspace_id, id, conversation_id, user_id, actions, problem)
      SELECT workspace_id, $1::uuid, id, private_to, $2::jsonb, $3::jsonb FROM conversation WHERE id = $4`,
    values: [
      recordingId,
      JSON.stringify([{ url: "https://shop.example", text: "Click the button “Send”" }]),
      JSON.stringify("device_away"),
      thread.split("/").at(-1),
    ],
  });
  await page.goto(`${thread}/drafts/${recordingId}`);
  await expect(page.getByText("Your computer did not answer.")).toBeVisible();
  await fits(page);
  await computer.away();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Waiting for Studio")).toBeVisible();
  await computer.back();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("send-order-fur-buro", {
    timeout: 45_000,
  });
  await page.goto(workspace + "/settings/spending");
  await expect(heading(page, "Spending")).toBeVisible();
  await expect(page.getByText("follows")).toHaveCount(0);
});

test("work whose computer has its model no more moves to the workspace only in the dialog", async ({
  browser,
  connect,
  baseURL,
}) => {
  const { page, workspace, computer, ask } = await withComputer({ browser, connect }, () =>
    scriptedOn(baseURL, "steps-2"),
  );
  const main = page.getByRole("main");
  await ask("Look it up", "steps-2");
  await expect(page.getByRole("region", { name: "Answer" })).toContainText("Done after 2 steps");
  await pickModel(page, workspace, "steps-0");
  await computer.away();
  await send(page, "Look again");
  await expect(waiting(page)).toBeVisible();
  await computer.back("steps-1");
  await expect(
    main.getByText(
      /^Paused\. The model of this thread was removed, or its device was disconnected\./u,
    ),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Pick a model" }).click();
  await expect(page.getByRole("option", { name: "steps-1" })).toBeVisible();
  await expect(page.getByRole("option", { name: "steps-0" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("option", { name: "steps-1" })).toHaveCount(0);
  await fits(page);
  await main.getByRole("button", { name: "Continue on company server" }).click();
  const dialog = page.getByRole("dialog", { name: "Continue on company server" });
  await dialog.getByRole("button", { name: "Pick a model" }).click();
  await page.getByRole("option", { name: "steps-0" }).click();
  await dialog.getByRole("button", { name: "Continue on company server" }).click();
  await expect(main.getByText("You continued on the company server with steps-0.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Answer" })).toHaveCount(2);
});

test("going on without one's computer closes what it asked for there", async ({
  browser,
  connect,
}) => {
  const write: Script[number] = {
    calls: [["Write", { file_path: "offer.txt", content: "Nine euros" }]],
  };
  const { page, workspace, computer, ask } = await withComputer({ browser, connect }, commandIn, [
    write,
    { text: "It waits for you." },
  ]);
  await ask("Write the offer", "Sonnet");
  await pickModel(page, workspace, "steps-0");
  await expect(page.getByText("It waits for you.")).toBeVisible();
  await computer.away();
  await send(page, "Go on");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Continue on company server" }).click();
  const dialog = page.getByRole("dialog", { name: "Continue on company server" });
  await expect(dialog).toContainText("This request closes");
  await expect(dialog.getByRole("listitem")).toContainText("offer.txt");
  await dialog.getByRole("button", { name: "Pick a model" }).click();
  await page.getByRole("option", { name: "steps-0" }).click();
  await dialog.getByRole("button", { name: "Continue on company server" }).click();
  await expect(main.getByText("You continued on the company server with steps-0.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Allow once" })).toHaveCount(0);
});

test("the models of a computer show on a page that was open before it said what it runs", async ({
  browser,
  connect,
}) => {
  const { page, workspace, agentId } = await withComputer({ browser, connect }, commandIn, []);
  const nothing = { endpoints: [], devices: [], isWaiting: true, default: null };
  await page.route("**/model-choices", (route) => route.fulfill({ json: nothing }));
  await page.goto(`${workspace}/agents/${agentId}`);
  await expect(page.getByText("There is no model yet.")).toBeVisible();
  await page.unroute("**/model-choices");
  await page.getByRole("button", { name: "Who sees this thread: Shared" }).click();
  await page.getByRole("menuitemradio", { name: /^Only me/u }).click();
  await page.getByRole("button", { name: "Pick a model" }).click();
  await expect(page.getByRole("option", { name: "Sonnet", exact: true })).toBeVisible();
});

test("a thread of one's own thinks on one's own computer", async ({
  browser,
  connect,
  baseURL,
}) => {
  const mira = await newPerson(browser, "Mira Klein");
  const { page } = mira;
  await signUp(mira);
  const workspace = await createWorkspace(page, "Forma Studio");
  const workspaceId = workspaceIn(workspace);
  await pickModel(page, workspace, "steps-0");
  const agentId = await publicAgent(page, workspace);
  const computer = await connect(
    `node apps/runner/test/main.ts ${baseURL} --url ${MODELS}/v1 --models steps-2`,
    "Studio",
  );
  await page.goto(computer.link);
  await enter(page, computer.code);
  await expect(devices(page)).toContainText("Online");

  await page.goto(`${workspace}/agents/${agentId}`);
  await page.getByRole("button", { name: "Pick a model" }).click();
  await expect(page.getByRole("option", { name: "steps-0" })).toBeVisible();
  await expect(page.getByText("Studio · Scripted")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Who sees this thread: Shared" }).click();
  await page.getByRole("menuitemradio", { name: /^Only me/u }).click();

  await page.setViewportSize({ width: 390, height: 820 });
  await page.getByRole("button", { name: "Pick a model" }).click();
  await page.getByRole("option", { name: "Studio · Scripted" }).click();
  await expect(page.getByText("Uses your plan")).toBeVisible();
  await page.getByRole("option", { name: "steps-2", exact: true }).click();
  const picked = page.getByRole("button", { name: "Model: steps-2 · Studio · Scripted" });
  await expect(picked).toBeVisible();
  const width = () => page.evaluate(() => document.documentElement.scrollWidth);
  expect(await width()).toBe(390);
  await page.setViewportSize({ width: 1280, height: 800 });

  await messageBox(page).fill("Look it up");
  await page.getByRole("button", { name: "Send" }).click();
  const answer = page.getByRole("region", { name: "Answer" }).last();
  await expect(answer).toContainText("Done after 2 steps");
  const threads = page.getByRole("navigation", { name: "Threads" });
  await expect(threads.getByRole("img", { name: "steps-2 on Studio" })).toBeVisible();

  // The next thread starts where this one ran, unless others see it.
  await page.goto(`${workspace}/agents/${agentId}`);
  await expect(page.getByRole("button", { name: "Pick a model" })).toBeVisible();
  await page.getByRole("button", { name: "Who sees this thread: Shared" }).click();
  await page.getByRole("menuitemradio", { name: /^Only me/u }).click();
  await expect(picked).toBeVisible();

  // As if this model were the only one, while the computer is away.
  const choices = await callApi(page, api.models.listChoices, { workspaceId }, null);
  const offer = (name: string | null, as?: "codex") =>
    page.route("**/model-choices", (route) =>
      route.fulfill({
        json: {
          default: null,
          endpoints: [],
          isWaiting: false,
          devices: choices.devices.map((device) => ({
            ...device,
            isOnline: as !== undefined,
            harnesses: device.harnesses.map((harness) => ({
              ...harness,
              harness: as ?? harness.harness,
              models: name === null ? [] : [{ name, title: name, contextWindow: null }],
            })),
          })),
        },
      }),
    );
  await offer("steps-2");
  await page.reload();
  await page.getByRole("button", { name: "Who sees this thread: Shared" }).click();
  await page.getByRole("menuitemradio", { name: /^Only me/u }).click();
  await page.getByRole("button", { name: "Model: steps-2" }).click();
  await expect(page.getByText("Offline")).toBeVisible();

  // As if the computer did not offer it any more.
  await offer("other");
  await page.reload();
  await page.getByRole("button", { name: "Who sees this thread: Shared" }).click();
  await page.getByRole("menuitemradio", { name: /^Only me/u }).click();
  await expect(page.getByRole("button", { name: "Pick a model" })).toBeVisible();
  await threads.getByRole("link", { name: /Look it up/u }).click();
  await expect(
    page.getByText("The model of this thread was removed, or its device was disconnected."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Pick a model" })).toBeVisible();

  // What the API says about a model that is gone counts until another one is picked.
  const pickOther = async () => {
    await page.getByRole("button", { name: "Pick a model" }).click();
    await page.getByRole("option", { name: "other", exact: true }).click();
  };
  const refusal = page.getByText("This model is not offered now. Pick another one.");
  await pickOther();
  await send(page, "Is it there?");
  await expect(
    page.getByText("The model of this thread was removed, or its device was disconnected."),
  ).toBeVisible();
  await pickOther();
  await expect(page.getByRole("button", { name: "Model: other" })).toBeVisible();
  await expect(refusal).toHaveCount(0);

  // As if nobody could say which models it has. That is no reason to pick another one.
  await offer(null);
  await page.reload();
  await expect(page.getByTitle("steps-2", { exact: true })).toBeVisible();
  await expect(
    page.getByText("The model of this thread was removed, or its device was disconnected."),
  ).toHaveCount(0);

  // A new thread needs one that is offered now. This one was picked in the last thread.
  await page.goto(`${workspace}/agents/${agentId}`);
  await page.getByRole("button", { name: "Who sees this thread: Shared" }).click();
  await page.getByRole("menuitemradio", { name: /^Only me/u }).click();
  await expect(page.getByRole("button", { name: "Pick a model" })).toBeVisible();
  // And this one just before the list was gone.
  await offer("steps-2");
  await page.getByRole("button", { name: "Pick a model" }).click();
  await page.getByRole("option", { name: "steps-2", exact: true }).click();
  await offer(null);
  await page.getByRole("button", { name: "Model: steps-2" }).click();
  await expect(page.getByRole("button", { name: "Pick a model" })).toBeVisible();
  await page.keyboard.press("Escape");
  // The API hears what was picked and decides. Without it, the workspace would pay for the agent's own.
  const asked = page.waitForRequest((it) => it.url().includes("/conversations/"));
  await send(page, "Look again");
  expect((await asked).postDataJSON()).toMatchObject({ model: { model: "steps-2" } });

  // As if OpenAI had not listed its models yet.
  await offer(null, "codex");
  await page.goto(`${workspace}/agents/${agentId}`);
  await page.getByRole("button", { name: "Who sees this thread: Shared" }).click();
  await page.getByRole("menuitemradio", { name: /^Only me/u }).click();
  await page.getByRole("button", { name: "Pick a model" }).click();
  await expect(page.getByText(/^OpenAI did not say which models your plan has\./u)).toBeVisible();
  await expect(page.getByText("No model matches.")).toHaveCount(0);
});

test("Claude on one's own computer changes a file only once someone allows it", async ({
  browser,
  connect,
}) => {
  const mira = await newPerson(browser, "Mira Klein");
  const { page } = mira;
  await signUp(mira);
  const workspace = await createWorkspace(page, "Forma Studio");
  const agentId = await publicAgent(page, workspace);
  const write: Script[number] = {
    calls: [["Write", { file_path: "offer.txt", content: "Nine euros\npassword=hunter2000" }]],
  };
  // The command that people get, with everything that it brings along.
  const computer = await connect(await commandIn(page, workspace), "Studio", [
    write,
    { text: "It waits for you." },
    write,
    { text: "The offer is written." },
  ]);
  await page.goto(computer.link);
  await enter(page, computer.code);
  await expect(devices(page)).toContainText("Claude · your own API key");

  await page.goto(`${workspace}/agents/${agentId}`);
  await page.getByRole("button", { name: "Who sees this thread: Shared" }).click();
  await page.getByRole("menuitemradio", { name: /^Only me/u }).click();
  await page.getByRole("button", { name: "Pick a model" }).click();
  await expect(page.getByText("Uses your own API key")).toBeVisible();
  await page.getByRole("option", { name: "Sonnet", exact: true }).click();
  await messageBox(page).fill("Write the offer on my Mac");
  await page.getByRole("button", { name: "Send" }).click();

  const [id = ""] = await computer.devices();
  const files = () =>
    readdir(resolve(computer.data, "devices", id, "threads"), { recursive: true });
  await allowOffer(page, files);
});

test("Codex on one's own computer signs in with ChatGPT and works like Claude", async ({
  browser,
  connect,
  baseURL,
}) => {
  // It signs in, loses its computer, signs out and changes to another one.
  test.slow();
  const mira = await newPerson(browser, "Mira Klein");
  const { page } = mira;
  await signUp(mira);
  const workspace = await createWorkspace(page, "Forma Studio");
  const agentId = await publicAgent(page, workspace);
  const write = { acts: [{ write: "offer.txt", content: "Nine euros\npassword=hunter2000" }] };
  const answers = [
    write,
    { text: "It waits for you." },
    write,
    { text: "The offer is written." },
    { refuses: "limit" },
    { text: "Here I am again." },
  ];
  const computer = await connect(
    `node apps/runner/test/main.ts ${baseURL}`,
    "Studio",
    [],
    ["--codex", JSON.stringify(answers)],
  );
  await page.goto(computer.link);
  await enter(page, computer.code);
  const device = devices(page);
  await expect(device).toContainText("Codex · not signed in.");

  // The program that people get. Nothing asks OpenAI before someone continues.
  const real = await computer.open(await device.getByText(/^npx /u).innerText());
  const signIn = await page.context().newPage();
  await signIn.goto(real.link);
  await expect(signIn.getByRole("button", { name: "Continue with ChatGPT" })).toBeVisible();
  expect(real.said()).not.toContain("Warning");
  const [id = ""] = await computer.devices();
  const [, openAi = ""] = /OpenAI (\S+)/u.exec(computer.said()) ?? [];
  const own = await computer.open(`node apps/runner/test/main.ts chatgpt ${id} --openai ${openAi}`);
  await signIn.goto(own.link);
  await signIn.getByRole("checkbox").check();
  await signIn.getByRole("button", { name: "Continue with ChatGPT" }).click();
  await expect(heading(signIn, "You’re using your ChatGPT plan")).toBeVisible();
  await expect(device).toContainText("Codex · Using ChatGPT plan");
  const usage = { name: "Manage usage" };
  await expect(device.getByRole("button", usage)).toBeVisible();

  await page.goto(`${workspace}/agents/${agentId}`);
  await page.getByRole("button", { name: "Who sees this thread: Shared" }).click();
  await page.getByRole("menuitemradio", { name: /^Only me/u }).click();
  await page.getByRole("button", { name: "Pick a model" }).click();
  await page.getByRole("option", { name: "GPT-6.2 Sol", exact: true }).click();
  await expect(page.getByText("Using ChatGPT plan ·")).toBeVisible();
  await expect(page.getByRole("link", usage)).toBeVisible();
  await messageBox(page).fill("Write the offer on my Mac");
  await page.getByRole("button", { name: "Send" }).click();
  const files = () =>
    readdir(resolve(computer.data, "devices", id, "threads"), { recursive: true });
  await allowOffer(page, files);

  await messageBox(page).fill("And now?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/^ChatGPT takes no more requests/u)).toBeVisible();
  const main = page.getByRole("main");
  const leave = main.getByRole("button", { name: "Continue on company server" });
  await expect(page.getByRole("button", usage)).toBeVisible();
  await expect(leave).toBeVisible();
  await fits(page);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByText("Here I am again.")).toBeVisible();

  await computer.away();
  await send(page, "Still there?");
  await expect(waiting(page)).toBeVisible();
  await computer.back(
    JSON.stringify([
      { text: "Home again." },
      { refuses: "limit" },
      { text: "And back once more." },
    ]),
  );
  await expect(page.getByText("Home again.")).toBeVisible();
  await expect(waiting(page)).toHaveCount(0);

  await pickModel(page, workspace, "steps-0");
  await page.reload();
  await send(page, "One more");
  await leave.click();
  const dialog = page.getByRole("dialog", { name: "Continue on company server" });
  await dialog.getByRole("button", { name: "Pick a model" }).click();
  await page.getByRole("option", { name: "steps-0" }).click();
  await dialog.getByRole("button", { name: "Continue on company server" }).click();
  await expect(main.getByText("You continued on the company server with steps-0.")).toBeVisible();
  await expect(page.getByText("Using ChatGPT plan ·")).toHaveCount(0);
  await page.getByRole("button", { name: /^Model: steps-0/u }).click();
  await page.getByRole("option", { name: /^Studio · Codex/u }).click();
  await page.getByRole("option", { name: "GPT-6.2 Sol", exact: true }).click();
  await expect(page.getByText("Using ChatGPT plan ·")).toBeVisible();
  await send(page, "Back home");
  await expect(page.getByText("And back once more.")).toBeVisible();

  // Signed out, it uses no plan. Without its computer, someone has to pick a model first.
  const out = await computer.open(`node apps/runner/test/main.ts chatgpt ${id} --openai ${openAi}`);
  await signIn.goto(out.link);
  await signIn.getByRole("button", { name: "Sign out" }).click();
  await expect(heading(signIn, "You’re signed out")).toBeVisible();
  await send(page, "And without a sign-in?");
  await expect(main.getByText(/^ChatGPT did not accept the sign-in/u)).toBeVisible();
  await expect(page.getByText("Using ChatGPT plan ·")).toHaveCount(0);
  const thread = page.url();

  // That says nothing about another computer where the person is still signed in.
  const laptop = await connect(
    `node apps/runner/test/main.ts ${baseURL}`,
    "Laptop",
    [],
    ["--codex", "[]"],
  );
  await page.goto(laptop.link);
  await enter(page, laptop.code);
  await laptop.away();
  await laptop.back();
  const other = device.filter({ hasText: "Laptop" });
  await expect(other).toContainText("Codex · Using ChatGPT plan");
  await page.goto(thread);
  await expect(main.getByText(/^ChatGPT did not accept the sign-in/u)).toBeVisible();
  await expect(page.getByText("Using ChatGPT plan ·")).toHaveCount(0);
  await page.getByRole("button", { name: /^Model: /u }).click();
  await page.getByRole("option", { name: "GPT-6.2 Sol", exact: true }).click();
  await expect(page.getByText("Using ChatGPT plan ·")).toBeVisible();
  await page.goto(`${workspace}/settings/devices`);
  await other.getByRole("button", { name: "Disconnect Laptop" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Disconnect" }).click();
  await expect(other).toHaveCount(0);
  await expect(device).toContainText("Codex · not signed in.");
  await device.getByRole("button", { name: "Disconnect Studio" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Disconnect" }).click();
  await expect(device).toHaveCount(0);
  await page.goto(thread);
  const goOn = main.getByRole("button", { name: "Continue", exact: true });
  await expect(goOn).toBeDisabled();
  await expect(main.getByText(/Pick a model first\.$/u)).toBeVisible();
  await fits(page);
  await page.getByRole("button", { name: "Pick a model" }).click();
  await page.getByRole("option", { name: "steps-0" }).click();
  await expect(main.getByText(/Pick a model first\.$/u)).toHaveCount(0);
  await goOn.click();
  await expect(page.getByText("Done after 0 steps")).toHaveCount(2);
});
