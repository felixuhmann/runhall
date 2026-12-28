import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { endpoints } from "@company/shared";
import type { ThreadModel, TurnBegin } from "@company/shared";
import { expect, vi } from "vite-plus/test";
import { claude } from "../../runner/src/claude.ts";
import type { Harness } from "../../runner/src/harness.ts";
import { startAnthropic } from "../../runner/test/anthropic.ts";
import type { Answer } from "../../runner/test/anthropic.ts";
import { claudeHost } from "../../runner/test/claude.ts";
import { cleanups, startDevice, startDeviceProcess } from "./devices.ts";
import { found, helperOf, person, read } from "./harness.ts";
import type { Target } from "./harness.ts";

export const claudeOn = (deviceId: string): ThreadModel => ({
  deviceId,
  harness: "claude",
  model: "sonnet",
});

/**
 * Mira with the real Claude Code on a computer of her own. Its model gives the answers of `script`,
 * one to each request. A test can kill a runner that `isApart`.
 */
export async function claudeDesk(
  script: Array<Answer>,
  { origin, settings, isApart = false }: { origin: string; settings?: object; isApart?: boolean },
) {
  const home = await realpath(await mkdtemp(resolve(tmpdir(), "runhall-claude-")));
  const answers = [...script];
  const api = await startAnthropic(
    () => answers.shift() ?? { text: "Nothing is left in the script." },
  );
  cleanups.push(async () => {
    api.stop();
    await rm(home, { recursive: true, force: true, maxRetries: 5 });
  });
  const harness = claude(await claudeHost(home, api.url, settings), home);
  const begun: Array<TurnBegin> = [];
  const mira = await person("Mira");
  const workspaceId = await found(mira);
  const agentId = await helperOf(mira, workspaceId);
  const harnesses: Array<Harness> = [
    {
      ...harness,
      run: (begin, io) => {
        begun.push(begin);
        return harness.run(begin, io);
      },
    },
  ];
  const connect = () => startDevice(mira, workspaceId, { origin, harnesses });
  const apart = isApart
    ? await startDeviceProcess(mira, workspaceId, { origin, model: [api.url, home] })
    : null;
  const device = apart ?? (await connect());
  const restart = () => (apart ?? expect.unreachable("Its runner is no process")).restart();
  const untilOffered = (count: number) =>
    vi.waitFor(
      async () => {
        const { devices } = await mira.ask(endpoints.modelChoices, { workspaceId }, null);
        expect(devices.filter(({ harnesses }) => harnesses.length)).toHaveLength(count);
      },
      { timeout: 30_000, interval: 200 },
    );
  await untilOffered(1);

  /** A thread that does not exist yet, and its folder on the computer. */
  async function newThread() {
    const target = { workspaceId, conversationId: randomUUID() };
    const folder = resolve(home, "threads", target.conversationId);
    await mkdir(folder, { recursive: true });
    return { target, folder };
  }
  const ask = (target: Target, question = "Please do it") =>
    mira.ask(endpoints.ask, target, {
      agentId,
      shared: false,
      question,
      files: [],
      skills: [],
      model: claudeOn(device.requestId),
    });
  /** The cards of the thread as a person sees them, the oldest first. */
  const cards = async (target: Target) => (await read(mira, target)).requests;
  const decide = async (target: Target, decision: "allow" | "decline") => {
    const open = (await cards(target)).find(({ state }) => state === "open");
    await mira.ask(
      endpoints.decide,
      { workspaceId, requestId: open?.id ?? "" },
      decision === "allow" ? { decision, allowance: "once" } : { decision, reason: null },
    );
  };
  return {
    mira,
    home,
    workspaceId,
    agentId,
    api,
    answers,
    begun,
    device,
    connect,
    restart,
    untilOffered,
    newThread,
    ask,
    cards,
    decide,
  };
}
