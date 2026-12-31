import { spawn } from "node:child_process";
import { mkdirSync, openSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { databaseUrl, dropDatabase, freshDatabase } from "../fresh-database.mts";
import { freePort } from "../stack/free-port.ts";
import { removeComputers } from "../stack/remove-computers.ts";
import { closeBrowsers } from "./people.ts";
import {
  browserConfig,
  DATABASE,
  evidence,
  folder,
  forget,
  isAlive,
  lines,
  log,
  pidOf,
  processTree,
  quiet,
  requireInstance,
  runners,
  save,
  saved,
  say,
  status,
} from "./state.ts";

export async function up() {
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
  const models = spawn("node", ["apps/api/test/model-server.ts", String(modelPort)], {
    detached: true,
    stdio: ["ignore", output, output],
  });
  models.unref();
  const gitHub = spawn("node", ["apps/api/test/github-server.ts", String(gitHubPort)], {
    detached: true,
    stdio: ["ignore", output, output],
  });
  gitHub.unref();
  const app = spawn("pnpm", ["run", "dev"], {
    detached: true,
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl(DATABASE),
      WEB_PORT: String(webPort),
      API_PORT: String(apiPort),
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
  const pid = pidOf(app);
  save({
    pid,
    modelPid: pidOf(models),
    gitHubPid: pidOf(gitHub),
    runnerPids: [],
    baseUrl,
    webPort,
    apiPort,
    modelUrl,
    gitHubUrl,
  });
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
    if (!isAlive(pid)) {
      break;
    }
    await sleep(500);
  }
  await down();
  throw new Error("The app did not start. Read " + log);
}

export async function doctor() {
  const { pid: root, baseUrl, webPort, apiPort, modelUrl, gitHubUrl } = requireInstance();
  const tree = processTree(root);
  const ownsPort = (port: number) =>
    lines(quiet("lsof", ["-nP", "-t", "-iTCP:" + port, "-sTCP:LISTEN"])).some((pid) =>
      tree.includes(Number(pid)),
    );
  const hasWorker = lines(quiet("ps", ["-A", "-o", "pid=,command="])).some(
    (line) => line.includes("src/worker.ts") && tree.includes(Number.parseInt(line, 10)),
  );
  const policy = await status(baseUrl + "/api/sign-ups");
  const checks: Array<[string, boolean]> = [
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

export async function down() {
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
  forget();
  say("Stopped. Evidence stays in " + evidence);
}
