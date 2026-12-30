import { createHash, randomUUID } from "node:crypto";
import { mkdir, realpath } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { CLOCK, MAC } from "@company/shared";
import type { DeviceHarness, ReadyHarness, TurnBegin } from "@company/shared";
import { z } from "zod";
import { startAppServer } from "./app-server.ts";
import type { Heard } from "./app-server.ts";
import { accountIn, loginFilesIn } from "../../chatgpt/login.ts";
import { tokenFor } from "../../chatgpt/tokens.ts";
import {
  changedBy,
  commandAsks,
  counting,
  exactly,
  itemIn,
  outcomeOf,
  toolOf,
  usage,
} from "./items.ts";
import type { Item, OwnItem } from "./items.ts";
import { keyIn, logIn, programIn, threadIn } from "../../device/folder.ts";
import { stateOf } from "../workspace.ts";
import {
  CHANGED_NOW,
  closed,
  failed,
  isHarnessFailure,
  refused as refusedBy,
  tellRefusal,
} from "../harness.ts";
import { endingOf, whenAborted } from "../ending.ts";
import { installed } from "../installed.ts";
import { oneByOne } from "../queue.ts";
import type { Harness, HarnessFailure, TurnIO } from "../harness.ts";
import { findProgram } from "../../system/host.ts";
import type { Host } from "../../system/host.ts";
import {
  hideSignIns,
  macCallOf,
  masked,
  maskedDraft,
  maskedHere,
  maskedInput,
  shaOf,
} from "../../masking/masker.ts";
import { startedBy } from "../../system/processes.ts";
import { asText, outputText } from "../history.ts";
import { pictureParts } from "../pictures.ts";
import { countingUsage } from "../usage.ts";

/** The first version that all of this was tried with. */
export const LOWEST_VERSION = "0.180.0";
/** How long Codex may take to end what it does. */
const STOP_MS = 5000;
/** As long as Claude Code lets a command run. */
const COMMAND_MS = 10 * 60_000;

const refused = (reason: Parameters<typeof refusedBy>[1]) => refusedBy("Codex", reason, null);

/** Where Codex keeps its sessions. It never sees the folder with the settings of the person. */
const homeIn = (device: string) => resolve(device, "codex");

/** A value of a setting, as Codex reads it from the command line. */
const toml = (value: Setting): string =>
  Array.isArray(value)
    ? `[${value.map(toml).join(",")}]`
    : typeof value === "object"
      ? `{${Object.entries(value)
          .map(([name, it]) => `${JSON.stringify(name)}=${toml(it)}`)
          .join(",")}}`
      : JSON.stringify(value);
type Setting = string | number | boolean | Array<Setting> | { [name: string]: Setting };

/** Where Codex is. What npm installs only starts the program in a package beside it. */
function filesOf(program: string) {
  const { platform, arch } = process;
  try {
    const it = createRequire(program).resolve(`@openai/codex-${platform}-${arch}/package.json`);
    return dirname(it);
  } catch {
    return program;
  }
}

/** All that is different from the Codex that the person uses alone. */
const settingsFor = (
  host: Host,
  program: string,
  device: string,
  account: string,
): Record<string, Setting> => ({
  model_provider: "chatgpt_plan",
  "model_providers.chatgpt_plan": {
    name: "ChatGPT plan",
    base_url: host.chatGpt.api,
    wire_api: "responses",
    // The API takes no WebSocket with this sign-in.
    supports_websockets: false,
    // It would answer again in another way, and could run a call twice.
    request_max_retries: 0,
    stream_max_retries: 0,
    // With 0 it asks a second time only after OpenAI refused the token.
    auth: {
      command: host.node,
      args: [programIn(device), "token", device, randomUUID(), account],
      refresh_interval_ms: 0,
    },
  },
  approval_policy: "on-request",
  approvals_reviewer: "user",
  default_permissions: "runhall",
  "permissions.runhall.filesystem": {
    ":minimal": "read",
    ":workspace_roots": { ".": "read" },
    // On Linux its sandbox starts Codex again from within.
    [filesOf(program)]: "read",
    // Codex lets everyone write here on a Mac.
    ...(host.platform === "macos" && { "/private/tmp": "deny", "/private/var/tmp": "deny" }),
    // Nothing that signs in, and nothing that could get it.
    ...Object.fromEntries(
      [
        programIn(device),
        keyIn(device),
        logIn(device),
        homeIn(device),
        ...loginFilesIn(device),
      ].map((path) => [path, "deny"]),
    ),
  },
  // A command names the files and the network that it needs, and the card shows them.
  "features.exec_permission_approvals": true,
  "features.request_permissions_tool": false,
  // What the person set up for themselves: commands of a shell, documents, skills, hooks and apps.
  allow_login_shell: false,
  "features.shell_snapshot": false,
  project_doc_max_bytes: 0,
  "skills.bundled.enabled": false,
  "features.hooks": false,
  "features.plugins": false,
  "features.apps": false,
  "features.memories": false,
  // Runhall has its own way to hand on work, to ask, and to go on later.
  "agents.enabled": false,
  "tools.experimental_request_user_input.enabled": false,
  "features.goals": false,
  "features.sleep_tool": false,
  // A command ends with its turn, and nobody can type into it.
  "features.unified_exec_tty": false,
  // Its model waits for its calls as that of Claude Code does, and not only for ten seconds.
  "features.code_mode.default_exec_yield_time_ms": COMMAND_MS,
  // OpenAI does not have it with this sign-in.
  "features.image_generation": false,
});

const started = z.object({ thread: z.object({ id: z.string() }), model: z.string() });
const rerouted = z.object({ threadId: z.string(), toModel: z.string() });
const turnStarted = z.object({ turn: z.object({ id: z.string() }) });
const delta = z.object({ delta: z.string() });
const written = z.object({
  item: z.object({
    type: z.literal("agentMessage"),
    text: z.string(),
    phase: z.string().nullable(),
  }),
});
const patched = z.object({ itemId: z.string(), changes: z.unknown() });
const spent = z.object({ threadId: z.string(), turnId: z.string(), tokenUsage: usage });
const toolAsks = z.object({
  callId: z.string(),
  tool: z.string(),
  arguments: z.record(z.string(), z.json()),
});
const completed = z.object({
  turn: z.object({
    status: z.string(),
    error: z
      .object({
        message: z.string(),
        codexErrorInfo: z
          .union([
            z.string(),
            z.record(z.string(), z.object({ httpStatusCode: z.number().nullish() }).loose()),
          ])
          .nullish(),
      })
      .nullish(),
  }),
});
type Problem = NonNullable<z.infer<typeof completed>["turn"]["error"]>;

/** How Codex says that the connection broke. Any other words in their place are from OpenAI. */
const BROKEN =
  /^(?:stream disconnected before completion: )?(?:stream closed before response\.completed|idle timeout waiting for SSE|(?:transport|network) error|error sending request|error decoding response body)/iu;

/** Why Codex gave up. It says no more than the status of the answer that it got. */
function failureOf({ message, codexErrorInfo: info }: Problem): HarnessFailure {
  const [kind = "", more] =
    typeof info === "string" ? [info] : (Object.entries(info ?? {})[0] ?? []);
  const status = more?.httpStatusCode ?? 0;
  if (kind === "contextWindowExceeded" || /context.length|context window/iu.test(message)) {
    return failed("too_long", "The thread is too long for Codex");
  }
  if (status === 429 || kind === "usageLimitExceeded" || kind === "rateLimitExceeded") {
    return refused("limit");
  }
  if (status === 401 || kind === "unauthorized") {
    return refused("signed_out");
  }
  if (status === 403) {
    return refused("third_party");
  }
  const isLost =
    status >= 500 ||
    ["serverOverloaded", "internalServerError"].includes(kind) ||
    /ConnectionFailed$/u.test(kind) ||
    BROKEN.test(message) ||
    /provider auth command/iu.test(message);
  return failed(isLost ? "retry" : "failed", "Codex gave up: " + (kind || "unknown"));
}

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
  hideSignIns(device);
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
    const asker = randomUUID();
    const ask = async () => {
      const token = await tokenFor(device, asker, account);
      return (
        token &&
        fetch(host.chatGpt.api + "/models", {
          headers: { authorization: "Bearer " + token },
          signal: AbortSignal.timeout(30_000),
        })
      );
    };
    try {
      let answer = await ask();
      if (answer && answer.status === 401) {
        answer = await ask();
      }
      if (!answer && (await accountIn(device))) {
        // Someone signed in with another account meanwhile.
        return await report();
      }
      if (!answer || answer.status === 401) {
        for (const end of running.keys()) {
          end(refused("signed_out"));
        }
        return { state: "signed_out", harness };
      }
      const { models: all } = offered.parse(await answer.json());
      listed = {
        account,
        models: all
          .filter(({ visibility }) => visibility === "list")
          .slice(0, 50)
          .map(({ slug, display_name: title }) => ({ name: slug, title, contextWindow: null })),
      };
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

  async function work(begin: TurnBegin, io: TurnIO): Promise<void> {
    hideSignIns(device);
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
    const tellPlan = tellRefusal(io);
    const tell = (problem: HarnessFailure | null) => {
      if (problem) {
        // Runhall reads nothing after a refusal.
        sendCost();
      }
      tellPlan(problem);
    };
    const over = Promise.withResolvers<z.infer<typeof completed>["turn"]>();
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
    const server = startAppServer(
      real,
      Object.entries(settingsFor(host, real, device, account)).flatMap(([name, value]) => [
        "-c",
        `${name}=${toml(value)}`,
      ]),
      { cwd: folder, env: env(), hear },
    );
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

    function send({ text: said, tokens: cost }: Call, callId: string, tool: string, input: string) {
      unsent -= 1;
      io.step({
        text: masked(said),
        calls: [{ callId, tool, input }],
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
      send(call, callId, tool, maskedInput(input));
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
      send(call, callId, MAC, JSON.stringify(macCallOf(tool, input, host.platform)));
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
      const before = await stamp();
      const { isAllowed, message } = await io.ask({
        callId: its.id,
        sha: shaOf(exactly(its, asks), place),
        stamp: before,
        folder: place === folder ? null : maskedHere(place),
      });
      let no = message;
      if (isAllowed && (await stamp()) !== before) {
        no = CHANGED_NOW;
        io.did({ callId: its.id, status: "not_run", text: no });
      } else if (isAllowed) {
        return true;
      }
      if (io.closing.aborted) {
        return false;
      }
      const about = `${tool} ${JSON.stringify(input).slice(0, 300)}`;
      const note = `Note from Runhall, not from a person, about your call ${about}\n${no}`;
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
            io.draft(maskedDraft([text, writing].filter(Boolean).join("\n\n")));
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
          tell(turn.error ? failureOf(turn.error) : null);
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
        text: masked(text),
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
          io.step({ text: masked(text), calls: [], tokens, isLast: false, session: null });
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

const offered = z.object({
  models: z.array(
    z.object({
      slug: z.string().min(1).max(200),
      display_name: z.string().min(1).max(200),
      visibility: z.string(),
    }),
  ),
});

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
