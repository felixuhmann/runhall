import { createHash } from "node:crypto";
import { mkdir, realpath } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { CLOCK } from "@company/shared";
import type { DeviceHarness, ReadyHarness, TurnBegin } from "@company/shared";
import { z } from "zod";
import { startAppServer } from "./app-server.ts";
import type { Heard } from "./app-server.ts";
import { accountIn } from "../../chatgpt/login.ts";
import { changedBy, commandAsks, exactly, itemIn, outcomeOf, toolOf } from "./items.ts";
import type { Item, OwnItem } from "./items.ts";
import {
  completed,
  delta,
  patched,
  rerouted,
  spent,
  started,
  toolAsks,
  turnStarted,
  written,
} from "./events.ts";
import type { EndedTurn } from "./events.ts";
import { failureOf, refused } from "./failures.ts";
import { modelsFor } from "./models.ts";
import { COMMAND_MS, homeIn, settingArgs } from "./settings.ts";
import { counting } from "./transcript.ts";
import { threadIn } from "../../device/folder.ts";
import { stateOf } from "../workspace.ts";
import { closed, failed, isHarnessFailure } from "../harness.ts";
import { endingOf, whenAborted } from "../ending.ts";
import { installed } from "../installed.ts";
import { oneByOne } from "../queue.ts";
import type { Harness, HarnessFailure, HarnessTurn, Step } from "../harness.ts";
import { findProgram } from "../../system/host.ts";
import type { Host } from "../../system/host.ts";
import { startedBy } from "../../system/processes.ts";
import { asText, outputText } from "../history.ts";
import { pictureParts } from "../pictures.ts";
import { countingUsage } from "../usage.ts";

/** The first version that all of this was tried with. */
export const LOWEST_VERSION = "0.180.0";
/** How long Codex may take to end what it does. */
const STOP_MS = 5000;

/** A call from its start until Runhall knows what came of it. */
interface Call {
  its: Item;
  /** What the model had written before it, and what that cost. */
  text: string;
  tokens: { input: number; output: number };
  /** The question of Codex about it: for a tool of Runhall the call itself. */
  asks: PromiseWithResolvers<Heard>;
  hasAsked: boolean;
  /** Null when the turn is over before the call. */
  end: PromiseWithResolvers<Item | null>;
}

/** Codex of the person, with a sign-in to ChatGPT of its own. `device` is the folder of the device. */
export function codex(host: Host, device: string): Harness {
  const env = () => ({
    ...Object.fromEntries(
      Object.entries(host.env).filter(([name]) => !/^(?:CODEX|OPENAI)_/u.test(name)),
    ),
    PATH: host.path,
    CODEX_HOME: homeIn(device),
  });
  /** What ends each turn that runs now, and the account that it uses. */
  const running = new Map<(problem: HarnessFailure) => void, string>();
  /** What OpenAI offered last, and to which account. */
  let listed: { account: string; models: ReadyHarness["models"] } | null = null;

  async function report(): Promise<DeviceHarness> {
    const harness = "codex" as const;
    await mkdir(homeIn(device), { recursive: true, mode: 0o700 });
    const account = await accountIn(device);
    for (const [end, its] of running) {
      if (its !== account) {
        end(refused("signed_out"));
      }
    }
    const found = await installed(host, harness, LOWEST_VERSION, { CODEX_HOME: homeIn(device) });
    if (typeof found !== "string") {
      return found;
    }
    if (!account) {
      return { state: "signed_out", harness };
    }
    try {
      const models = await modelsFor(host, device, account);
      if (models === "gone" && (await accountIn(device))) {
        // Someone signed in with another account meanwhile.
        return await report();
      }
      if (models === "gone" || models === "refused") {
        for (const end of running.keys()) {
          end(refused("signed_out"));
        }
        return { state: "signed_out", harness };
      }
      listed = { account, models };
    } catch {
      // OpenAI is out of reach. What it offered before is still true, as far as anyone knows.
    }
    if ((await accountIn(device)) !== account) {
      return report();
    }
    const models = listed?.account === account ? listed.models : [];
    // OpenAI does not tell an app what is left of the plan.
    return { state: "ready", harness, pays: "plan", plan: null, limits: null, models };
  }

  async function work(begin: TurnBegin, io: HarnessTurn): Promise<void> {
    const program = await findProgram(host, "codex");
    const account = await accountIn(device);
    if (!program || !account) {
      throw refused("signed_out");
    }
    // Without tools of its own it needs no folder, and leaves that of the thread to the next turn.
    const made = begin.own ? threadIn(device, begin.conversationId) : device;
    await mkdir(made, { recursive: true, mode: 0o700 });
    await mkdir(homeIn(device), { recursive: true, mode: 0o700 });
    const folder = await realpath(made);
    if (io.signal.aborted) {
      return;
    }

    const calls = new Map<string, Call>();
    /** Calls that Runhall does not have yet. A draft belongs to the step after all of them. */
    let unsent = 0;
    let text = "";
    let writing = "";
    /** A script of before can still make a call after the final answer. That call leaves the words. */
    let isFinal = false;
    /** The last words that can be the answer, also when a call took them because Codex did not say. */
    let answer = "";
    /** Codex says after each response what it used. A second time means that the model went on. */
    let isAnswerOver = false;
    /** What no step says yet. */
    let tokens = { input: 0, output: 0 };
    const count = counting();
    const addUsage = countingUsage(io.usage);
    let answers = 0;
    /** The one that answers. OpenAI can take another one. */
    let answering = begin.model;
    let turnId = "";
    let threadId = "";
    let isOver = false;
    /** Codex says what an answer cost only after its calls. Runhall adds this to them. */
    const sendCost = () => {
      if (tokens.input + tokens.output > 0) {
        io.step({ text: "", calls: [], tokens, isLast: false, session: null });
        tokens = { input: 0, output: 0 };
      }
    };
    const tell = (problem: HarnessFailure) => {
      // Runhall reads nothing after a refusal.
      sendCost();
      io.refused(problem);
    };
    const over = Promise.withResolvers<EndedTurn>();
    // It can fail before anything waits for it.
    over.promise.catch(() => undefined);
    /** Takes the calls one after the other, as Codex began them. */
    let line = Promise.resolve();
    const closing = whenAborted(io.closing).then(() => null);
    // Calls of its own can run beside the one that waits for Runhall, which has not heard of them yet.
    void closing.then(async () => {
      let last;
      while (last !== line) {
        last = line;
        await last.catch(() => undefined);
      }
      over.reject(closed());
    });

    // Its sandbox lets it start itself again, and does not follow a link.
    const real = await realpath(program);
    const server = startAppServer(real, settingArgs(host, real, device, account), {
      cwd: folder,
      env: env(),
      hear,
    });
    const processes = startedBy(host, () => server.child.pid);
    void server.ended.then(() => {
      over.reject(failed("retry", "Codex ended early"));
    });

    const callOf = (its: Item): Call => {
      const known = calls.get(its.id);
      if (known) {
        return known;
      }
      const call: Call = {
        its,
        text: isFinal ? "" : text,
        tokens,
        asks: Promise.withResolvers(),
        hasAsked: false,
        end: Promise.withResolvers(),
      };
      calls.set(its.id, call);
      text = isFinal ? text : "";
      tokens = { input: 0, output: 0 };
      unsent += 1;
      line = line.then(() => (its.type === "dynamicToolCall" ? takeOurs(call) : takeOwn(call)));
      line.catch(over.reject);
      return call;
    };

    function send({ text: said, tokens: cost }: Call, call: Step["calls"][number]) {
      unsent -= 1;
      io.step({
        text: said,
        calls: [call],
        tokens: cost,
        isLast: false,
        session: null,
      });
    }

    /** A call of a tool of Runhall. */
    async function takeOurs(call: Call) {
      const heard = await Promise.race([call.asks.promise, call.end.promise]);
      if (!heard || !("method" in heard) || io.closing.aborted) {
        // Codex found its input wrong, or Runhall takes no more. The words before it belong to the next step.
        unsent -= 1;
        text = [call.text, text].filter(Boolean).join("\n\n");
        tokens = {
          input: tokens.input + call.tokens.input,
          output: tokens.output + call.tokens.output,
        };
        return;
      }
      const { callId, tool, arguments: input } = toolAsks.parse(heard.params);
      send(call, { callId, of: "runhall", tool, input });
      const result = await Promise.race([io.result(callId), closing]);
      if (!result) {
        return;
      }
      const found = outputText(result.output);
      await checkSignIn();
      server.reply(idOf(heard), {
        contentItems: [
          { type: "inputText", text: found },
          ...pictureParts<object>(result.picture ? [result.picture] : [], {
            text: (its) => ({ type: "inputText", text: its }),
            picture: (jpeg) => ({ type: "inputImage", imageUrl: jpegUrl(jpeg) }),
          }),
        ],
        success: true,
      });
    }

    /** A call of a tool that Codex has itself. Someone may have to allow it. */
    async function takeOwn(call: Call) {
      const isRunning = call.its.type === "commandExecution" && call.its.processId !== null;
      const first = isRunning ? null : await Promise.race([call.asks.promise, call.end.promise]);
      const heard = first && "method" in first ? first : null;
      // A search has its words only at the end.
      const its = ownItem(first && "type" in first ? first : call.its);
      const asks =
        heard && its.type === "commandExecution" ? commandAsks.parse(heard.params) : null;
      const { tool, input } = toolOf(its, folder, asks);
      const callId = its.id;
      send(call, { callId, of: "harness", tool, input });
      if (heard) {
        const isAllowed = await mayRun(its, asks, tool, input);
        await checkSignIn();
        if (isAllowed && (isOver || ending.isOver())) {
          io.did({
            callId,
            status: "not_run",
            text: "The answer was over before this could begin. Nothing was done.",
          });
          return;
        }
        if (!isAllowed && io.closing.aborted) {
          // Codex would ask its model about that.
          return;
        }
        server.reply(idOf(heard), { decision: isAllowed ? "accept" : "decline" });
        if (!isAllowed) {
          return;
        }
      }
      if (its.type === "commandExecution") {
        let isDone = false;
        void call.end.promise.then(() => (isDone = true));
        void processes.follow(() => isDone || ending.isOver());
      }
      const end = await Promise.race([
        call.end.promise,
        sleep(COMMAND_MS, undefined, { ref: false }).then(() => "late" as const),
      ]);
      if (end === "late") {
        await server.request("thread/backgroundTerminals/clean", { threadId });
      }
      const last = end === "late" ? await call.end.promise : end;
      io.did({ callId, ...outcomeOf(last && ownItem(last)) });
    }

    /** Asks Runhall. Codex hears why not in words of its own, because its answer has no room for them. */
    async function mayRun(
      its: OwnItem,
      asks: z.infer<typeof commandAsks> | null,
      tool: string,
      input: object,
    ) {
      const stamp = async () => {
        const files = changedBy(its);
        return files.length === 0
          ? null
          : createHash("sha256")
              .update((await Promise.all(files.map(stateOf))).join("\n"))
              .digest("hex");
      };
      const place = asks?.cwd ?? folder;
      const { isAllowed, message } = await io.mayRun({
        callId: its.id,
        input: exactly(its, asks),
        folder: place,
        isElsewhere: place !== folder,
        stamp,
      });
      if (isAllowed || io.closing.aborted) {
        return isAllowed;
      }
      const about = `${tool} ${JSON.stringify(input).slice(0, 300)}`;
      const note = `Note from Runhall, not from a person, about your call ${about}\n${message}`;
      await checkSignIn();
      await server
        .request("turn/steer", {
          threadId,
          expectedTurnId: turnId,
          input: [{ type: "text", text: note }],
        })
        .catch(() => undefined);
      return false;
    }

    /**
     * Comes before all that Codex gets, because it then asks OpenAI. Ends the turn when its account is
     * not signed in here any more or may not be used in the background. Codex then hears nothing.
     */
    async function checkSignIn() {
      if ((await accountIn(device)) !== account) {
        stop(refused("signed_out"));
      }
    }

    function hear(heard: Heard) {
      const { method, params, id } = heard;
      if (id !== undefined) {
        const { itemId = "", callId = itemId } = z
          .object({ itemId: z.string().optional(), callId: z.string().optional() })
          .parse(params);
        const call = calls.get(callId);
        const command =
          method === "item/commandExecution/requestApproval" ? commandAsks.parse(params) : null;
        // Someone allows a call once, and not what it asks for later.
        const isFirst =
          call &&
          !call.hasAsked &&
          !command?.approvalId &&
          !command?.networkApprovalContext &&
          (command?.kind ?? "command") === "command";
        if (isFirst && /^item\/(?:tool\/call|\w+\/requestApproval)$/u.test(method)) {
          call.hasAsked = true;
          call.asks.resolve(heard);
        } else {
          const isApproval = method.endsWith("/requestApproval") && call;
          checkSignIn().then(() => {
            if (isApproval) {
              server.reply(id, { decision: "decline" });
            } else {
              server.refuse(id);
            }
          }, over.reject);
        }
        return;
      }
      switch (method) {
        case "turn/started":
          turnId = turnStarted.parse(params).turn.id;
          break;
        case "item/agentMessage/delta":
          writing += delta.parse(params).delta;
          if (unsent === 0) {
            io.draft([text, writing].filter(Boolean).join("\n\n"));
          }
          break;
        case "item/started": {
          const its = itemIn(params);
          if (its) {
            callOf(its);
          }
          break;
        }
        case "item/completed": {
          const { data: message } = written.safeParse(params);
          if (message) {
            writing = "";
            text = [text, message.item.text].filter(Boolean).join("\n\n");
            isFinal = message.item.phase === "final_answer";
            answer = message.item.phase === "commentary" ? "" : message.item.text;
            isAnswerOver = false;
          }
          const its = itemIn(params);
          if (its) {
            callOf(its).end.resolve(its);
          }
          break;
        }
        case "item/fileChange/patchUpdated": {
          const { itemId, changes } = patched.parse(params);
          const call = calls.get(itemId);
          const its = call && itemIn({ item: { ...call.its, changes } });
          if (its) {
            call.its = its;
          }
          break;
        }
        case "thread/tokenUsage/updated": {
          const { tokenUsage, ...its } = spent.parse(params);
          // A thread that goes on first says its total, under the turn of before. That can come together
          // with the thread itself, before its ID is known here.
          if (!threadId || its.threadId === threadId) {
            const used = count(tokenUsage);
            if (its.turnId === turnId) {
              const input = used.input + used.cacheRead + used.cacheWrite;
              answers += 1;
              addUsage(String(answers), answering, used);
              answer = isAnswerOver ? "" : answer;
              isAnswerOver = true;
              tokens = { input: tokens.input + input, output: tokens.output + used.output };
            }
          }
          break;
        }
        case "model/rerouted": {
          const its = rerouted.parse(params);
          answering = its.threadId === threadId ? its.toModel : answering;
          break;
        }
        case "turn/completed": {
          isOver = true;
          const { turn } = completed.parse(params);
          if (turn.error) {
            tell(failureOf(turn.error));
          }
          for (const { end } of calls.values()) {
            end.resolve(null);
          }
          over.resolve(turn);
          break;
        }
      }
    }

    /** Its commands have process groups of their own and would outlive it. */
    async function end() {
      server.shut();
      over.reject(failed("retry", "The turn is over"));
      await processes.note();
      const limit = sleep(STOP_MS, undefined, { ref: false });
      if (turnId) {
        const interrupted = server.interrupt({ threadId, turnId });
        await Promise.race([interrupted.catch(() => undefined), limit]);
      }
      server.child.stdin.end();
      await Promise.race([server.ended, limit]);
      await processes.note();
      await processes.end();
    }
    const ending = endingOf(io.signal, end);
    const stop = (problem: HarnessFailure) => {
      tell(problem);
      over.reject(problem);
      void ending.stop();
    };
    running.set(stop, account);

    try {
      const last = await Promise.race([converse(), over.promise.then(() => over.promise)]);
      await line;
      if (last.status !== "completed") {
        throw last.error ? failureOf(last.error) : failed("retry", "Codex broke off");
      }
      text ||= answer;
      if (!text) {
        throw failed("failed", "Codex ended without an answer");
      }
      io.step({
        text,
        calls: [],
        tokens,
        isLast: true,
        session: begin.own ? `${threadId}:${turnId}:${termsOf(begin)}` : null,
      });
    } catch (error) {
      void ending.stop();
      if (!io.signal.aborted) {
        // An answer that came before a failure may have cost something.
        if (text) {
          io.step({ text, calls: [], tokens, isLast: false, session: null });
        } else {
          sendCost();
        }
        if ((await accountIn(device)) !== account) {
          throw refused("signed_out");
        }
      }
      throw isHarnessFailure(error) ? error : failed("retry", "Codex broke off");
    } finally {
      running.delete(stop);
      void ending.stop();
      await ending.settled();
    }

    /** Begins the thread or goes on with it, and returns once the turn is over. */
    async function converse() {
      await server.request("initialize", {
        clientInfo: { name: "Runhall", title: "Runhall", version: "1.0.0" },
        capabilities: { experimentalApi: true },
      });
      server.notify("initialized");
      const { model, instructions, prompt, tools, own, resume } = begin;
      const [oldThread, lastTurnId, terms] = resume?.session.split(":") ?? [];
      const common = { model, cwd: folder };
      // The session that it goes on from stays as it is, for the case that this turn is lost.
      const forked =
        resume && terms === termsOf(begin)
          ? await server
              .request("thread/fork", {
                ...common,
                threadId: oldThread,
                lastTurnId,
                // Codex says what the thread used until now only together with its turns.
                excludeTurns: false,
              })
              .catch(() => null)
          : null;
      const thread =
        forked ??
        (await server.request("thread/start", {
          ...common,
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
        }));
      ({
        thread: { id: threadId },
        model: answering,
      } = started.parse(thread));
      const news = asText(prompt.slice(forked ? (resume?.from ?? 0) : 0));
      // A thread that goes on keeps its first instructions, with the time of that turn.
      const now = forked ? clockIn(instructions) : [];
      await checkSignIn();
      const turn = await server.request("turn/start", {
        threadId,
        input: [
          { type: "text", text: [...now, news].join("\n\n") },
          ...pictureParts<object>(begin.pictures, {
            text: (its) => ({ type: "text", text: its }),
            picture: (jpeg) => ({ type: "image", url: jpegUrl(jpeg) }),
          }),
        ],
      });
      turnId = turnStarted.parse(turn).turn.id;
      return over.promise;
    }
  }

  return { name: "codex", report, run: oneByOne(work) };
}

const jpegUrl = (jpeg: string) => "data:image/jpeg;base64," + jpeg;

const idOf = ({ id }: Heard) => z.union([z.string(), z.number()]).parse(id);

function ownItem(its: Item): OwnItem {
  if (its.type === "dynamicToolCall") {
    throw new Error("A call changed its kind");
  }
  return its;
}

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
