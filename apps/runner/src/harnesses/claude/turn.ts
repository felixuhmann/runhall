import { spawn } from "node:child_process";
import type { ChildProcessByStdio } from "node:child_process";
import { mkdir, realpath } from "node:fs/promises";
import type { Readable, Writable } from "node:stream";
import { setImmediate as nextTurn, setTimeout as sleep } from "node:timers/promises";
import { query } from "@anthropic-ai/claude-agent-sdk";
import type { Options, SDKResultMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { TurnBegin } from "@company/shared";
import { threadIn } from "../../device/folder.ts";
import type { Host } from "../../system/host.ts";
import { startedBy } from "../../system/processes.ts";
import type { Processes } from "../../system/processes.ts";
import { endingOf } from "../ending.ts";
import type { Ending } from "../ending.ts";
import { closed, failed, isHarnessFailure } from "../harness.ts";
import type { HarnessFailure, HarnessTurn } from "../harness.ts";
import { asText } from "../history.ts";
import { pictureParts } from "../pictures.ts";
import { countingUsage } from "../usage.ts";
import { payerOf } from "./account.ts";
import { reasonOf } from "./failures.ts";
import { DISALLOWED, optionsFor } from "./options.ts";
import { permissionsFor } from "./permissions.ts";
import { read, reading } from "./reader.ts";
import type { Reading } from "./reader.ts";
import { runhallTools } from "./tools.ts";

/** How long Claude Code may take to end what it does. */
const STOP_MS = 5000;

type Asking = ReturnType<typeof query>;
type Program = ChildProcessByStdio<Writable, Readable, null>;
type Block = Exclude<SDKUserMessage["message"]["content"], string>[number];

/** Without tools of its own it needs no folder, and leaves that of the thread to the next turn. */
async function folderFor({ own, conversationId }: TurnBegin, device: string) {
  const folder = own ? threadIn(device, conversationId) : device;
  await mkdir(folder, { recursive: true, mode: 0o700 });
  return realpath(folder);
}

const messageOf = ({ prompt, resume, pictures }: TurnBegin): SDKUserMessage => ({
  type: "user",
  message: {
    role: "user",
    content: [
      { type: "text", text: asText(prompt.slice(resume?.from ?? 0)) },
      ...pictureParts<Block>(pictures, {
        text: (its) => ({ type: "text", text: its }),
        picture: (data) => ({
          type: "image",
          source: { type: "base64", media_type: "image/jpeg", data },
        }),
      }),
    ],
  },
  parent_tool_use_id: null,
});

/** What is different for this turn. */
const turnOptions = (
  { model, instructions, resume, own, tools }: TurnBegin,
  folder: string,
  { known, result }: { known: Reading["known"]; result: HarnessTurn["result"] },
): Options => ({
  cwd: folder,
  model,
  systemPrompt: { type: "preset", preset: "claude_code", append: instructions },
  disallowedTools: DISALLOWED,
  includePartialMessages: true,
  // Nobody typed a command or a mention of a file into this.
  verbatimPrompts: true,
  // The session that it goes on from stays as it is, for the case that this turn is lost.
  ...(resume && { resume: resume.session, forkSession: true }),
  ...(!own && { tools: [], persistSession: false }),
  ...(tools.length > 0 && { mcpServers: { runhall: runhallTools(tools, known, result) } }),
});

/** Ends Claude Code. Its commands have process groups of their own and would outlive it. */
async function shutDown(
  asking: Asking,
  { child, processes, over }: { child?: Program; processes: Processes; over: () => void },
) {
  const root = child?.pid;
  await processes.note();
  const ended = new Promise((done) => {
    child?.once("exit", done);
  });
  const limit = sleep(STOP_MS, undefined, { ref: false });
  await Promise.race([asking.interrupt().catch(() => undefined), limit]);
  over();
  asking.close();
  if (root && child?.exitCode === null) {
    await Promise.race([ended, limit]);
    await processes.note();
  }
  await processes.end();
}

/** Ends the turn with its last step. Returns false when the session is gone that it should go on with. */
function finish(
  message: SDKResultMessage,
  problem: HarnessFailure | null,
  { turn, begin }: { turn: Reading; begin: TurnBegin },
): boolean {
  if (
    message.subtype !== "success" &&
    message.startup_failure_reason === "resume_target_not_found"
  ) {
    return false;
  }
  // An answer that was paid as extra usage stands. Runhall has heard of the cost by now.
  if (problem && !(problem.part.reason === "extra_usage" && turn.hasAnswer())) {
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

/** Reads what Claude Code says up to its result. `now` has what will end the turn. */
async function follow(
  asking: Asking,
  io: HarnessTurn,
  {
    begin,
    turn,
    ending,
    now,
  }: {
    begin: TurnBegin;
    turn: Reading;
    ending: Ending;
    now: { problem: HarnessFailure | null };
  },
): Promise<boolean> {
  const closeIdle = async () => {
    if (io.closing.aborted && !turn.isBusy()) {
      // What became of the last call goes out first.
      await nextTurn();
      await ending.stop();
    }
  };
  // oxlint-disable-next-line runhall/check-aborted -- closeIdle also looks after every message below
  io.closing.addEventListener("abort", () => void closeIdle());

  for await (const message of asking) {
    now.problem = reasonOf(now.problem, read(message, turn, begin));
    const { problem } = now;
    if (problem) {
      io.refused(problem);
    }
    // After calls, a hook ends it, and what became of them is still said.
    const isRetry = message.type === "system" && message.subtype === "api_retry";
    if (problem && (isRetry || (problem.part.reason === "extra_usage" && turn.isCutOff()))) {
      // Leaving the loop first would cut off Claude Code, which then goes on asking for a while.
      await ending.stop();
      throw problem;
    }
    if (message.type === "result") {
      return finish(message, problem, { turn, begin });
    }
    await closeIdle();
  }
  throw io.closing.aborted ? closed() : failed("retry", "Claude Code ended early");
}

/** One turn of Claude Code. Returns false when the session is gone that it should go on with. */
export async function runTurn(
  begin: TurnBegin,
  io: HarnessTurn,
  { host, device, program }: { host: Host; device: string; program: string },
): Promise<boolean> {
  const folder = await folderFor(begin, device);
  const common = await optionsFor(host, program);
  if (io.signal.aborted) {
    return true;
  }
  /** Only for a plan. What pays is known before anything is asked. */
  let count: ReturnType<typeof countingUsage> | null = null;
  const turn = reading(io, (...used) => count?.(...used));
  const now: { problem: HarnessFailure | null } = { problem: null };
  let child: Program | undefined;
  const processes = startedBy(host, () => child?.pid);
  const ready = Promise.withResolvers<void>();
  const over = Promise.withResolvers<void>();
  const ending = endingOf(io.signal, () =>
    shutDown(asking, { ...(child && { child }), processes, over: over.resolve }),
  );

  const asking = query({
    prompt: (async function* () {
      // The SDK keeps what it gets sooner, and would hand it over after Stop.
      await Promise.race([ready.promise, over.promise]);
      if (io.signal.aborted) {
        return;
      }
      yield messageOf(begin);
      await over.promise;
    })(),
    options: {
      ...common,
      ...turnOptions(begin, folder, {
        known: turn.known,
        result: (callId) => ending.unlessOver(io.result(callId)),
      }),
      ...permissionsFor(io, {
        turn,
        folder,
        processes,
        ending,
        hasProblem: () => now.problem !== null,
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
    },
  });
  // `asking` itself says why it did not start.
  void asking
    .initializationResult()
    .then(({ account }) => {
      count = payerOf(account)?.pays === "plan" ? countingUsage(io.usage) : null;
    })
    .catch(() => undefined)
    .then(() => {
      ready.resolve();
    });

  try {
    return await follow(asking, io, { begin, turn, ending, now });
  } catch (error) {
    void ending.stop();
    turn.keep();
    throw isHarnessFailure(error) ? error : failed("retry", "Claude Code broke off");
  } finally {
    over.resolve();
    asking.close();
    await ending.settled();
  }
}
