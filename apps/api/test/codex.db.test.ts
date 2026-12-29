import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { endpoints } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { asCodex, command, script } from "../../runner/test/desk.ts";
import type { OpenAiAnswer } from "../../runner/test/openai.ts";
import { listen, listOf, untilWaits } from "./devices.ts";
import { say, stored, untilRun, work } from "./harness.ts";
import { codexDesk } from "./mac-desk.ts";
import { untilAnswer } from "./mac-threads.ts";

// What only Codex does. The rest is in harnesses.db.test.ts.
const { origin } = await listen();
beforeAll(async () => {
  await work({ limits: { retries: [100, 100] } });
});
const desk = (answers: Array<OpenAiAnswer>) => codexDesk(answers, { origin });
const touchIn = (workdir: string) => ({
  code: script(command("touch made", { writes: ["."], workdir })),
});
const text = (words: string): OpenAiAnswer => ({ text: words });
const refused: OpenAiAnswer = { status: 403, error: { code: "not_eligible", message: "No" } };

describe.concurrent("Codex", { timeout: 120_000 }, () => {
  it("asks again in another folder, and says which one it is", async () => {
    const it = await desk([
      touchIn("."),
      text("It waits."),
      touchIn("dir"),
      text("It waits too."),
      touchIn("dir"),
      text("Done."),
    ]);
    const { target, folder } = await it.newThread();
    const dir = resolve(folder, "dir");
    await mkdir(dir);
    await it.ask(target);
    await untilAnswer(it, target, "It waits.");
    await it.decide(target, "allow");
    await untilAnswer(it, target, "It waits too.");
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

  it("pauses when the plan is used up after words that were not the answer", async () => {
    const it = await desk([
      { text: "I look them up.", phase: "commentary", code: "text(1+2)" },
      asCodex({ refuses: "limit" }),
    ]);
    const { target } = await it.newThread();
    await it.ask(target);
    const { run } = await untilRun(it.mira, target, "paused");
    expect(run.reason).toMatchObject({ kind: "plan_failed", because: "limit" });
  });

  it("keeps the model of its threads while OpenAI does not say which there are", async () => {
    const it = await codexDesk([text("One."), text("Two."), text("Three."), refused], {
      origin,
      isApart: true,
    });
    const { mira, workspaceId } = it;
    const [quiet, waiting] = [await it.newThread(), await it.newThread()].map(
      ({ target }) => target,
    );
    if (!quiet || !waiting) {
      throw new Error("No thread");
    }
    await it.ask(quiet);
    await untilAnswer(it, quiet, "One.");
    await it.runner().away();
    await it.ask(waiting);
    await untilWaits(mira, waiting);
    it.api.list.status = 503;
    await it.runner().back();
    await untilAnswer(it, waiting, "Two.");
    const { devices } = await mira.ask(endpoints.modelChoices, { workspaceId }, null);
    expect(devices).toMatchObject([{ harnesses: [{ harness: "codex", models: [] }] }]);
    // A new thread needs one that is offered now.
    const { target: next } = await it.newThread();
    await expect(it.ask(next)).rejects.toThrow("model_removed");
    await say(mira, quiet, "And now?");
    await untilAnswer(it, quiet, "Three.");
    // OpenAI itself says what is wrong.
    await say(mira, quiet, "And again?");
    const { run, model } = await untilRun(mira, quiet, "paused");
    expect(run.reason).toMatchObject({ kind: "plan_failed", because: "third_party" });
    expect(model).toEqual(it.modelOn(it.device.requestId));
  });

  it("uses the tools of Runhall with each form of their input", async () => {
    const it = await desk([]);
    const { mira, workspaceId } = it;
    const values = {
      status: "in_progress" as const,
      summary: null,
      leadId: null,
      startOn: null,
      targetOn: null,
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
      { id: projectId, name: "App", companyId: null, ...values },
    );
    const changes = [
      { property: "status", to: "completed" },
      { property: "project", projectId, isServed: true },
    ];
    it.answers.push(
      {
        code: script(
          ...changes.map(
            (change) =>
              `tools.change_project(${JSON.stringify({ kind: "objective", id, change })})`,
          ),
        ),
      },
      text("Ready."),
    );
    const { target } = await it.newThread();
    await it.ask(target);
    await untilAnswer(it, target, "Ready.");
    const offered = JSON.stringify(it.api.asked[0]);
    for (const { name } of it.begun[0]?.tools ?? []) {
      expect(offered).toContain(name);
    }
    const { projects } = await stored(workspaceId);
    expect(projects.find((project) => project.id === id)).toMatchObject({
      status: "completed",
      served: [{ projectId }],
    });
  });
});
