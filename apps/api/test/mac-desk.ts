import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { api, endpoints } from "@company/shared";
import type { DeviceModel, TurnBegin } from "@company/shared";
import { expect, vi } from "vite-plus/test";
import { claude } from "../../runner/src/harnesses/claude/index.ts";
import { codex } from "../../runner/src/harnesses/codex/index.ts";
import type { Harness } from "../../runner/src/harnesses/harness.ts";
import { startAnthropic } from "../../runner/test/anthropic.ts";
import type { Answer } from "../../runner/test/anthropic.ts";
import { claudeHost } from "../../runner/test/claude.ts";
import { codexHost, installRunner, signedIn } from "../../runner/test/codex.ts";
import { asClaude, asCodex } from "../../runner/test/desk.ts";
import type { Same } from "../../runner/test/desk.ts";
import { MODELS, startOpenAi } from "../../runner/test/openai.ts";
import type { OpenAiAnswer } from "../../runner/test/openai.ts";
import { cleanups, startDevice, startDeviceProcess } from "./devices.ts";
import { found, helperOf, person, read } from "./harness.ts";
import type { Target } from "./harness.ts";

interface Options {
  origin: string;
  /** Of its person, for Claude Code. */
  settings?: object;
  isApart?: boolean;
  /** What the end of each turn waits for, as for a slow command. */
  untilEnd?: Promise<void>;
}
interface StandIn {
  url: string;
  asked: Array<object>;
  stop: () => void;
}
interface Tool<Api extends StandIn> {
  api: Api;
  harness: Harness;
  model: Omit<DeviceModel, "deviceId">;
}

const withClaude = (settings?: object) => async (next: () => Answer, home: string) => {
  const api = await startAnthropic(next);
  const harness = claude(await claudeHost(home, api.url, settings), home);
  return { api, harness, model: { harness: "claude", model: "sonnet" } as const };
};

async function withCodex(next: (asked: object) => OpenAiAnswer, home: string) {
  const api = await startOpenAi(next);
  const harness = codex(await codexHost(home, api), home);
  await installRunner(home);
  await signedIn(home, api);
  return { api, harness, model: { harness: "codex", model: MODELS[0]?.slug ?? "" } as const };
}

export const claudeDesk = (script: Array<Answer>, options: Options) =>
  macDesk(script, withClaude(options.settings), options);

export const codexDesk = (script: Array<OpenAiAnswer>, options: Options) =>
  macDesk(script, withCodex, options);

/** Both coding tools, for all that has to be the same. */
export const macDesks = {
  claude: (script: Array<Same>, options: Options) =>
    macDesk(
      script,
      (next, home) => withClaude(options.settings)(() => asClaude(next()), home),
      options,
    ),
  codex: (script: Array<Same>, options: Options) =>
    macDesk(script, (next, home) => withCodex((asked) => asCodex(next(), asked), home), options),
};
export type MacDesk = Awaited<ReturnType<(typeof macDesks)[keyof typeof macDesks]>>;

/**
 * Mira with the real coding tool on a computer of her own. Its model gives the answers of `script`,
 * one to each request. A test can kill a runner that `isApart`.
 */
async function macDesk<Given extends Answer | OpenAiAnswer | Same, Api extends StandIn>(
  script: Array<Given>,
  open: (next: () => Given | { text: string }, home: string) => Promise<Tool<Api>>,
  { origin, isApart = false, untilEnd }: Options,
) {
  const home = await realpath(await mkdtemp(resolve(tmpdir(), "runhall-mac-")));
  const answers = [...script];
  const {
    api: provider,
    harness,
    model,
  } = await open(() => answers.shift() ?? { text: "Nothing is left in the script." }, home);
  cleanups.push(async () => {
    provider.stop();
    await rm(home, { recursive: true, force: true, maxRetries: 5 });
  });
  const begun: Array<TurnBegin> = [];
  const mira = await person("Mira");
  const workspaceId = await found(mira);
  const agentId = await helperOf(mira, workspaceId);
  const harnesses: Array<Harness> = [
    {
      ...harness,
      run: async (begin, io) => {
        begun.push(begin);
        try {
          return await harness.run(begin, io);
        } finally {
          await untilEnd;
        }
      },
    },
  ];
  const connect = () => startDevice(mira, workspaceId, { origin, harnesses });
  const apart = isApart
    ? await startDeviceProcess(mira, workspaceId, {
        origin,
        model: [provider.url, home, model.harness],
      })
    : null;
  const device = apart ?? (await connect());
  /** The runner as a process, which a test can kill or freeze. */
  const runner = () => apart ?? expect.unreachable("Its runner is no process");
  const untilOffered = (count: number) =>
    vi.waitFor(
      async () => {
        const { devices } = await mira.ask(api.models.listChoices, { workspaceId }, null);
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
  const modelOn = (deviceId: string): DeviceModel => ({ ...model, deviceId });
  const ask = (target: Target, question = "Please do it") =>
    mira.ask(endpoints.ask, target, {
      agentId,
      shared: false,
      question,
      files: [],
      skills: [],
      model: modelOn(device.requestId),
    });
  /** The cards of the thread as a person sees them, the oldest first. */
  const cards = async (target: Target) => (await read(mira, target)).requests;
  const decide = async (target: Target, decision: "allow" | "decline") => {
    const open = (await cards(target)).find(({ state }) => state === "open");
    await mira.ask(
      api.requests.decide,
      { workspaceId, requestId: open?.id ?? "" },
      decision === "allow" ? { decision, allowance: "once" } : { decision, reason: null },
    );
  };
  return {
    mira,
    home,
    workspaceId,
    agentId,
    api: provider,
    answers,
    begun,
    device,
    connect,
    runner,
    modelOn,
    untilOffered,
    newThread,
    ask,
    cards,
    decide,
  };
}
