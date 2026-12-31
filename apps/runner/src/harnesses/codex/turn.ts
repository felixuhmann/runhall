import { createHash } from "node:crypto";
import { mkdir, realpath } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { CLOCK } from "@company/shared";
import type { TurnBegin } from "@company/shared";
import { threadIn } from "../../device/folder.ts";
import { startedBy } from "../../system/processes.ts";
import type { Host } from "../../system/host.ts";
import { endingOf, whenAborted } from "../ending.ts";
import { closed, failed, isHarnessFailure } from "../harness.ts";
import type { HarnessFailure, HarnessTurn } from "../harness.ts";
import { asText } from "../history.ts";
import { jpegUrl, pictureParts } from "../pictures.ts";
import { startAppServer } from "./app-server.ts";
import type { AppServer } from "./app-server.ts";
import type { Around, CodexTurn } from "./call.ts";
import { openCalls } from "./calls.ts";
import { started, turnStarted } from "./events.ts";
import type { EndedTurn } from "./events.ts";
import { failureOf, refused } from "./failures.ts";
import { hearing } from "./hearing.ts";
import { homeIn, settingArgs } from "./settings.ts";
import { openTranscript } from "./transcript.ts";
import type { Transcript } from "./transcript.ts";

/** How long Codex may take to end what it does. */
const STOP_MS = 5000;

const clockIn = (instructions: string) =>
  instructions.split("\n").filter((it) => it.startsWith(CLOCK));

/** What a thread of Codex cannot change once it began. */
const termsOf = ({ tools, instructions }: TurnBegin) => {
  const [clock = ""] = clockIn(instructions);
  return createHash("sha256")
    .update(JSON.stringify([tools, instructions.replace(clock, "")]))
    .digest("hex")
    .slice(0, 16);
};

/** Without tools of its own it needs no folder, and leaves that of the thread to the next turn. */
async function folderFor({ own, conversationId }: TurnBegin, device: string) {
  const folder = own ? threadIn(device, conversationId) : device;
  await mkdir(folder, { recursive: true, mode: 0o700 });
  await mkdir(homeIn(device), { recursive: true, mode: 0o700 });
  return realpath(folder);
}

/** Goes on with the thread of before, as a copy. Null when there is none, or not on the same terms. */
async function forkThread(server: AppServer, begin: TurnBegin, folder: string) {
  const [threadId, lastTurnId, terms] = begin.resume?.session.split(":") ?? [];
  if (!begin.resume || terms !== termsOf(begin)) {
    return null;
  }
  // The session that it goes on from stays as it is, for the case that this turn is lost.
  return server
    .request("thread/fork", {
      model: begin.model,
      cwd: folder,
      threadId,
      lastTurnId,
      // Codex says what the thread used until now only together with its turns.
      excludeTurns: false,
    })
    .catch(() => null);
}

const startThread = (server: AppServer, begin: TurnBegin, folder: string) => {
  const { model, instructions, tools, own } = begin;
  return server.request("thread/start", {
    model,
    cwd: folder,
    dynamicTools: tools.map((tool) => ({ type: "function", ...tool, deferLoading: false })),
    ...(own
      ? { developerInstructions: instructions }
      : {
          baseInstructions: instructions,
          developerInstructions: "",
          isolatedDynamicTools: true,
          ephemeral: true,
          environments: [],
        }),
  });
};

/** What the model hears first. */
const inputOf = ({ prompt, resume, instructions, pictures }: TurnBegin, isForked: boolean) => {
  const news = asText(prompt.slice(isForked ? (resume?.from ?? 0) : 0));
  // A thread that goes on keeps its first instructions, with the time of that turn.
  const now = isForked ? clockIn(instructions) : [];
  return [
    { type: "text", text: [...now, news].join("\n\n") },
    ...pictureParts<object>(pictures, {
      text: (its) => ({ type: "text", text: its }),
      picture: (jpeg) => ({ type: "image", url: jpegUrl(jpeg) }),
    }),
  ];
};

/** Begins the thread or goes on with it, and starts the turn. */
async function converse(
  begin: TurnBegin,
  { server, folder, turn, transcript, checkSignIn }: Around,
) {
  await server.request("initialize", {
    clientInfo: { name: "Runhall", title: "Runhall", version: "1.0.0" },
    capabilities: { experimentalApi: true },
  });
  server.notify("initialized");
  const forked = await forkThread(server, begin, folder);
  const { thread, model } = started.parse(forked ?? (await startThread(server, begin, folder)));
  turn.threadId = thread.id;
  transcript.answersWith(model);
  await checkSignIn();
  const input = inputOf(begin, forked !== null);
  const begun = await server.request("turn/start", { threadId: turn.threadId, input });
  turn.id = turnStarted.parse(begun).turn.id;
}

/** Ends Codex. Its commands have process groups of their own and would outlive it. */
async function shutDown({
  server,
  processes,
  turn,
}: Pick<Around, "server" | "processes" | "turn">) {
  await processes.note();
  const limit = sleep(STOP_MS, undefined, { ref: false });
  if (turn.id) {
    const interrupted = server.interrupt({ threadId: turn.threadId, turnId: turn.id });
    await Promise.race([interrupted.catch(() => undefined), limit]);
  }
  server.child.stdin.end();
  await Promise.race([server.ended, limit]);
  await processes.note();
  await processes.end();
}

/** The steps without a call, which come from what the model wrote and used. */
function stepsOf(io: HarnessTurn, transcript: Transcript) {
  /** Codex says what an answer cost only after its calls. Runhall adds this to them. */
  const sendCost = () => {
    const tokens = transcript.takeCost();
    if (tokens) {
      io.step({ text: "", calls: [], tokens, isLast: false, session: null });
    }
  };
  return {
    refuse: (problem: HarnessFailure) => {
      // Runhall reads nothing after a refusal.
      sendCost();
      io.refused(problem);
    },
    /** The answer. `session` is where the next turn can go on. */
    last: (session: string | null) => {
      const words = transcript.last();
      if (!words.text) {
        throw failed("failed", "Codex ended without an answer");
      }
      io.step({ ...words, calls: [], isLast: true, session });
    },
    /** What came before a failure, because it may have cost something. */
    rest: () => {
      const words = transcript.rest();
      if (words.text) {
        io.step({ ...words, calls: [], isLast: false, session: null });
      } else {
        sendCost();
      }
    },
  };
}

/** One turn of Codex, in a process of its own. */
export async function runTurn(
  begin: TurnBegin,
  io: HarnessTurn,
  {
    host,
    device,
    program,
    env,
    account,
    checkAccount,
    running,
  }: {
    host: Host;
    device: string;
    program: string;
    env: NodeJS.ProcessEnv;
    account: string;
    /** Whether the account is still signed in here and may be used in the background. */
    checkAccount: () => Promise<boolean>;
    /** Keeps what ends this turn as long as it runs. */
    running: Map<(problem: HarnessFailure) => void, string>;
  },
): Promise<void> {
  const folder = await folderFor(begin, device);
  // Its sandbox lets it start itself again, and does not follow a link.
  const real = await realpath(program);
  if (io.signal.aborted) {
    return;
  }

  const turn: CodexTurn = { threadId: "", id: "", isOver: false };
  const transcript = openTranscript(begin.model, io.usage);
  const steps = stepsOf(io, transcript);
  const over = Promise.withResolvers<EndedTurn>();
  // It can fail before anything waits for it.
  over.promise.catch(() => undefined);
  const settings = settingArgs(host, real, device, account);
  const server = startAppServer(real, settings, { cwd: folder, env, hear: (it) => hear(it) });
  void server.ended.then(() => {
    over.reject(failed("retry", "Codex ended early"));
  });
  const processes = startedBy(host, () => server.child.pid);
  const ending = endingOf(io.signal, async () => {
    server.shut();
    over.reject(failed("retry", "The turn is over"));
    await shutDown({ server, processes, turn });
  });
  const stop = (problem: HarnessFailure) => {
    steps.refuse(problem);
    over.reject(problem);
    void ending.stop();
  };

  const closing = whenAborted(io.closing).then(() => null);
  const around: Around = {
    io,
    server,
    processes,
    transcript,
    folder,
    turn,
    closing,
    isEnded: ending.isOver,
    checkSignIn: async () => {
      if (!(await checkAccount())) {
        stop(refused("signed_out"));
      }
    },
  };
  const calls = openCalls(around, over.reject);
  // Calls of its own can run beside the one that waits for Runhall, which has not heard of them yet.
  void closing.then(calls.idle).then(() => {
    over.reject(closed());
  });
  const hear = hearing(around, calls, (ended) => {
    if (ended.error) {
      steps.refuse(failureOf(ended.error));
    }
    calls.finish();
    over.resolve(ended);
  });

  running.set(stop, account);
  try {
    const talk = converse(begin, around).then(() => over.promise);
    const last = await Promise.race([talk, over.promise.then(() => over.promise)]);
    await calls.through();
    if (last.status !== "completed") {
      throw last.error ? failureOf(last.error) : failed("retry", "Codex broke off");
    }
    steps.last(begin.own ? `${turn.threadId}:${turn.id}:${termsOf(begin)}` : null);
  } catch (error) {
    void ending.stop();
    if (!io.signal.aborted) {
      steps.rest();
      if (!(await checkAccount())) {
        throw refused("signed_out");
      }
    }
    throw isHarnessFailure(error) ? error : failed("retry", "Codex broke off");
  } finally {
    running.delete(stop);
    void ending.stop();
    await ending.settled();
  }
}
