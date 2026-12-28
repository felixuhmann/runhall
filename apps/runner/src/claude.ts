import { spawn } from "node:child_process";
import type { ChildProcessByStdio } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { access, mkdir, readFile, realpath } from "node:fs/promises";
import { resolve } from "node:path";
import type { Readable, Writable } from "node:stream";
import { setImmediate as nextTurn, setTimeout as sleep } from "node:timers/promises";
import { query } from "@anthropic-ai/claude-agent-sdk";
import type {
  CanUseTool,
  HookCallback,
  Options,
  SDKAssistantMessageError,
  SDKMessage,
  SDKRateLimitInfo,
} from "@anthropic-ai/claude-agent-sdk";
import { MAC, macCall } from "@company/shared";
import type { DeviceHarness, TurnBegin } from "@company/shared";
import { z } from "zod";
import { threadIn } from "./folder.ts";
import { failed, HarnessFailure, isHarnessFailure } from "./harness.ts";
import type { Harness, TurnIO } from "./harness.ts";
import type { Host } from "./host.ts";
import {
  macCallOf,
  masked,
  maskedDraft,
  maskedHere,
  maskedInput,
  shaOf,
  shownText,
} from "./mask.ts";
import { endAll, treeOf } from "./processes.ts";
import type { Process } from "./processes.ts";
import { asText } from "./render.ts";
import { payerOf, signInOf } from "./sign-in.ts";
import { runhallTools, TOOL_PREFIX } from "./tools.ts";

/** The first version that all of this was tried with. */
export const LOWEST_VERSION = "2.1.358";
/** How long Claude Code may take to end what it does. */
const STOP_MS = 5000;

/** What cannot work here. Everything else of Claude Code stays on and asks as it always does. */
export const DISALLOWED = [
  "Monitor",
  "TaskStop",
  "CronCreate",
  "CronDelete",
  "CronList",
  "ScheduleWakeup",
  "RemoteTrigger",
  "Workflow",
  "EnterWorktree",
  "ExitWorktree",
  "AskUserQuestion",
  "EnterPlanMode",
  "ExitPlanMode",
  "ListAgents",
  "SendMessage",
  "SendToProject",
  "SendToProjectContext",
  "PushNotification",
  "SendUserFile",
  "Agent",
  "Task",
];

const isBefore = (version: string, other: string) =>
  version.localeCompare(other, "en", { numeric: true }) < 0;

async function findProgram({ programs }: Host): Promise<string | null> {
  for (const folder of programs) {
    const program = resolve(folder, "claude");
    if (
      await access(program, constants.X_OK).then(
        () => true,
        () => false,
      )
    ) {
      return program;
    }
  }
  return null;
}

const changed = z.object({
  file_path: z.string().optional(),
  notebook_path: z.string().optional(),
});
/** The state of the file that a call changes. Null for a call that names none. */
async function stampOf(input: object, folder: string): Promise<string | null> {
  const { file_path: file, notebook_path: notebook } = changed.parse(input);
  const path = file ?? notebook;
  if (path === undefined) {
    return null;
  }
  return readFile(resolve(folder, path)).then(
    (content) => createHash("sha256").update(content).digest("hex"),
    (error: unknown) =>
      error instanceof Error && "code" in error && error.code === "ENOENT"
        ? "absent"
        : "unreadable",
  );
}

const CHANGES = new Set(["Edit", "Write", "NotebookEdit"]);

const refused = (
  reason: Extract<HarnessFailure["part"], { kind: "refused" }>["reason"],
  resetsAt?: number,
) =>
  new HarnessFailure(
    {
      kind: "refused",
      reason,
      resetsAt: resetsAt ? new Date(resetsAt * 1000).toISOString() : null,
      isOver: true,
    },
    "The plan or key of Claude Code does not work now: " + reason,
  );

/** Only this wording means it. Other errors about credits are about the plan itself. */
const isThirdParty = (text: string) =>
  /third-party apps now draw from your extra usage/iu.test(text);

/** What the limits of a plan mean for the turn. Null when it goes on. */
function limitOf({ status, isUsingOverage, overageInUse, resetsAt }: SDKRateLimitInfo) {
  if (isUsingOverage || overageInUse) {
    return refused("extra_usage", resetsAt);
  }
  return status === "rejected" ? refused("limit", resetsAt) : null;
}

/** Why Claude Code gave up on a request. */
function failureOf(error: SDKAssistantMessageError, text: string): HarnessFailure {
  if (isThirdParty(text)) {
    return refused("third_party");
  }
  switch (error) {
    case "authentication_failed":
    case "account_on_hold":
    case "verification_required":
    case "cloud_credential_error":
      return refused("signed_out");
    case "billing_error":
      return refused("limit");
    case "rate_limit":
    case "overloaded":
    case "server_error":
    case "unknown":
      return failed("retry", "Claude did not answer: " + error);
    case "oauth_org_not_allowed":
    case "invalid_request":
    case "model_not_found":
    case "max_output_tokens":
      return /too long/iu.test(text)
        ? failed("too_long", "The thread is too long for Claude")
        : failed("failed", "Claude refused the request: " + error);
  }
}

/** One answer of the model while it arrives. */
interface Response {
  text: string;
  calls: Array<{ id: string; name: string; json: string }>;
  input: number;
  output: number;
  stopReason: string | null;
}

/** The kinds of events that a response consists of. The SDK does not export their types. */
const usage = z
  .object({
    input_tokens: z.number().nullish(),
    cache_creation_input_tokens: z.number().nullish(),
    cache_read_input_tokens: z.number().nullish(),
    output_tokens: z.number().nullish(),
  })
  .loose();
const streamed = z.discriminatedUnion("type", [
  z.object({ type: z.literal("message_start"), message: z.object({ usage }) }),
  z.object({
    type: z.literal("content_block_start"),
    content_block: z.union([
      z.object({ type: z.literal("tool_use"), id: z.string(), name: z.string() }),
      z.object({ type: z.string() }),
    ]),
  }),
  z.object({
    type: z.literal("content_block_delta"),
    delta: z.union([
      z.object({ type: z.literal("text_delta"), text: z.string() }),
      z.object({ type: z.literal("input_json_delta"), partial_json: z.string() }),
      z.object({ type: z.string() }),
    ]),
  }),
  z.object({
    type: z.literal("message_delta"),
    delta: z.object({ stop_reason: z.string().nullish() }),
    usage,
  }),
  z.object({ type: z.literal("message_stop") }),
]);
const toolResults = z.array(
  z.union([
    z.object({
      type: z.literal("tool_result"),
      tool_use_id: z.string(),
      is_error: z.boolean().optional(),
      content: z
        .union([z.string(), z.array(z.object({ type: z.string(), text: z.string().optional() }))])
        .default(""),
    }),
    z.object({ type: z.string() }),
  ]),
);
const inputOf = (json: string) => macCall.shape.input.parse(JSON.parse(json || "{}"));

/** Takes the messages of Claude Code apart into the steps and calls of a turn. */
function reading(io: TurnIO, { platform }: Host) {
  const calls = new Map<string, PromiseWithResolvers<boolean>>();
  /** Calls that Runhall refused already. */
  const refusals = new Set<string>();
  /** Those of its own tools, and those that have a result. */
  const own = new Set<string>();
  const done = new Set<string>();
  let open: Response | null = null;
  /** A response without calls. Only what comes next says whether it was the last one. */
  let held: Response | null = null;
  /** Tokens of responses that make no step. */
  let spent = { input: 0, output: 0 };

  /**
   * Claude Code runs a call before the answer that has it is complete. Says once Runhall has the step,
   * or that the call is in none.
   */
  const known = (id: string) => {
    const it = calls.get(id) ?? Promise.withResolvers<boolean>();
    calls.set(id, it);
    return it;
  };

  function send(
    { text, calls: made, input, output }: Response,
    { isLast = false, session = null }: { isLast?: boolean; session?: string | null } = {},
  ) {
    const shown = made.filter(({ name }) => name !== "ToolSearch");
    const tokens = { input: spent.input + input, output: spent.output + output };
    const isNothing = made.length > 0 && shown.length === 0 && !text.trim();
    spent = isNothing ? tokens : { input: 0, output: 0 };
    if (!isNothing) {
      io.step({
        text: masked(text),
        calls: shown.map(({ id, name, json }) => {
          if (name.startsWith(TOOL_PREFIX)) {
            const tool = name.slice(TOOL_PREFIX.length);
            return { callId: id, tool, input: maskedInput(inputOf(json)) };
          }
          own.add(id);
          const call = macCallOf(name, inputOf(json), platform);
          return { callId: id, tool: MAC, input: JSON.stringify(call) };
        }),
        tokens,
        isLast,
        session,
      });
    }
    for (const { id, name } of made) {
      known(id).resolve(name !== "ToolSearch");
    }
  }

  function stream(event: z.infer<typeof streamed>) {
    if (event.type === "message_start") {
      if (held) {
        send(held);
        held = null;
      }
      // The connection broke, and Claude Code asks again.
      for (const { id } of open?.calls ?? []) {
        known(id).resolve(false);
      }
      open = { text: "", calls: [], input: 0, output: 0, stopReason: null };
    }
    if (!open) {
      return;
    }
    if (event.type === "message_start" || event.type === "message_delta") {
      const now = event.type === "message_start" ? event.message.usage : event.usage;
      const read = [now.input_tokens, now.cache_creation_input_tokens, now.cache_read_input_tokens];
      if (read.some((it) => typeof it === "number")) {
        open.input = read.reduce<number>((sum, it) => sum + (it ?? 0), 0);
      }
      open.output = now.output_tokens ?? open.output;
    }
    if (event.type === "message_delta") {
      open.stopReason = event.delta.stop_reason ?? open.stopReason;
    } else if (event.type === "content_block_start" && "id" in event.content_block) {
      const { id, name } = event.content_block;
      open.calls.push({ id, name, json: "" });
    } else if (event.type === "content_block_delta" && "text" in event.delta) {
      open.text += event.delta.text;
      io.draft(maskedDraft(open.text));
    } else if (event.type === "content_block_delta" && "partial_json" in event.delta) {
      const call = open.calls.at(-1);
      if (call) {
        call.json += event.delta.partial_json;
      }
    } else if (event.type === "message_stop") {
      if (open.stopReason === "refusal") {
        throw failed("failed", "Claude refused to answer");
      }
      if (open.calls.length > 0) {
        send(open);
      } else {
        held = open;
      }
      open = null;
    }
  }

  return {
    known: (id: string) => known(id).promise,
    refuse: (id: string) => refusals.add(id),
    stream: (event: unknown) => {
      const { data } = streamed.safeParse(event);
      if (data) {
        stream(data);
      }
    },
    results: (content: unknown) => {
      for (const result of toolResults.safeParse(content).data ?? []) {
        if ("tool_use_id" in result) {
          const { tool_use_id: id, is_error: isError = false, content: given } = result;
          done.add(id);
          const text =
            typeof given === "string"
              ? given
              : given.map((it) => it.text ?? `[${it.type}]`).join("\n");
          void known(id).promise.then((isKnown) => {
            if (isKnown && own.has(id) && !refusals.has(id)) {
              io.did({ callId: id, status: isError ? "failed" : "done", text: shownText(text) });
            }
          });
        }
      }
    },
    /** Whether the last answer is complete and calls nothing. */
    hasAnswer: () => open === null && held !== null,
    /** Whether a call of its own has a result. */
    isDone: (id: string) => done.has(id),
    /** Sends the answer that came before a failure. It may have cost something. */
    keep: () => {
      if (held) {
        send(held);
      }
    },
    /** Claude Code is done. Returns false when it ended without an answer. */
    finish: (session: string | null) => {
      if (held) {
        send(held, { isLast: true, session });
      }
      return held !== null;
    },
  };
}

/** Claude Code of the person, with their own sign-in. `device` is the folder of the device. */
export function claude(host: Host, device: string): Harness {
  /** The turn of each thread, because the next one works in the same folder. */
  const turns = new Map<string, Promise<void>>();

  const optionsFor = async (program: string) =>
    ({
      pathToClaudeCodeExecutable: program,
      permissionMode: "default",
      settingSources: [],
      settings: await signInOf(host),
      settingsDelivery: "initialize",
      strictMcpConfig: true,
      env: {
        ...host.env,
        PATH: host.path,
        CLAUDE_AGENT_SDK_CLIENT_APP: "runhall",
        CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
        CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1",
        // It would answer again in another way, and could run a call twice.
        CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK: "1",
      },
    }) satisfies Options;

  async function report(): Promise<DeviceHarness> {
    const harness = "claude" as const;
    const program = await findProgram(host);
    if (!program) {
      return { state: "missing", harness };
    }
    const version = /\d+\.\d+\.\d+/u.exec((await host.run(program, ["--version"])) ?? "")?.[0];
    if (!version || isBefore(version, LOWEST_VERSION)) {
      return { state: "outdated", harness, version: version ?? "unknown", needs: LOWEST_VERSION };
    }
    const over = Promise.withResolvers<void>();
    const asking = query({
      // It never asks the model anything.
      prompt: (async function* () {
        await over.promise;
        yield* [];
      })(),
      options: { ...(await optionsFor(program)), cwd: device, persistSession: false },
    });
    try {
      const { account, models } = await Promise.race([
        asking.initializationResult(),
        sleep(60_000, undefined, { ref: false }).then(() => {
          throw new Error("Claude Code did not start");
        }),
      ]);
      const payer = payerOf(account);
      return payer
        ? {
            state: "ready",
            harness,
            ...payer,
            models: models.map(({ value, displayName }) => ({
              name: value,
              title: maskedHere(displayName),
              contextWindow: null,
            })),
          }
        : { state: "signed_out", harness };
    } catch {
      return { state: "signed_out", harness };
    } finally {
      over.resolve();
      asking.close();
    }
  }

  /** Returns false when the session is gone that the turn should go on with. */
  async function work(begin: TurnBegin, io: TurnIO): Promise<boolean> {
    const program = await findProgram(host);
    if (!program) {
      throw refused("signed_out");
    }
    // Without tools of its own it needs no folder, and leaves that of the thread to the next turn.
    const made = begin.own ? threadIn(device, begin.conversationId) : device;
    await mkdir(made, { recursive: true, mode: 0o700 });
    const folder = await realpath(made);
    const turn = reading(io, host);
    let child: ChildProcessByStdio<Writable, Readable, null> | undefined;
    let problem: HarnessFailure | null = null;
    /** Only the first time, because Runhall hears the whole reason at the end. */
    let isTold = false;
    /** Where each call runs. A command can move those after it into another folder. */
    const folders = new Map<string, string>();
    /** What its commands started. One that has ended is no longer the parent of what it left behind. */
    const started = new Map<number, Process>();
    const note = async () => {
      const found = child?.pid ? await treeOf(host, child.pid) : [];
      for (const it of found) {
        started.set(it.pid, it);
      }
    };
    /** Looks often at first, because most commands are short. */
    async function follow(callId: string) {
      for (let wait = 25; !turn.isDone(callId) && !io.signal.aborted; wait *= 1.5) {
        await note();
        await sleep(Math.min(wait, 2000), undefined, { ref: false });
      }
    }

    /** Once the turn is over, any answer would have Claude ask its model once more before it ends. */
    const unlessOver = <T>(answer: Promise<T>): Promise<T> =>
      answer.catch((error: unknown) => {
        if (io.signal.aborted) {
          return Promise.withResolvers<never>().promise;
        }
        throw error;
      });

    const canUseTool: CanUseTool = async (tool, input, { toolUseID: callId, agentID }) => {
      // Runhall asks about these itself.
      if (tool.startsWith(TOOL_PREFIX)) {
        return { behavior: "allow" };
      }
      const no = (message: string) => {
        turn.refuse(callId);
        return { behavior: "deny" as const, message };
      };
      const place = folders.get(callId);
      if (agentID || place === undefined || !(await turn.known(callId))) {
        return no("This cannot run here.");
      }
      const stamp = () => (CHANGES.has(tool) ? stampOf(input, place) : Promise.resolve(null));
      const before = await stamp();
      const { isAllowed, message } = await unlessOver(
        io.ask({
          callId,
          sha: shaOf(input, place),
          stamp: before,
          folder: place === folder ? null : maskedHere(place),
        }),
      );
      if (!isAllowed) {
        return no(message);
      }
      if ((await stamp()) !== before) {
        const text = "The file changed at this moment. Nothing was done.";
        io.did({ callId, status: "not_run", text });
        return no(text);
      }
      if (io.signal.aborted) {
        return Promise.withResolvers<never>().promise;
      }
      void follow(callId);
      return { behavior: "allow" };
    };
    const place: HookCallback = (input) => {
      if (input.hook_event_name === "PreToolUse") {
        folders.set(input.tool_use_id, input.cwd);
      }
      return Promise.resolve({});
    };
    /** Comes once all calls of an answer are over, right before Claude would ask its model again. */
    const goOn: HookCallback = async () => {
      // What came before this is read by then.
      await nextTurn();
      return problem || io.signal.aborted ? { continue: false } : {};
    };

    const { resume } = begin;
    const text = asText(begin.prompt.slice(resume?.from ?? 0));
    const ready = Promise.withResolvers<void>();
    const over = Promise.withResolvers<void>();
    const own = await optionsFor(program);
    if (io.signal.aborted) {
      return true;
    }
    const options: Options = {
      ...own,
      cwd: folder,
      model: begin.model,
      systemPrompt: { type: "preset", preset: "claude_code", append: begin.instructions },
      disallowedTools: DISALLOWED,
      canUseTool,
      hooks: { PreToolUse: [{ hooks: [place] }], PostToolBatch: [{ hooks: [goOn] }] },
      includePartialMessages: true,
      // Nobody typed a command or a mention of a file into this.
      verbatimPrompts: true,
      // The session that it goes on from stays as it is, for the case that this turn is lost.
      ...(resume && { resume: resume.session, forkSession: true }),
      ...(!begin.own && { tools: [], persistSession: false }),
      ...(begin.tools.length > 0 && {
        mcpServers: {
          runhall: runhallTools(begin.tools, turn.known, (callId) => unlessOver(io.result(callId))),
        },
      }),
      spawnClaudeCodeProcess: ({ command, args, cwd, env }) => {
        child = spawn(command, args, {
          cwd,
          env,
          detached: true,
          stdio: ["pipe", "pipe", "ignore"],
        });
        return child;
      },
    };
    const asking = query({
      prompt: (async function* () {
        // The SDK keeps what it gets sooner, and would hand it over after Stop.
        await Promise.race([ready.promise, over.promise]);
        if (io.signal.aborted) {
          return;
        }
        yield {
          type: "user" as const,
          message: { role: "user" as const, content: text },
          parent_tool_use_id: null,
        };
        await over.promise;
      })(),
      options,
    });
    // `asking` itself says why it did not start.
    void asking
      .initializationResult()
      .catch(() => undefined)
      .then(() => {
        ready.resolve();
      });

    /** Its commands have process groups of their own and would outlive it. */
    async function end() {
      const root = child?.pid;
      await note();
      const ended = new Promise((done) => {
        child?.once("exit", done);
      });
      const limit = sleep(STOP_MS, undefined, { ref: false });
      await Promise.race([asking.interrupt().catch(() => undefined), limit]);
      over.resolve();
      asking.close();
      if (root && child?.exitCode === null) {
        await Promise.race([ended, limit]);
        await note();
      }
      await endAll(host, [...started.values()]);
    }
    let ending: Promise<void> | undefined;
    const stop = () => {
      ending ??= end();
    };
    io.signal.addEventListener("abort", stop, { once: true });

    try {
      for await (const message of asking) {
        problem = reasonOf(problem, read(message, turn, begin));
        if (problem?.part.kind === "refused" && !isTold) {
          isTold = true;
          const { reason, resetsAt } = problem.part;
          io.refused({ reason, resetsAt });
        }
        // After calls, `goOn` ends it, and what became of them is still said.
        const isRetry = message.type === "system" && message.subtype === "api_retry";
        if (problem && (isRetry || (problem.part.reason === "extra_usage" && turn.hasAnswer()))) {
          throw problem;
        }
        if (message.type === "result") {
          if (
            message.subtype !== "success" &&
            message.startup_failure_reason === "resume_target_not_found"
          ) {
            return false;
          }
          if (problem) {
            throw problem;
          }
          if (message.subtype !== "success" || message.is_error) {
            throw failed("retry", "Claude Code ended with an error");
          }
          if (!turn.finish(begin.own ? message.session_id : null)) {
            throw failed("failed", "Claude Code ended without an answer");
          }
          return true;
        }
      }
      throw failed("retry", "Claude Code ended early");
    } catch (error) {
      stop();
      turn.keep();
      throw isHarnessFailure(error) ? error : failed("retry", "Claude Code broke off");
    } finally {
      io.signal.removeEventListener("abort", stop);
      over.resolve();
      asking.close();
      await ending;
    }
  }

  return {
    name: "claude",
    report,
    run: async (begin, io) => {
      if (!begin.own) {
        await work(begin, io);
        return;
      }
      const { conversationId } = begin;
      const before = turns.get(conversationId);
      const now = (async () => {
        await before;
        if (!io.signal.aborted && !(await work(begin, io))) {
          await work({ ...begin, resume: null }, io);
        }
      })();
      const settled = now.catch(() => undefined);
      turns.set(conversationId, settled);
      await now.finally(() => {
        if (turns.get(conversationId) === settled) {
          turns.delete(conversationId);
        }
      });
    },
  };
}

/**
 * What a refused request says last is less exact than its limit, unless it is the refusal as an app of
 * someone else.
 */
const reasonOf = (before: HarnessFailure | null, now: HarnessFailure | null) =>
  now && (before?.part.kind !== "refused" || now.part.reason === "third_party") ? now : before;

/** Reads one message. Throws what ends the turn at once, and returns what ends it soon. */
function read(
  message: SDKMessage,
  turn: ReturnType<typeof reading>,
  { tools }: TurnBegin,
): HarnessFailure | null {
  if (message.type === "rate_limit_event") {
    return limitOf(message.rate_limit_info);
  } else if (message.type === "system" && message.subtype === "init") {
    const missing = tools.find(({ name }) => !message.tools.includes(TOOL_PREFIX + name));
    if (missing) {
      throw failed("failed", "Claude Code did not take the tool " + missing.name);
    }
  } else if (message.type === "system" && message.subtype === "api_retry") {
    if (message.usage_limit) {
      // It would wait for hours by itself.
      throw refused("limit", message.usage_limit.resets_at);
    }
    // The first one comes with a renewed sign-in.
    if (message.error === "authentication_failed" && message.attempt > 1) {
      throw refused("signed_out");
    }
  } else if (message.type === "stream_event" && message.parent_tool_use_id === null) {
    turn.stream(message.event);
  } else if (message.type === "user" && message.parent_tool_use_id === null) {
    turn.results(message.message.content);
  } else if (message.type === "assistant" && message.error) {
    const { content } = message.message;
    return failureOf(
      message.error,
      content.flatMap((it) => (it.type === "text" ? [it.text] : [])).join("\n"),
    );
  }
  return null;
}
