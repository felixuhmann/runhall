import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { endpoints } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { claude } from "../../runner/src/harnesses/claude/index.ts";
import { startAnthropic } from "../../runner/test/anthropic.ts";
import type { Answer } from "../../runner/test/anthropic.ts";
import { claudeHost } from "../../runner/test/claude.ts";
import { listen, listOf } from "./devices.ts";
import { read, say, stored, untilRun, work } from "./harness.ts";
import { claudeDesk } from "./mac-desk.ts";
import { eventsOf, untilAnswer } from "./mac-threads.ts";

// The real Claude Code, API and worker against a stand-in for Anthropic's API.
const { origin } = await listen();
beforeAll(async () => {
  await work({ limits: { retries: [100, 100] } });
});

const desk = (script: Array<Answer>, settings?: object) =>
  claudeDesk(script, { origin, ...(settings && { settings }) });

const bash = (command: string): Answer => ({ calls: [["Bash", { command }]] });
const text = (words: string): Answer => ({ text: words });

const plan = { env: { CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-dummy" } };
const extra: Answer = {
  text: "Paid.",
  headers: {
    "anthropic-ratelimit-unified-status": "allowed",
    "anthropic-ratelimit-unified-reset": "1900000000",
    "anthropic-ratelimit-unified-overage-status": "allowed",
    "anthropic-ratelimit-unified-overage-in-use": "true",
  },
};

describe.concurrent("a call of Claude Code on the Mac", { timeout: 120_000 }, () => {
  it("asks again in another folder, and says which one it is", async () => {
    const touch = bash("touch made");
    const it = await desk([
      touch,
      text("It waits."),
      bash("cd dir"),
      touch,
      text("It waits too."),
      bash("cd dir"),
      touch,
      text("Done."),
    ]);
    const { target, folder } = await it.newThread();
    const dir = resolve(folder, "dir");
    await mkdir(dir);
    await it.ask(target);
    await untilAnswer(it, target, "It waits.");
    await it.decide(target, "allow");
    await untilAnswer(it, target, "It waits too.");
    expect([folder, dir].map((it) => existsSync(resolve(it, "made")))).toEqual([false, false]);
    const { workspaceId } = it;
    const contents = await Promise.all(
      (await it.cards(target)).map(({ id: requestId }) =>
        it.mira.ask(endpoints.requestContent, { workspaceId, requestId }, null),
      ),
    );
    // The harness of this test works somewhere else than the runner says.
    const [here] = await listOf(it.mira, workspaceId);
    expect(contents).toMatchObject([
      { folder: `${here?.threadsFolder}/${target.conversationId}` },
      { folder: dir },
    ]);

    await it.decide(target, "allow");
    await untilAnswer(it, target, "Done.");
    expect([folder, dir].map((it) => existsSync(resolve(it, "made")))).toEqual([false, true]);
  });

  it("asks again in a folder that only looks the same because a part of it is masked", async () => {
    const touch = bash("touch made");
    const names = ["token=alpha", "token=bravo"];
    const it = await desk([
      bash("cd token=alpha"),
      touch,
      text("It waits."),
      bash("cd token=bravo"),
      touch,
      text("It waits too."),
    ]);
    const { target, folder } = await it.newThread();
    await Promise.all(names.map((name) => mkdir(resolve(folder, name))));
    await it.ask(target);
    await untilAnswer(it, target, "It waits.");
    await it.decide(target, "allow");
    await untilAnswer(it, target, "It waits too.");
    expect(names.map((name) => existsSync(resolve(folder, name, "made")))).toEqual([false, false]);
    expect(await it.cards(target)).toHaveLength(2);
    expect(JSON.stringify(await stored(target.workspaceId))).not.toContain(
      resolve(folder, "token=alpha"),
    );
  });

  it("uses what someone allowed once when Claude makes two such calls at the same time", async () => {
    // Claude Code reads side by side, and asks for what is outside of the folder.
    const outside: [string, object] = ["Read", { file_path: "/etc/hosts" }];
    const it = await desk([
      { calls: [outside] },
      text("It waits."),
      { calls: [outside, outside] },
      text("One waits."),
    ]);
    const { target } = await it.newThread();
    await it.ask(target);
    await untilAnswer(it, target, "It waits.");
    await it.decide(target, "allow");
    await untilAnswer(it, target, "One waits.");
    expect(await eventsOf(target, "sent")).toHaveLength(1);
    expect((await it.cards(target)).map(({ state, mac }) => [state, mac])).toEqual([
      ["allowed", "done"],
      ["open", "waiting"],
    ]);
  });
});

const search = (query: string): [string, object] => ["mcp__runhall__search_pages", { query }];

describe.concurrent("the tools of Runhall", { timeout: 120_000 }, () => {
  it("reach Claude with each form of their input", async () => {
    const it = await desk([]);
    const { mira, workspaceId } = it;
    const values = {
      status: "in_progress" as const,
      summary: null,
      leadId: null,
      startOn: null,
      targetOn: null,
      dealId: null,
      companyId: null,
    };
    const [id, projectId] = [randomUUID(), randomUUID()];
    await mira.ask(
      endpoints.createObjective,
      { workspaceId },
      { id, name: "Ten teams", ...values },
    );
    await mira.ask(
      endpoints.createProject,
      { workspaceId },
      { id: projectId, name: "App", ...values },
    );
    const changes = [
      { property: "status", to: "completed" },
      { property: "project", projectId, isServed: true },
    ];
    it.answers.push(
      { calls: [["ToolSearch", { query: "select:mcp__runhall__change_project" }]] },
      {
        calls: changes.map((given) => [
          "mcp__runhall__change_project",
          { kind: "objective", id, change: given },
        ]),
      },
      text("Ready."),
    );
    const { target } = await it.newThread();
    await it.ask(target);
    await untilAnswer(it, target, "Ready.");
    const offered = JSON.stringify(it.api.asked[0]);
    for (const { name } of it.begun[0]?.tools ?? []) {
      expect(offered).toContain(`mcp__runhall__${name}`);
    }
    const sent = it.begun[0]?.tools.find(({ name }) => name === "change_project");
    const loaded = it.api.asked[1]?.tools.find(({ name }) => name.endsWith("change_project"));
    expect(loaded).toMatchObject({ input_schema: sent?.inputSchema });
    const { projects } = await stored(workspaceId);
    expect(projects.find((project) => project.id === id)).toMatchObject({
      status: "completed",
      served: [{ projectId }],
    });
  });
});

describe.concurrent("a plan or key that does not work", { timeout: 120_000 }, () => {
  it("pauses once Anthropic charges for more than the plan", async () => {
    const it = await desk([bash("touch made"), extra], plan);
    const { target, folder } = await it.newThread();
    await it.ask(target);
    // A complete answer stands, and the next request asks first.
    await untilAnswer(it, target, "Paid.");
    await say(it.mira, target, "And now?");
    const { run } = await untilRun(it.mira, target, "paused");
    expect(run.reason).toEqual({
      kind: "plan_failed",
      harness: "claude",
      because: "extra_usage",
      device: "Sam’s MacBook",
      resetsAt: "2030-03-17T17:46:40.000Z",
    });
    // A decision does not spend anything by itself.
    const requests = it.api.asked.length;
    await it.decide(target, "allow");
    expect((await read(it.mira, target)).run.status).toBe("paused");
    expect(it.api.asked).toHaveLength(requests);

    it.answers.splice(0, Infinity, bash("touch made"), text("Done."));
    await say(it.mira, target, null);
    await untilAnswer(it, target, "Done.");
    expect(existsSync(resolve(folder, "made"))).toBe(true);
    expect((await stored(target.workspaceId)).usage).toEqual([]);
  });

  it("pauses when the paid answer was cut off", async () => {
    const it = await desk([{ ...extra, isCut: true }], plan);
    const { target } = await it.newThread();
    await it.ask(target);
    const { run } = await untilRun(it.mira, target, "paused");
    expect(run.reason).toMatchObject({ kind: "plan_failed", because: "extra_usage" });
  });

  it("shows on the page of devices and in the choice of models who pays", async () => {
    const withKey = await desk([]);
    const withPlan = await desk([], plan);
    const payers = await Promise.all(
      [withKey, withPlan].map(async ({ mira, workspaceId }) => {
        const { devices } = await mira.ask(endpoints.modelChoices, { workspaceId }, null);
        return devices.flatMap(({ harnesses }) => harnesses.map((it) => [it.harness, it.pays]));
      }),
    );
    expect(payers).toEqual([[["claude", "api_key"]], [["claude", "plan"]]]);
  });
});

it.concurrent(
  "waits longer than a minute for one of Runhall’s tools",
  { timeout: 150_000 },
  async ({ onTestFinished }) => {
    const home = await mkdtemp(resolve(tmpdir(), "runhall-claude-"));
    const script: Array<Answer> = [{ calls: [search("zebra")] }, text("Ready.")];
    const anthropic = await startAnthropic(() => script.shift() ?? {});
    onTestFinished(async () => {
      anthropic.stop();
      await rm(home, { recursive: true, force: true, maxRetries: 5 });
    });
    const steps: Array<string> = [];
    await claude(await claudeHost(home, anthropic.url), home).run(
      {
        conversationId: randomUUID(),
        harness: "claude",
        model: "sonnet",
        instructions: "",
        prompt: [{ role: "user", content: [{ type: "text", text: "Hello" }] }],
        tools: [
          { name: "search_pages", description: "Finds pages", inputSchema: { type: "object" } },
        ],
        pictures: [],
        own: true,
        resume: null,
      },
      {
        closing: new AbortController().signal,
        signal: new AbortController().signal,
        draft: () => undefined,
        did: () => undefined,
        refused: () => undefined,
        usage: () => undefined,
        begins: () => undefined,
        mayRun: () => Promise.reject(new Error("It asks nothing")),
        step: ({ text: said }) => steps.push(said),
        result: () =>
          sleep(65_000, { output: { type: "text", value: "After a while" }, picture: null }),
      },
    );
    expect(steps).toEqual(["", "Ready."]);
    expect(JSON.stringify(anthropic.asked[1]?.messages)).toContain("After a while");
  },
);
