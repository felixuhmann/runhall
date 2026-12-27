import { z } from "zod";

/**
 * What a computer answers over HTTP. The API and the worker talk to the published port on 127.0.0.1.
 *
 * Every request carries `Authorization: Bearer <key>`. Without the right key the answer is 401 without
 * a body, which also happens when another program has received the port of a computer that is asleep.
 * Every other answer carries `runhall-computer`, so an answer of another program is never taken for one.
 * The key keeps other programs on the server out. The agent is root in its computer and can find it.
 *
 * A computer never falls asleep while it works on a request. On its way there it answers `asleep` for
 * about a second, at most 11, while Docker still shows it as running. Nothing happened then: wake it, ask
 * for the port again, which changes with every start, and send the request again.
 *
 * | Request                                       | Body          | Answer                          | Repeat |
 * | --------------------------------------------- | ------------- | ------------------------------- | ------ |
 * | `GET /status`                                 |               | `status`, never keeps it awake  | yes    |
 * | `POST /sleep`                                 |               | 204, or `busy`                  | yes    |
 * | `PUT /runs/:run/commands/:id`                 | `newCommand`  | `command`                       | yes    |
 * | `GET /runs/:run/commands/:id?after=&wait=`    |               | `commandOutput`                 | yes    |
 * | `DELETE /runs/:run/commands/:id`              |               | 204 when its processes are gone | yes    |
 * | `DELETE /runs/:run`                           |               | 204, for all commands of a run  | yes    |
 * | `DELETE /runs/:run/mouse`                     |               | 204, releases the mouse         | yes    |
 * | `GET /files?path=`                            |               | the bytes                       | yes    |
 * | `PUT /files?path=&overwrite=`                 | the bytes     | 204 or `exists`                 | yes    |
 * | `PUT /folders?path=`                          | a zip         | 204                             | yes    |
 * | `POST /threads/:thread/page`                  | `pageAction`  | `page` or `busy`                | `read` |
 * | `GET /threads/:thread/picture`                |               | a tab JPEG or `busy`            | yes    |
 * | `POST /runs/:run/screen?thread=`              | `screenAction`| a screen JPEG or `busy`         | `look` |
 * | `PUT /driver`                                 | `takeover`    | `driver` or `busy`              | yes    |
 * | `DELETE /driver?person=`                      |               | `driver`, null or `busy`        | yes    |
 * | `PUT /recordings/:id?person=&thread=`         |               | `recording` or `busy`           | yes    |
 * | `GET /recordings/:id?after=`                  |               | `recording`                     | yes    |
 * | `POST /recordings/:id/stop?person=&thread=`   |               | `recording`                     | yes    |
 * | `DELETE /recordings/:id?person=&thread=`      |               | 204, also when it is gone       | yes    |
 * | `GET /viewers?person=&access=`, WebSocket     |               | VNC (RFB 3.8) as binary frames  | yes    |
 *
 * Repeat says what a caller may send again after a refused or broken connection. The other actions on a
 * page or the screen may have happened, so their result is unknown and they are never sent again. To
 * keep that rare, ask for the status until it answers, and only then send the action.
 *
 * Write files and folders only in the home folder. With `overwrite=false`, an existing file with the same bytes
 * also answers 204, so a lost reply is safe to retry. Different contents answer `exists` (409).
 * With `overwrite=true`, the complete upload replaces the destination.
 *
 * A folder holds what the zip has at its top, with the executable files marked as such. It appears
 * whole or not at all. When anything has its name already, that stays as it is and the answer is 204
 * too, because the agent may have changed its copy.
 *
 * A busy tab is still doing the previous action. Read again shortly. Screen input also answers
 * `busy` when another run has the mouse or the thread cannot bring its tab to the front in Chromium.
 *
 * The relay checks the Origin and access to the thread, then opens a new connection without an Origin.
 * It sends `watch` for readers or `act` for writers, and closes the socket if the session or access ends.
 * Only an `act` socket of the current driver gets pictures during a takeover or sends input.
 *
 * Repeating a takeover while it is active does not move the tab or reset its clock. A hand-back
 * and a recording stop may be repeated until a new takeover or recording begins.
 * Page notes say “Downloading to” when a download starts and “Downloaded to” once the file is ready
 * in ~/threads/:thread/. The status counts unfinished downloads.
 *
 * A stop is final. A command or a screen action of a stopped run that arrives later does not start.
 *
 * A failed request answers with `problem`. Its message is written for the model.
 * Paths are absolute or start in the home folder. Everything runs as the user `agent`.
 */
export const CONTROL_PORT = 4400;

/** On every answer to a request with the right key. An answer without it is from another program. */
export const ANSWER_HEADER = "runhall-computer";

export const SCREEN = { width: 1280, height: 800 };

export const problemReason = z.enum([
  "invalid",
  "not_found",
  "exists",
  /** The computer, tab, mouse or recording is already in use. */
  "busy",
  /** The action itself did not work, for example because an element is gone. */
  "failed",
  /** A person has taken over the screen. */
  "taken_over",
  "asleep",
]);

export const problem = z.object({ reason: problemReason, message: z.string() });

export const problemStatus = {
  invalid: 400,
  not_found: 404,
  exists: 409,
  busy: 409,
  failed: 422,
  taken_over: 423,
  asleep: 503,
} as const satisfies Record<z.infer<typeof problemReason>, number>;

/** Runs, commands and threads name their own files, so their IDs are plain. */
export const runId = z.string().regex(/^[\w-]{1,100}$/u);
export const threadId = runId;
export const commandId = z.string().regex(/^[\w.:-]{1,200}$/u);

const path = z.string().min(1).max(4000);
const text = z.string().max(100_000);

export const newCommand = z.object({
  command: z.string().min(1).max(100_000),
  /** Is created when it is missing. */
  folder: path,
});

const milliseconds = z.number();

/** A command survives sleep and updates of the image for at least this long. */
export const COMMAND_MEMORY_MS = 24 * 60 * 60 * 1000;

/** Until it is forgotten, sending the same command again never starts it twice. */
export const commandState = z.discriminatedUnion("state", [
  z.object({ state: z.literal("running") }),
  z.object({ state: z.literal("ended"), exitCode: z.number(), milliseconds }),
  z.object({
    state: z.literal("stopped"),
    because: z.enum(["asked", "too_much_output", "too_long", "disk_full"]),
    milliseconds,
  }),
  /** The computer stopped while it ran, or its result could not be kept. What it did is unknown. */
  z.object({ state: z.literal("interrupted") }),
]);

export const command = z.object({
  state: commandState,
  /** The file on the computer with the full output. */
  log: z.string(),
});

export const outputQuery = z.object({
  /** A byte offset, or a negative number for that many bytes before the end. */
  after: z.coerce.number().int().default(0),
  /** Seconds to wait for new output or the end. */
  wait: z.coerce.number().min(0).max(60).default(0),
});

export const commandOutput = command.extend({
  /** At most 64 KB, cut between characters. */
  output: z.string(),
  /** Where the next request continues. There is more to read now while it is less than `size`. */
  next: z.number(),
  size: z.number(),
});

export const fileQuery = z.object({ path });
export const uploadQuery = fileQuery.extend({ overwrite: z.enum(["true", "false"]) });

/** The element line on the approved card, or null when no approval was needed. */
const expect = z.string().min(1).nullable();
const ref = z.string().regex(/^\w{1,30}$/u);

/** Each thread has a tab of its own. `ref` lasts until the document changes or the element disappears, as in `[ref=7a6df903_e3]`. */
export const pageAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("open"), url: z.string().min(1).max(4000) }),
  /** Reads on from `after`, a character offset, on a long page. */
  z.object({ action: z.literal("read"), after: z.number().int().min(0) }),
  z.object({ action: z.literal("click"), ref, expect }),
  z.object({ action: z.literal("hover"), ref, expect }),
  z.object({ action: z.literal("fill"), ref, expect, text }),
  /** By the label or the value of the option. */
  z.object({ action: z.literal("select"), ref, expect, text }),
  /** Such as `Enter` or `Control+a`, in an element or in the page. */
  z.object({
    action: z.literal("press"),
    ref: ref.nullable(),
    expect,
    key: z.string().min(1).max(50),
  }),
]);

export const page = z.object({
  url: z.string(),
  title: z.string(),
  /** Elements and their references. Passwords read `(hidden)`, here and in every other answer about a page. */
  text: z.string(),
  /** The offset to read on from, or null at the end. */
  next: z.number().nullable(),
  /** Dialogs that were answered and files that were downloaded, again with each `read` until the next action. */
  notes: z.array(z.string()),
});

const x = z
  .number()
  .int()
  .min(0)
  .max(SCREEN.width - 1);
const y = z
  .number()
  .int()
  .min(0)
  .max(SCREEN.height - 1);

/** Coordinates are pixels of the whole screen, also after looking at an area. */
export const screenAction = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("look"),
    /** Comes back at double size. */
    area: z
      .object({ x, y, width: z.number().int().min(1), height: z.number().int().min(1) })
      .refine((area) => area.x + area.width <= SCREEN.width, "is wider than the screen")
      .refine((area) => area.y + area.height <= SCREEN.height, "is higher than the screen")
      .nullable(),
  }),
  z.object({
    action: z.literal("click"),
    x,
    y,
    button: z.enum(["left", "middle", "right"]),
    times: z.number().int().min(1).max(3),
  }),
  z.object({ action: z.literal("drag"), x, y, toX: x, toY: y }),
  z.object({
    action: z.literal("scroll"),
    x,
    y,
    direction: z.enum(["up", "down", "left", "right"]),
    steps: z.number().int().min(1).max(50),
  }),
  z.object({ action: z.literal("type"), text }),
  /** Names of X keys, such as `Return` or `ctrl+l`. */
  z.object({ action: z.literal("press"), keys: z.string().regex(/^\w+(?:\+\w+)*$/u) }),
]);

const person = z.string().min(1).max(100);

export const takeover = z.object({
  person,
  name: z.string().min(1).max(200),
  /** Brings this thread's tab to the front. */
  thread: threadId.nullable(),
});

/** Moves on with each key and pressed button of the driver. */
export const driver = takeover.extend({ id: z.uuid(), remainingMs: z.int().nonnegative() });

export const personQuery = z.object({ person });
export const viewerQuery = personQuery.extend({ access: z.enum(["watch", "act"]) });
export type Viewer = z.infer<typeof viewerQuery>;

const target = z.object({ role: z.string(), name: z.string() });

/** `url` is the page without what could be a secret in its address. `value` is null for a secret. */
export const recordedAction = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("navigate"), url: z.string() }),
  z.object({ kind: z.literal("click"), url: z.string(), target }),
  z.object({ kind: z.literal("type"), url: z.string(), target, value: z.string().nullable() }),
  z.object({ kind: z.literal("choose"), url: z.string(), target, value: z.string().nullable() }),
  z.object({ kind: z.literal("check"), url: z.string(), target, checked: z.boolean() }),
  z.object({ kind: z.literal("upload"), url: z.string(), target, value: z.string() }),
  z.object({ kind: z.literal("press"), url: z.string(), target, key: z.enum(["Enter", "Escape"]) }),
]);

export const recordingQuery = z.object({ after: z.coerce.number().int().min(0).default(0) });

/** Whose recording it is, and in which thread. Nobody else can stop, read or delete it. */
export const recordingOwner = personQuery.extend({ thread: threadId });

const recordingState = z.enum(["recording", "ended"]);

/**
 * Only in memory. It ends with the takeover, after 10 minutes or 1,000 actions, and is gone 5 minutes
 * later, with sleep or when its person begins another one in the same thread. Nobody else can begin
 * one before that.
 */
export const recording = z.object({
  state: recordingState,
  /** Those from number `after` on. */
  actions: z.array(recordedAction),
  /** What the page in view said when it ended, or null while it runs or without such a page. */
  page: z.string().nullable(),
});

export const status = z.object({
  /** Whole seconds toward automatic sleep. Zero while the computer is in use. */
  idleSeconds: z.number().int().nonnegative(),
  /** Size of the home folder at wake, or null until measured. */
  homeBytes: z.number().int().nonnegative().nullable(),
  /** Commands that have not returned. */
  running: z.number(),
  downloads: z.number(),
  viewers: z.number(),
  driver: driver.nullable(),
  recording: recordingOwner
    .extend({
      id: z.string(),
      state: recordingState,
      milliseconds: z.number(),
      /** How many. */
      actions: z.number(),
    })
    .nullable(),
});

export type ProblemReason = z.infer<typeof problemReason>;
export type NewCommand = z.infer<typeof newCommand>;
export type CommandState = z.infer<typeof commandState>;
export type Command = z.infer<typeof command>;
export type CommandOutput = z.infer<typeof commandOutput>;
export type PageAction = z.infer<typeof pageAction>;
export type ComputerPage = z.infer<typeof page>;
export type ScreenAction = z.infer<typeof screenAction>;
export type Takeover = z.infer<typeof takeover>;
export type Driver = z.infer<typeof driver>;
export type RecordedAction = z.infer<typeof recordedAction>;
export type Recording = z.infer<typeof recording>;
export type RecordingOwner = z.infer<typeof recordingOwner>;
export type ComputerStatus = z.infer<typeof status>;

const GIGABYTE = 1024 ** 3;

export const defaultLimits = {
  processors: 2,
  memory: 4 * GIGABYTE,
  sharedMemory: GIGABYTE,
  processes: 2048,
  sleepAfterSeconds: 30 * 60,
  takeoverSeconds: 5 * 60,
  downloadBytes: 100 * 1024 ** 2,
  downloadSeconds: 30 * 60,
};

/**
 * The body for Docker's `POST /containers/create`. `network` must be a network made for computers, not
 * Docker's default bridge: only there does Docker answer names from inside the container, and the
 * private networks around it are closed.
 */
export function containerOptions(computer: {
  image: string;
  key: string;
  /** The volume with the home folder. */
  volume: string;
  network: string;
  labels: Record<string, string>;
  /** IPv4 addresses of the server itself, which the computer must not reach. */
  closedAddresses: Array<string>;
  limits: typeof defaultLimits;
}) {
  const { limits } = computer;
  return {
    Image: computer.image,
    Labels: computer.labels,
    Env: [
      "COMPUTER_KEY=" + computer.key,
      "CLOSED_ADDRESSES=" + computer.closedAddresses.join(" "),
      "SLEEP_AFTER_SECONDS=" + limits.sleepAfterSeconds,
      "DOWNLOAD_BYTES=" + limits.downloadBytes,
      "DOWNLOAD_SECONDS=" + limits.downloadSeconds,
      "TAKEOVER_SECONDS=" + limits.takeoverSeconds,
    ],
    ExposedPorts: { [CONTROL_PORT + "/tcp"]: {} },
    StopTimeout: 15,
    HostConfig: {
      Mounts: [{ Type: "volume", Source: computer.volume, Target: "/home/agent" }],
      PortBindings: { [CONTROL_PORT + "/tcp"]: [{ HostIp: "127.0.0.1", HostPort: "" }] },
      NetworkMode: computer.network,
      RestartPolicy: { Name: "no" },
      Init: true,
      // For the entrypoint, which closes the network and gives the right up.
      CapAdd: ["NET_ADMIN"],
      NanoCpus: limits.processors * 1e9,
      Memory: limits.memory,
      MemorySwap: limits.memory,
      ShmSize: limits.sharedMemory,
      PidsLimit: limits.processes,
      LogConfig: { Type: "json-file", Config: { "max-size": "10m", "max-file": "1" } },
    },
  };
}
