import { z } from "zod";

const id = z.uuid().toLowerCase();
const instant = z.iso.datetime();
export const devicePlatform = z.enum(["macos", "linux"]);

/** How long someone has to enter the code of a computer, and how often they can get it wrong. */
export const DEVICE_REQUEST_MINUTES = 10;
export const DEVICE_CODE_TRIES = 5;

/**
 * Where the program for a computer is, as a package that `npx` installs or alone. The version is in the
 * address, because `npx` never asks again for an address it knows.
 */
export const RUNNER_PATH = "/api/runner";
export const runnerFile = (version: string, kind: "tgz" | "mjs") =>
  `${RUNNER_PATH}/${version.slice(0, 12)}.${kind}`;

/** The computer made the key itself. Only its SHA-256 goes out before someone allowed it. */
export const deviceRequestInput = z.object({
  name: z.string().trim().min(1).max(60),
  platform: devicePlatform,
  keyHash: z.string().regex(/^[0-9a-f]{64}$/u),
  /** Where it keeps its devices, with ~ for the home folder. */
  folder: z.string().min(1).max(1000),
});
/** The device gets the ID of its request. */
export const deviceRequestMade = z.object({ id, code: z.string(), link: z.string() });
export const deviceRequestPreview = z.object({ name: z.string(), platform: devicePlatform });

export const deviceState = z.discriminatedUnion("state", [
  z.object({ state: z.literal("waiting") }),
  z.object({ state: z.literal("allowed"), workspace: z.string(), person: z.string() }),
]);

export const allowDeviceInput = z.object({
  requestId: id,
  /** In capitals or not, with or without the dash. Anything wrong counts as a try. */
  code: z.string(),
  /** Who the page said is signed in. Another tab can have changed that. */
  userId: id,
});

/** The coding tools that Runhall can run on a computer. `scripted` is for its own tests. */
export const harnessName = z.enum(["claude", "codex", "scripted"]);
export type HarnessName = z.infer<typeof harnessName>;
export const MODEL_NAME_LIMIT = 200;
const deviceModelName = z.string().min(1).max(MODEL_NAME_LIMIT);
/** Who pays for what a harness does: a plan of the person, or their own key or cloud account. */
export const payer = z.enum(["plan", "api_key", "cloud"]);
export type Payer = z.infer<typeof payer>;
/** What is used of a plan, by all that its person does with it. */
const planLimits = z.object({
  readAt: instant,
  windows: z
    .array(
      z.object({
        label: z.string().max(100),
        /** How long it lasts. Null when nobody says. */
        minutes: z.int().positive().nullable(),
        /** In percent. */
        used: z.number().nonnegative(),
        resetsAt: instant.nullable(),
      }),
    )
    .max(20),
});
export type PlanLimits = z.infer<typeof planLimits>;
export const readyHarness = z.object({
  state: z.literal("ready"),
  harness: harnessName,
  pays: payer,
  /** The name of the plan, such as Max. */
  plan: z.string().max(100).nullable(),
  /** Null when it does not say. */
  limits: planLimits.nullable(),
  models: z
    .array(
      z.object({
        name: deviceModelName,
        title: deviceModelName,
        contextWindow: z.int().positive().nullable(),
      }),
    )
    .max(50),
});
export type ReadyHarness = z.infer<typeof readyHarness>;
/** What a harness on a computer can do now. Only one that is ready can take a turn. */
export const deviceHarness = z.discriminatedUnion("state", [
  readyHarness,
  z.object({ state: z.literal("missing"), harness: harnessName }),
  z.object({
    state: z.literal("outdated"),
    harness: harnessName,
    version: z.string().max(100),
    /** The oldest one that works. */
    needs: z.string().max(100),
  }),
  z.object({ state: z.literal("signed_out"), harness: harnessName }),
]);
export type DeviceHarness = z.infer<typeof deviceHarness>;
export const deviceHarnesses = z.array(deviceHarness).max(10);
export const device = z.object({
  id,
  name: z.string(),
  platform: devicePlatform,
  /** Where the files of its threads are, one folder for each. */
  threadsFolder: z.string(),
  isOnline: z.boolean(),
  /** Null until it connects for the first time. */
  seenAt: instant.nullable(),
  /** What it last reported. */
  harnesses: deviceHarnesses,
});
export type Device = z.infer<typeof device>;
export const devices = z.object({
  devices: z.array(device),
  /** What to run on a computer to add it. */
  command: z.string(),
  /** The same to sign in to ChatGPT there or to sign out. The ID of the device comes after it. */
  chatGptCommand: z.string(),
});

/** A model on a computer of the person whose Only me thread it is. */
export const deviceModel = z.object({ deviceId: id, harness: harnessName, model: deviceModelName });
export type DeviceModel = z.infer<typeof deviceModel>;

/** How the one line of the instructions begins that is new in every turn. */
export const CLOCK = "When you began this reply, it was ";

/**
 * What the agent saw on the screen of its computer, as a JPEG in base64. Null when it is missing, and
 * then `about` says so.
 */
export const turnPicture = z.object({ about: z.string(), jpeg: z.string().nullable() });
export type TurnPicture = z.infer<typeof turnPicture>;

/** What a harness gets at the start of a turn. The rest are the results of its calls. */
export const turnBegin = z.object({
  /** The thread. */
  conversationId: id,
  harness: harnessName,
  model: deviceModelName,
  instructions: z.string(),
  /** Every message so far, as the AI SDK gives them to a provider. */
  prompt: z.array(z.json()),
  /** Those since the last answer, oldest first. */
  pictures: z.array(turnPicture),
  /**
   * Whether the harness has its own tools as well. Without them it takes a session that nothing can go
   * on from, as for a summary or the last step before a pause.
   */
  own: z.boolean(),
  tools: z.array(z.object({ name: z.string(), description: z.string(), inputSchema: z.json() })),
  /**
   * A session of the harness that ended with the last answer in `prompt`. Only the messages after
   * `from` are new to it.
   */
  resume: z.object({ session: z.string().max(200), from: z.int().nonnegative() }).nullable(),
});
export type TurnBegin = z.infer<typeof turnBegin>;

/**
 * The name under which Runhall keeps the calls that a harness makes with tools of its own. They act on
 * the computer of the person and not on that of the agent.
 */
export const MAC = "mac";
/** Characters in the result of such a call. The rest stays on the computer. */
export const MAC_TEXT_LIMIT = 9000;
/** What the thread knows of such a call. Keys and passwords in `input` are masked. */
export const macCall = z.object({
  tool: z.string().max(200),
  input: z.record(z.string(), z.json()),
  /** What it would run on. */
  platform: devicePlatform,
  /** Whether something in `input` is masked, and whether only its beginning is here. */
  isMasked: z.boolean(),
  isCut: z.boolean(),
});
export type MacCall = z.infer<typeof macCall>;

const callId = z.string().regex(/^[\u0021-\u007e]{1,200}$/u);
/** Characters in the text of one step, or in the input of one call. */
export const STEP_LIMIT = 500_000;
const count = z.int().nonnegative().nullable();
/** Why a plan or a key does not work now. Another request would fail too, or cost money. */
export const planFailure = z.enum(["signed_out", "limit", "extra_usage", "third_party"]);
export type PlanFailure = z.infer<typeof planFailure>;
/**
 * The plan or key of the person does not work now on `device`, which is the name of the computer.
 * `resetsAt` is when a used up plan works again.
 */
export const planPause = z.object({
  kind: z.literal("plan_failed"),
  because: planFailure,
  harness: harnessName,
  device: z.string(),
  resetsAt: instant.nullable(),
});
export type PlanPause = z.infer<typeof planPause>;
/** What a device adds to a turn. Its parts count from 1. */
export const turnPart = z.discriminatedUnion("kind", [
  /** The first one. The harness starts only after it arrived. */
  z.object({ kind: z.literal("begun") }),
  /** One finished answer of the model. */
  z.object({
    kind: z.literal("step"),
    text: z.string().max(STEP_LIMIT),
    calls: z
      .array(
        z.object({
          callId,
          tool: z.string().regex(/^[\u0021-\u007e]{1,200}$/u),
          /** As the model wrote it, which need not be JSON. For `mac` it is a `macCall`. */
          input: z.string().max(STEP_LIMIT),
        }),
      )
      .max(100),
    tokens: z.object({ input: count, output: count }),
    /** Whether the turn is over. Otherwise the harness waits for the results of its calls. */
    isLast: z.boolean(),
    /** The session that a later turn can go on with. Only the last step can have one. */
    session: z.string().max(200).nullable(),
  }),
  /**
   * The harness asks whether a call of its own may run. `sha` is the SHA-256 of its whole input and
   * its folder, before anything is masked. Only an equal call uses what someone allowed. `stamp` is
   * the state of the file that it changes, and null when it changes no file. `folder` shows where it
   * would run, masked, and is null in the folder of the thread.
   */
  z.object({
    kind: z.literal("asks"),
    callId,
    sha: z.string().regex(/^[0-9a-f]{64}$/u),
    stamp: z.string().max(100).nullable(),
    folder: z.string().max(10_000).nullable(),
  }),
  /** What became of a call of its own. */
  z.object({
    kind: z.literal("did"),
    callId,
    status: z.enum(["done", "failed", "not_run"]),
    text: z.string().max(MAC_TEXT_LIMIT),
  }),
  /** Nothing more comes. `retry` can work later. */
  z.object({ kind: z.literal("failed"), reason: z.enum(["retry", "failed", "too_long"]) }),
  /**
   * The plan or key does not work now. `resetsAt` is when a used up plan works again. Unless `isOver`,
   * the answer under way and its calls still end. Runhall hears it at once, because whoever takes over
   * must not ask again.
   */
  z.object({
    kind: z.literal("refused"),
    reason: planFailure,
    resetsAt: instant.nullable(),
    isOver: z.boolean(),
  }),
]);
export type TurnPart = z.infer<typeof turnPart>;
/**
 * The output of a call, as the AI SDK gives it to a provider, with the picture that it took, or whether a
 * call of its own may run. `isClosing` says that the turn should end, because something new came. No
 * call of Runhall gets a result any more, and those of the harness itself still end.
 */
export const turnResult = z.union([
  z.object({ callId: z.string(), isAllowed: z.boolean(), message: z.string() }),
  z.object({ callId: z.string(), output: z.json(), picture: turnPicture.nullable() }),
  z.object({ isClosing: z.literal(true) }),
]);
export type TurnResult = z.infer<typeof turnResult>;

const spent = z.int().nonnegative();
/** Tokens at the prices that they have. None is in two of these. */
export const tokenCounts = z.object({
  /** Neither read from the cache nor written to it. */
  input: spent,
  cacheRead: spent,
  /** Into the cache, for a few minutes and for an hour. */
  cacheWrite: spent,
  cacheWriteHour: spent,
  /** With what the model thought. */
  output: spent,
});
export type TokenCounts = z.infer<typeof tokenCounts>;
/** What a turn has used so far of each model. */
export const turnUsage = z.array(tokenCounts.extend({ model: deviceModelName })).max(32);
export type TurnUsage = z.infer<typeof turnUsage>;

/** The largest message on the WebSocket of someone who controls a computer, in bytes. */
export const SOCKET_MESSAGE_LIMIT = 300_000;
/** The same on that of a device. A whole turn has to fit when it begins. */
export const DEVICE_MESSAGE_LIMIT = 8_000_000;
/** How much of it is for the message around a turn or a part of one. */
export const DEVICE_ENVELOPE = 1000;
const turnId = id;
const number = z.int().positive();
/** What the API sends to a computer that is connected, as JSON. */
export const toDevice = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ping") }),
  /** Its person wants to know now what the computer offers. It answers with `report`. */
  z.object({ type: z.literal("report") }),
  z.object({ type: z.literal("begin"), turnId, begin: turnBegin }),
  z.object({ type: z.literal("result"), turnId, number, result: turnResult }),
  /** A part is saved. Until then the computer keeps it and sends it again after a new connection. */
  z.object({ type: z.literal("ack"), turnId, number }),
  /** Nobody waits for this turn any more. */
  z.object({ type: z.literal("stop"), turnId }),
]);
export type ToDevice = z.infer<typeof toDevice>;
/** What the computer sends back. It is online as long as it answers. */
export const fromDevice = z.discriminatedUnion("type", [
  z.object({ type: z.literal("pong") }),
  /**
   * The first message of a connection: the turns that the computer still has, and the number of the
   * last result that it heard in each.
   */
  z.object({
    type: z.literal("resume"),
    turns: z.array(z.object({ turnId, heard: z.int().nonnegative() })).max(1000),
  }),
  /** What the computer offers, again whenever it may have changed. It gets new turns only after this. */
  z.object({ type: z.literal("report"), harnesses: deviceHarnesses }),
  z.object({ type: z.literal("part"), turnId, number, part: turnPart }),
  /** The whole text so far of the step that `number` will be. */
  z.object({ type: z.literal("draft"), turnId, number, text: z.string().max(STEP_LIMIT) }),
  /**
   * What a turn that a plan pays has used so far, whenever that grew and again after a new connection.
   * It can come after the turn is over. Nothing answers it.
   */
  z.object({ type: z.literal("usage"), turnId, models: turnUsage }),
]);
export type FromDevice = z.infer<typeof fromDevice>;
export const DEVICE_PING_SECONDS = 10;
/** So long without a word, both ends let go of the turns under way. */
export const DEVICE_GONE_SECONDS = 60;

/**
 * The runner names its version, the SHA-256 of its program. The API answers any other than its own
 * with status 426 and the version to get.
 */
export const RUNNER_VERSION_HEADER = "x-runhall-runner";
/** With the value `gone` when no device has the key. A proxy in between never sets it. */
export const DEVICE_HEADER = "x-runhall-device";
/** The codes that end a connection for good. After any other, the runner connects again. */
export const DEVICE_CLOSED = { gone: 4401, replaced: 4409 } as const;

/** The last 24 hours, or so many days until today. */
export const planPeriod = z.enum(["24h", "7d", "30d", "90d"]);
export type PlanPeriod = z.infer<typeof planPeriod>;
export const planUsageInput = z.object({ period: planPeriod });
/** What the caller used of their own plans in Runhall. */
export const planUsage = z.object({
  /** When each bar begins, oldest first: hours for 24h and otherwise days, in UTC. */
  starts: z.array(instant),
  /** Empty bars have none. */
  rows: z.array(
    tokenCounts.extend({
      start: instant,
      harness: harnessName,
      model: z.string(),
      /** In US dollars, what it would cost through the API. Null without a known price. */
      cost: z.number().nullable(),
      /** How much more it would cost without a cache. */
      saved: z.number().nullable(),
    }),
  ),
  /** False when nobody could get the list of prices. */
  hasPrices: z.boolean(),
  /** The coding tools that a plan pays now, on each computer. */
  plans: z.array(
    z.object({
      harness: harnessName,
      plan: z.string().nullable(),
      limits: planLimits.nullable(),
      device: z.object({
        id,
        name: z.string(),
        isOnline: z.boolean(),
        /** Someone chose Refresh, and it has not answered yet. */
        isReading: z.boolean(),
      }),
    }),
  ),
});
export type PlanUsage = z.infer<typeof planUsage>;
