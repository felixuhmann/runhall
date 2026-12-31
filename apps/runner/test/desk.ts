import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type {
  HarnessName,
  PlanFailure,
  TurnBegin,
  TurnPart,
  TurnPicture,
  TurnUsage,
} from "@company/shared";
import { onTestFinished } from "vite-plus/test";
import { z } from "zod";
import { signInsIn } from "../src/chatgpt/login.ts";
import { claude } from "../src/harnesses/claude/index.ts";
import { codex } from "../src/harnesses/codex/index.ts";
import { isHarnessFailure } from "../src/harnesses/harness.ts";
import type { Harness } from "../src/harnesses/harness.ts";
import { createMasker } from "../src/masking/masker.ts";
import { offerOf } from "../src/turns/reports.ts";
import { harnessTurn } from "../src/turns/turn.ts";
import type { TurnLine } from "../src/turns/turn.ts";
import { startAnthropic } from "./anthropic.ts";
import type { Answer, Tokens } from "./anthropic.ts";
import { claudeHost } from "./claude.ts";
import { codexHost, installRunner, signedIn } from "./codex.ts";
import { MODELS, startOpenAi } from "./openai.ts";
import type { OpenAiAnswer } from "./openai.ts";

export type Verdict = "allow" | "deny";
export type Said = TurnPart | { kind: "draft"; text: string };

const searchTool = {
  name: "search_pages",
  description: "Finds pages",
  inputSchema: {
    type: "object",
    properties: { query: { type: "string" } },
    required: ["query"],
  },
};

export interface DeskOptions {
  settings?: object;
  env?: Record<string, string>;
  verdict?: (callId: string) => Verdict | Promise<Verdict>;
  found?: (callId: string) => Promise<TurnBegin["prompt"][number]>;
  /** What each of its results shows. */
  picture?: TurnPicture | null;
  /** Of the test itself where several run at the same time. */
  finished?: typeof onTestFinished;
}

async function newHome(finished: typeof onTestFinished, stop: () => void) {
  const home = await realpath(await mkdtemp(resolve(tmpdir(), "runhall-harness-")));
  finished(async () => {
    stop();
    await rm(home, { recursive: true, force: true, maxRetries: 5 });
  });
  return home;
}

/** Takes the place of Runhall for one thread. It hears only what leaves the computer. */
function runhall(
  name: HarnessName,
  { model, harness, home }: { model: string; harness: Harness; home: string },
  {
    verdict = () => "deny",
    found = (callId) => Promise.resolve({ type: "text", value: "Found " + callId }),
    picture = null,
  }: DeskOptions,
) {
  const masker = createMasker(() => signInsIn(home));
  const begin: TurnBegin = {
    conversationId: randomUUID(),
    harness: name,
    model,
    instructions: "Be kind.",
    prompt: [{ role: "user", content: [{ type: "text", text: "/help me with @notes" }] }],
    pictures: [],
    tools: [searchTool],
    own: true,
    resume: null,
  };
  /** Runs a turn. Runhall answers its calls at once. With `isClosing` it wants the turn to end already. */
  function turn(change: Partial<TurnBegin> = {}, isClosing = false) {
    const said: Array<Said> = [];
    const usages: Array<TurnUsage> = [];
    const stop = new AbortController();
    const closing = new AbortController();
    if (isClosing) {
      closing.abort();
    }
    const untilStop = () =>
      new Promise<never>((_, fail) => {
        stop.signal.addEventListener("abort", () => {
          fail(new Error("Over"));
        });
      });
    const line: TurnLine = {
      closing: closing.signal,
      signal: stop.signal,
      draft: (text) => said.push({ kind: "draft", text }),
      step: (step) => said.push({ kind: "step", ...step }),
      did: (did) => said.push({ kind: "did", ...did }),
      usage: (models) => usages.push(models),
      refused: (refusal) => said.push({ kind: "refused", ...refusal, isOver: false }),
      result: async (callId) => ({
        output: await Promise.race([found(callId), untilStop()]),
        picture,
      }),
      ask: async (asks) => {
        said.push({ kind: "asks", ...asks });
        const isAllowed =
          (await Promise.race([Promise.resolve(verdict(asks.callId)), untilStop()])) === "allow";
        return { callId: asks.callId, isAllowed, message: isAllowed ? "" : "It waits." };
      },
    };
    const outcome = harness
      .run({ ...begin, ...change }, harnessTurn(line, { masker, platform: "macos" }))
      .then(
        () => null,
        (error: unknown) => (isHarnessFailure(error) ? error.part : error),
      );
    const steps = () => said.flatMap((it) => (it.kind === "step" ? [it] : []));
    return { said, steps, usages, outcome, stop, closing };
  }
  return { harness: { ...harness, report: () => offerOf(harness, masker) }, begin, turn };
}

const answering = <T>(script: Array<T> | (() => T), last: T) => {
  const answers = typeof script === "function" ? null : [...script];
  return () => (typeof script === "function" ? script() : (answers?.shift() ?? last));
};
const over: Same = { text: "Nothing is left in the script." };

/** The real Claude Code against a stand-in for Anthropic's API. */
export async function claudeDesk(
  script: Array<Answer> | (() => Answer),
  options: DeskOptions = {},
) {
  const { settings = {}, env = {}, finished = onTestFinished } = options;
  const api = await startAnthropic(answering(script, asClaude(over)));
  const home = await newHome(finished, api.stop);
  const host = await claudeHost(home, api.url, settings);
  const harness = claude({ ...host, env: { ...host.env, ...env } }, home);
  const desk = runhall("claude", { model: "sonnet", harness, home }, options);
  return { ...desk, home, api, folder: resolve(home, "threads", desk.begin.conversationId) };
}

/** The real Codex against a stand-in for OpenAI. */
export async function codexDesk(
  script: Array<OpenAiAnswer> | (() => OpenAiAnswer),
  options: DeskOptions = {},
) {
  const { env = {}, finished = onTestFinished } = options;
  const api = await startOpenAi(answering(script, asCodex(over)));
  const home = await newHome(finished, api.stop);
  const host = await codexHost(home, api);
  await installRunner(home);
  await signedIn(home, api);
  const harness = codex({ ...host, env: { ...host.env, ...env } }, home);
  const desk = runhall("codex", { model: MODELS[0]?.slug ?? "", harness, home }, options);
  return { ...desk, home, api, folder: resolve(home, "threads", desk.begin.conversationId) };
}

/** What a model does, whichever it is. A command names the paths that it needs beyond its folder. */
export type Act =
  | { search: string }
  /** Writes a page of the workspace with this title. */
  | { page: string }
  /** Any other tool of Runhall. */
  | { tool: string; input: object }
  | { read: string }
  | { run: string; reads?: Array<string>; writes?: Array<string> }
  | { write: string; content: string }
  /** One whole line of a file. */
  | { edit: string; old: string; next: string };
type Refuses = Exclude<PlanFailure, "extra_usage">;
export interface Same {
  text?: string | Array<string>;
  acts?: Array<Act>;
  /** Codex starts them side by side, as Claude Code does by itself where that is safe. */
  isAtOnce?: boolean;
  /** Codex asks its model again after the first of them, while its script does the others. */
  yields?: boolean;
  tokens?: Tokens;
  /** Its provider refuses it because of the plan. */
  refuses?: Refuses;
  /** Its connection breaks after its text and calls. */
  isLost?: boolean;
  /** Waits for this before it ends. */
  until?: Promise<unknown>;
}
/** The settings of someone whose plan pays for Claude Code. That of Codex always pays. */
export const onPlan = { env: { CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-dummy" } };

const pageOf = (title: string) => ({ title, body: "Costs fell.", readers: "everyone" });
type Ours = Extract<Act, { search: string } | { page: string } | { tool: string }>;
const isOurs = (act: Act): act is Ours => "search" in act || "page" in act || "tool" in act;
/** The name and input of a tool of Runhall. */
const ourCall = (act: Ours): [string, object] => {
  if ("tool" in act) {
    return [act.tool, act.input];
  }
  return "search" in act
    ? ["search_pages", { query: act.search }]
    : ["write_page", pageOf(act.page)];
};
const claudeCall = (act: Act): [string, object] => {
  if (isOurs(act)) {
    const [name, input] = ourCall(act);
    return ["mcp__runhall__" + name, input];
  }
  if ("read" in act) {
    return ["Read", { file_path: act.read }];
  }
  if ("run" in act) {
    return ["Bash", { command: act.run }];
  }
  return "edit" in act
    ? ["Edit", { file_path: act.edit, old_string: act.old, new_string: act.next }]
    : ["Write", { file_path: act.write, content: act.content }];
};
const claudeRefusals: Record<Refuses, Answer> = {
  signed_out: { status: 401, error: { type: "authentication_error", message: "Invalid token" } },
  limit: {
    status: 429,
    error: { type: "rate_limit_error", message: "Used up" },
    headers: {
      "anthropic-ratelimit-unified-status": "rejected",
      "anthropic-ratelimit-unified-reset": "1900000000",
      "anthropic-ratelimit-unified-representative-claim": "five_hour",
    },
  },
  third_party: {
    status: 400,
    error: {
      type: "invalid_request_error",
      message: "Third-party apps now draw from your extra usage, not your plan limits.",
    },
  },
};
export const asClaude = ({ acts = [], isAtOnce: _, yields: __, refuses, ...rest }: Same): Answer =>
  refuses ? { ...claudeRefusals[refuses], ...rest } : { ...rest, calls: acts.map(claudeCall) };

/** What Codex writes to call its command tool. */
export const command = (
  cmd: string,
  {
    reads: read = [],
    writes: write = [],
    ...more
  }: { reads?: Array<string>; writes?: Array<string> } & Record<
    string,
    string | number | Array<string>
  > = {},
) =>
  `tools.exec_command(${JSON.stringify({
    cmd,
    ...([read, write].flat().length > 0 && {
      sandbox_permissions: "with_additional_permissions",
      additional_permissions: { file_system: { read, write } },
      justification: "The test needs it",
    }),
    ...more,
  })})`;
export const patch = (...lines: Array<string>) =>
  `tools.apply_patch(${JSON.stringify(["*** Begin Patch", ...lines, "*** End Patch"].join("\n"))})`;
/** One call after the other, whatever comes of each. */
export const script = (...calls: Array<string>) =>
  calls.map((it) => `try { text(await ${it}); } catch (error) { text(String(error)); }`).join("\n");
/** What Codex writes for a call. It runs the example in the description of a tool as it stands there. */
function passedOn(act: Act, asked: object) {
  const name = "tool" in act ? act.tool : "";
  const [example] =
    new RegExp(`\\{ const lines = \\(await tools\\.${name}\\(.*?text\\(lines.*?\\}`, "u").exec(
      JSON.stringify(asked),
    ) ?? [];
  const call = example
    ? `(async () => ${z.string().parse(JSON.parse(`"${example}"`))})()`
    : `${codexCall(act)}.then(text)`;
  return `${call}.catch((error) => text(String(error)))`;
}

/**
 * Codex lets its model go on after ten seconds, and a command ends with the answer. This is the
 * longest that it can wait, so that a test does not depend on how fast the computer is.
 */
const PATIENCE_MS = 30_000;
const patiently = (code: string) =>
  `// @exec: ${JSON.stringify({ yield_time_ms: PATIENCE_MS })}\n${code}`;

const codexCall = (act: Act) => {
  if (isOurs(act)) {
    const [name, input] = ourCall(act);
    return `tools.${name}(${JSON.stringify(input)})`;
  }
  if ("read" in act) {
    return command("cat " + act.read);
  }
  if ("run" in act) {
    return command(act.run, { ...act, yield_time_ms: PATIENCE_MS });
  }
  return "edit" in act
    ? patch(`*** Update File: ${act.edit}`, "@@", "-" + act.old, "+" + act.next)
    : patch(`*** Add File: ${act.write}`, ...act.content.split("\n").map((it) => "+" + it));
};
const codexRefusals: Record<Refuses, OpenAiAnswer> = {
  signed_out: { status: 401, error: { code: "subscription_sharing_invalid_user", message: "No" } },
  limit: {
    status: 429,
    error: { code: "subscription_sharing_usage_limit_exceeded", message: "No" },
  },
  third_party: {
    status: 403,
    error: { code: "subscription_sharing_user_not_eligible", message: "No" },
  },
};
export const asCodex = (
  { acts = [], isAtOnce, yields, refuses, ...rest }: Same,
  asked: object = {},
): OpenAiAnswer =>
  refuses
    ? { ...codexRefusals[refuses], ...rest }
    : {
        ...rest,
        ...(acts.length > 0 && {
          code: patiently(
            isAtOnce
              ? `await Promise.all([${acts.map((act) => passedOn(act, asked)).join()}]);`
              : acts
                  .map((act) => `await ${passedOn(act, asked)};`)
                  .join(yields ? "\nyield_control();\n" : "\n"),
          ),
          calls: acts.map((act) => (isOurs(act) ? ourCall(act) : ["exec_command", act])),
        }),
      };

/** Both harnesses, for all that has to be the same. */
export const harnesses = {
  claude: (answers: Array<Same> | (() => Same), options?: DeskOptions) => {
    const next = answering(answers, over);
    return claudeDesk(() => asClaude(next()), options);
  },
  codex: (answers: Array<Same> | (() => Same), options?: DeskOptions) => {
    const next = answering(answers, over);
    return codexDesk(() => asCodex(next()), options);
  },
};

/** A command that writes into `beat` as long as it runs. The sandbox of Linux hides its number. */
export const BEATS = "while sleep 0.1; do echo x >> beat; done";
/** Whether that one has begun, and whether it goes on. */
export async function beatsIn(folder: string): Promise<"none" | "goes on" | "over"> {
  const beats = () => readFile(resolve(folder, "beat"), "utf8").catch(() => "");
  const before = await beats();
  await sleep(1000);
  return before === "" ? "none" : before === (await beats()) ? "over" : "goes on";
}

export const forever = () => Promise.withResolvers<never>().promise;

/** The tokens of these steps together, for input and output. */
export const costOf = (steps: Array<Pick<Extract<TurnPart, { kind: "step" }>, "tokens">>) =>
  steps.reduce<[number, number]>(
    ([input, output], { tokens }) => [input + (tokens.input ?? 0), output + (tokens.output ?? 0)],
    [0, 0],
  );

/** All that Runhall hears, in order, without the IDs. Codex makes a step of each call. */
export const heard = (said: Array<Said>) =>
  said.flatMap((it) =>
    it.kind === "step"
      ? [...(it.text ? [it.text] : []), ...it.calls.map(({ tool }) => "calls " + tool)]
      : it.kind === "asks"
        ? ["asks"]
        : it.kind === "did"
          ? [it.status]
          : [],
  );
