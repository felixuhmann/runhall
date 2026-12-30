// Runs one throwaway copy of the app for a person or an agent to drive by hand. It has its own
// ports, a new unclaimed database, scripted models and its own browser settings. How to use it is in the verify-runhall skill.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { docker } from "../stack/docker.ts";
import { databaseUrl, dropDatabase, freshDatabase } from "../fresh-database.mts";
import { freePort } from "../stack/free-port.ts";
import { computerOf, removeComputers } from "../stack/remove-computers.ts";

const DATABASE = "runhall_test_verify";
const folder = resolve(".local/verify");
const evidence = resolve(folder, "evidence");
const runners = resolve(folder, "runners");
const stateFile = resolve(folder, "instance.json");
const log = resolve(folder, "app.log");
const browserConfig = resolve(folder, "browser.json");

/** What a computer with the scripted coding tool offers. */
const SCRIPTED = "follows,learner,scribe,slow-researcher,steps-4,teammate";
const OFFER = { acts: [{ write: "offer.txt", content: "Nine euros\npassword=hunter2000" }] };
/** What the model of the computer with Codex answers, one after the other. */
const CODEX = [
  OFFER,
  { text: "The offer waits for you." },
  OFFER,
  { text: "The offer is written." },
  { refuses: "limit" },
  { text: "Here I am again." },
];

const say = (text) => process.stdout.write(text + "\n");
const quiet = (command, args) => {
  try {
    return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
};
const lines = (text) => text.split("\n").filter(Boolean);
const saved = () => (existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : null);

/** The process that `up` started and everything below it. Turbo gives its tasks other groups. */
function processTree(root) {
  const parents = lines(quiet("ps", ["-A", "-o", "pid=,ppid="])).map((line) =>
    line.trim().split(/\s+/u).map(Number),
  );
  const tree = parents.filter(([pid]) => pid === root).map(([pid]) => pid);
  for (const parent of tree) {
    tree.push(...parents.filter(([, ppid]) => ppid === parent).map(([pid]) => pid));
  }
  return tree;
}

const isAlive = (pid) => processTree(pid).length > 0;

async function status(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
    return { code: response.status, body: await response.text() };
  } catch {
    return { code: 0, body: "" };
  }
}

async function up() {
  const running = saved();
  if (running && isAlive(running.pid)) {
    throw new Error("Already running at " + running.baseUrl + ". Use it, or run down first.");
  }
  mkdirSync(evidence, { recursive: true });
  const [webPort, apiPort, modelPort] = [await freePort(), await freePort(), await freePort()];
  const gitHubPort = await freePort();
  const baseUrl = "http://127.0.0.1:" + webPort;
  await removeComputers(databaseUrl(DATABASE));
  await freshDatabase(databaseUrl(DATABASE));
  const output = openSync(log, "w");
  const models = spawn("node", ["apps/api/test/model-server.ts", modelPort], {
    detached: true,
    stdio: ["ignore", output, output],
  });
  models.unref();
  const gitHub = spawn("node", ["apps/api/test/github-server.ts", gitHubPort], {
    detached: true,
    stdio: ["ignore", output, output],
  });
  gitHub.unref();
  const app = spawn("pnpm", ["run", "dev"], {
    detached: true,
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl(DATABASE),
      WEB_PORT: webPort,
      API_PORT: apiPort,
      BASE_URL: baseUrl,
      TEST_TOOL_PORT: String(modelPort),
      PRIVATE_MODEL_ORIGINS: "http://127.0.0.1:" + modelPort,
      GITHUB_MIRROR: "http://127.0.0.1:" + gitHubPort,
    },
    stdio: ["ignore", output, output],
  });
  app.unref();
  const modelUrl = "http://127.0.0.1:" + modelPort + "/v1";
  const gitHubUrl = "http://127.0.0.1:" + gitHubPort;
  writeFileSync(
    stateFile,
    JSON.stringify({
      pid: app.pid,
      modelPid: models.pid,
      gitHubPid: gitHub.pid,
      runnerPids: [],
      baseUrl,
      webPort,
      apiPort,
      modelUrl,
      gitHubUrl,
    }),
  );
  writeFileSync(
    browserConfig,
    JSON.stringify({
      browser: { browserName: "chromium" },
      outputDir: resolve(folder, "browser"),
    }),
  );
  // Answers 401 once both the web server and the API behind it are up.
  for (let tries = 0; tries < 120; tries += 1) {
    if ((await status(baseUrl + "/api/me")).code === 401) {
      say("App       " + baseUrl + "\nModels    " + modelUrl + "\nGitHub    " + gitHubUrl);
      say("Evidence  " + evidence);
      return;
    }
    if (!isAlive(app.pid)) {
      break;
    }
    await sleep(500);
  }
  await down();
  throw new Error("The app did not start. Read " + log);
}

async function doctor() {
  const { pid: root, baseUrl, webPort, apiPort, modelUrl, gitHubUrl } = requireInstance();
  const tree = processTree(root);
  const ownsPort = (port) =>
    lines(quiet("lsof", ["-nP", "-t", "-iTCP:" + port, "-sTCP:LISTEN"])).some((pid) =>
      tree.includes(Number(pid)),
    );
  const hasWorker = lines(quiet("ps", ["-A", "-o", "pid=,command="])).some(
    (line) => line.includes("src/worker.ts") && tree.includes(Number.parseInt(line, 10)),
  );
  const policy = await status(baseUrl + "/api/sign-ups");
  const checks = [
    ["the web port belongs to this run", ownsPort(webPort)],
    ["the API port belongs to this run", ownsPort(apiPort)],
    ["the API answers through the web server", (await status(baseUrl + "/api/me")).code === 401],
    ["the API reads its database", policy.code === 200],
    ["a worker is running", hasWorker],
    [
      "the test inbox answers",
      (await status(process.env.MAILPIT_URL + "/api/v1/info")).code === 200,
    ],
    ["the scripted models answer", (await status(modelUrl + "/models")).code === 200],
    ["the stand-in for GitHub answers", (await status(gitHubUrl)).code === 200],
  ];
  for (const [name, isGood] of checks) {
    say((isGood ? "ok    " : "FAIL  ") + name);
  }
  say("App       " + baseUrl + "\nModels    " + modelUrl + "\nSign-ups  " + policy.body);
  if (checks.some(([, isGood]) => !isGood)) {
    process.exitCode = 1;
  }
}

/** The newest email to an address, once at least `count` have arrived. */
async function newestEmail(email, count = "1") {
  const api = process.env.MAILPIT_URL + "/api/v1/";
  const search = api + "search?query=" + encodeURIComponent('to:"' + email + '"');
  let found = [];
  for (let tries = 0; tries < 40; tries += 1) {
    found = JSON.parse((await status(search)).body || "{}").messages ?? [];
    if (found.length >= Number(count)) {
      return JSON.parse((await status(api + "message/" + found[0].ID)).body);
    }
    await sleep(250);
  }
  throw new Error("Found " + found.length + " of " + count + " emails to " + email);
}

async function mail(email, count) {
  const { Subject, Text } = await newestEmail(email, count);
  say(Subject + "\n\n" + Text);
}

async function link(email, count) {
  const { Text } = await newestEmail(email, count);
  const [url] = /https?:\/\/\S+/u.exec(Text) ?? [];
  if (!url) {
    throw new Error("No link in the newest email to " + email);
  }
  say(url);
}

function requireInstance() {
  const instance = saved();
  if (!instance) {
    throw new Error("Nothing is running here. Run up first.");
  }
  return instance;
}

const PLAYWRIGHT = "node_modules/.bin/playwright";
// Playwright shares its browser names between checkouts, so the port keeps ours apart.
const sessionOf = ({ webPort }, person) => webPort + "-" + person;

/** Passes on what Playwright prints, and its failure. */
function playwright(person, args) {
  const session = "-s=" + sessionOf(requireInstance(), person);
  const { status: code } = spawnSync(PLAYWRIGHT, ["cli", session, ...args], { stdio: "inherit" });
  if (code !== 0) {
    process.exitCode = 1;
  }
}

function closeBrowsers(instance) {
  const { browsers = [] } = JSON.parse(quiet(PLAYWRIGHT, ["cli", "list", "--json"]) || "{}");
  for (const { name } of browsers.filter((open) => open.name.startsWith(sessionOf(instance, "")))) {
    quiet(PLAYWRIGHT, ["cli", "-s=" + name, "close"]);
  }
}

/** Runs one Playwright CLI command in this person's own browser. Paths open in the running app. */
function as(person, command, ...rest) {
  const { baseUrl } = requireInstance();
  const inApp = rest.map((arg) =>
    ["open", "goto", "tab-new"].includes(command) && arg.startsWith("/") ? baseUrl + arg : arg,
  );
  const config = command === "open" ? ["--config=" + browserConfig] : [];
  playwright(person, [command, ...inApp, ...config]);
}

/** Waits for text on this person's screen, and fails if it never appears. */
async function see(person, text) {
  const session = "-s=" + sessionOf(requireInstance(), person);
  let found = "";
  for (let tries = 0; tries < 10; tries += 1) {
    found = quiet(PLAYWRIGHT, ["cli", session, "--raw", "find", text]);
    if (found.startsWith("Found")) {
      say("seen: " + text);
      return;
    }
    await sleep(300);
  }
  throw new Error(person + " does not see: " + text + "\n" + found);
}

/** Saves what this person sees as text and as a picture. */
function proof(person, name) {
  const file = resolve(evidence, name);
  mkdirSync(dirname(file), { recursive: true });
  playwright(person, ["snapshot", "--filename=" + file + ".yml"]);
  playwright(person, ["screenshot", "--filename=" + file + ".png"]);
}

/** Puts the only computer of this agent to sleep, or loses it with its files. */
async function computer(change, agent) {
  requireInstance();
  const name = await computerOf(databaseUrl(DATABASE), agent.split("/").at(-1));
  if (change !== "sleep" && change !== "lose") {
    throw new Error("Use sleep or lose");
  }
  docker("stop", name);
  if (change === "lose") {
    docker("rm", name);
    docker("volume", "rm", name);
  }
  say(name);
}

/** What closing and opening the lid does to a runner. */
const lids = { "--sleep": "SIGSTOP", "--wake": "SIGCONT" };

const hasLink = (output) => readFileSync(output, "utf8").includes("Open ");

/**
 * Runs the command from Your devices as a computer of its own, which touches nothing else on this one.
 * With `--scripted` it is a computer whose coding tool follows a script, and with `--codex` one with the
 * real Codex and a stand-in for OpenAI. `--sign-in <device>` signs that one in to it. `--sleep` freezes
 * a computer as a closed lid does, until `--wake`. Without a command it prints what it said since.
 */
async function runner(name, command, device) {
  const instance = requireInstance();
  const home = resolve(runners, name);
  const said = resolve(home, "output.log");
  const output = command === "--sign-in" ? resolve(home, "sign-in.log") : said;
  const pidFile = resolve(home, "pid");
  if (lids[command]) {
    for (const pid of processTree(Number(readFileSync(pidFile, "utf8")))) {
      process.kill(pid, lids[command]);
    }
  } else if (command) {
    mkdirSync(home, { recursive: true });
    const own = ["node", "apps/runner/test/main.ts"];
    const openAi =
      command === "--sign-in" ? /OpenAI (\S+)/u.exec(readFileSync(said, "utf8"))?.[1] : "";
    const file = openSync(output, "w");
    const [program, ...rest] =
      {
        "--scripted": [...own, instance.baseUrl, "--url", instance.modelUrl, "--models", SCRIPTED],
        "--codex": [...own, instance.baseUrl, "--codex", JSON.stringify(CODEX)],
        "--sign-in": [...own, "chatgpt", device, "--openai", openAi],
      }[command] ?? command.split(" ");
    const child = spawn(program, [...rest, "--foreground", "--name", name], {
      detached: true,
      env: {
        PATH: process.env.PATH,
        HOME: home,
        RUNHALL_HOME: resolve(home, "runhall"),
        npm_config_cache: resolve(home, "npm"),
        npm_config_update_notifier: "false",
      },
      stdio: ["ignore", file, file],
    });
    child.unref();
    const { pid } = child;
    if (output === said) {
      writeFileSync(pidFile, String(pid));
    }
    writeFileSync(
      stateFile,
      JSON.stringify({ ...instance, runnerPids: [...instance.runnerPids, pid] }),
    );
    for (let tries = 0; tries < 120 && isAlive(pid) && !hasLink(output); tries += 1) {
      await sleep(250);
    }
  }
  say(readFileSync(output, "utf8"));
}

async function down() {
  const instance = saved();
  if (instance) {
    closeBrowsers(instance);
  }
  const roots = instance
    ? [instance.pid, instance.modelPid, instance.gitHubPid, ...instance.runnerPids].filter(isAlive)
    : [];
  const tree = roots.flatMap(processTree);
  for (const pid of roots) {
    process.kill(pid, "SIGTERM");
  }
  for (let tries = 0; tries < 20 && tree.some(isAlive); tries += 1) {
    await sleep(250);
  }
  for (const pid of tree.filter(isAlive)) {
    process.kill(pid, "SIGKILL");
  }
  await removeComputers(databaseUrl(DATABASE));
  await dropDatabase(databaseUrl(DATABASE));
  if (instance) {
    // vite.config.ts gives every port its own cache, and this port was only for this run.
    rmSync("apps/web/node_modules/.vite/" + instance.webPort, { recursive: true, force: true });
  }
  rmSync(runners, { recursive: true, force: true });
  rmSync(stateFile, { force: true });
  say("Stopped. Evidence stays in " + evidence);
}

const commands = { up, doctor, as, see, mail, link, proof, computer, runner, down };
const [name, ...args] = process.argv.slice(2);
try {
  if (!commands[name]) {
    throw new Error("Use one of: " + Object.keys(commands).join(", "));
  }
  if (!existsSync(".env")) {
    throw new Error("Run pnpm run stack first.");
  }
  process.loadEnvFile(".env");
  await commands[name](...args);
} catch (error) {
  process.stderr.write(error.message + "\n");
  process.exitCode = 1;
}
