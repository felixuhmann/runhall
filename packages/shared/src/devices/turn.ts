import { z } from "zod";
import { id, instant } from "../primitives.ts";
import { harnessName, deviceModelName, planFailure, tokenCounts } from "./harness.ts";
import { devicePlatform } from "./pairing.ts";

/** How the one line of the instructions begins that is new in every turn. */
export const CLOCK = "When you began this reply, it was ";

/**
 * What the agent saw on the screen of its computer, as a JPEG in base64. Null when it is missing, and
 * then `about` says so.
 */
const turnPicture = z.object({ about: z.string(), jpeg: z.string().nullable() });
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

/** What a turn has used so far of each model. */
export const turnUsage = z.array(tokenCounts.extend({ model: deviceModelName })).max(32);
export type TurnUsage = z.infer<typeof turnUsage>;
