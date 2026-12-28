import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { z } from "zod";
import { endpoints } from "../packages/shared/src/index.ts";
import { linkFor } from "./mail.ts";
import {
  MODELS,
  test as base,
  callApi,
  choose,
  confirm,
  createWorkspace,
  heading,
  invite,
  joinAsNewAccount,
  newPerson,
  pickModel,
  signUp,
  workspaceIn,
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
  /** The folder of the runner. */
  data: string;
}

/** What the model of Claude Code answers, one after the other. */
type Script = Array<{ text?: string; calls?: Array<[tool: string, input: object]> }>;

const environment = z.record(z.string(), z.string());

const test = base.extend<{
  connect: (
    command: string,
    name: string,
    script?: Script,
    options?: Array<string>,
  ) => Promise<Computer>;
}>({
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
        // A program of its own, like the other stand-ins.
        // fallow-ignore-next-line boundary-violation
        "node",
        ["apps/runner/test/claude-home.ts", home, JSON.stringify(script)],
        { stdio: ["ignore", "pipe", "inherit"] },
      );
      stops.push(() => {
        standIn.kill();
      });
      const [printed] = z.tuple([z.instanceof(Buffer)]).parse(await once(standIn.stdout, "data"));
      const start = async (line: string, ...more: Array<string>) => {
        const [program = "", ...args] = line.split(" ");
        const child = spawn(program, [...args, ...more], {
          // A group of its own, because npx starts others.
          detached: true,
          env: {
            ...environment.parse(JSON.parse(printed.toString())),
            HOME: home,
            RUNHALL_HOME: data,
            // It opens no browser of the person at this computer.
            SSH_CONNECTION: "1",
            npm_config_cache: resolve(home, "cache"),
            npm_config_update_notifier: "false",
          },
          stdio: ["ignore", "pipe", "pipe"],
        });
        const ended = once(child, "exit").then(([code]: Array<unknown>) => code);
        stops.push(() => {
          if (child.exitCode === null && child.pid) {
            process.kill(-child.pid, "SIGKILL");
          }
        });
        let said = "";
        for (const output of [child.stdout, child.stderr]) {
          output.on("data", (text: Buffer) => {
            said += text.toString();
          });
        }
        await expect.poll(() => said, { timeout: 60_000 }).toMatch(/Open\s+\S+\s/u);
        const [, link = ""] = /Open\s+(\S+)/u.exec(said) ?? [];
        return { link, said: () => said, ended };
      };
      const { said, ...runner } = await start(command, "--foreground", "--name", name, ...options);
      await expect.poll(said).toMatch(/Code\s+\S+/u);
      const [, code = ""] = /Code\s+(\S+)/u.exec(said()) ?? [];
      const devices = () => readdir(resolve(data, "devices"));
      return { ...runner, code, said, devices, data, open: start };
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
    endpoints.createAgent,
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
  await callApi(page, endpoints.createWorkspace, own, { name: "Sam alone", timeZone: "UTC" });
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
  await confirm(page, "Disconnect");
  await expect(device).toHaveCount(0);
  await expect(computer.ended).resolves.toBe(0);
  await expect(computer.devices()).resolves.toEqual([]);

  await page.goto(computer.link);
  await expect(page.getByText("This request is over")).toBeVisible();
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

  await page.getByLabel("Message").fill("Look it up");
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
  const choices = await callApi(page, endpoints.modelChoices, { workspaceId }, null);
  const offer = (name: string | null, as?: "codex") =>
    page.route("**/model-choices", (route) =>
      route.fulfill({
        json: {
          default: null,
          endpoints: [],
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
  await expect(page.getByText("The model of this thread was removed.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pick a model" })).toBeVisible();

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
  await page.getByLabel("Message").fill("Write the offer on my Mac");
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
    { isUsedUp: true },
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
  await page.getByLabel("Message").fill("Write the offer on my Mac");
  await page.getByRole("button", { name: "Send" }).click();
  const files = () =>
    readdir(resolve(computer.data, "devices", id, "threads"), { recursive: true });
  await allowOffer(page, files);

  await page.getByLabel("Message").fill("And now?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/^ChatGPT takes no more requests/u)).toBeVisible();
  await expect(page.getByRole("button", usage)).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Here I am again.")).toBeVisible();
});
