import { z } from "zod";

const id = z.uuid().toLowerCase();
const instant = z.iso.datetime();
const devicePlatform = z.enum(["macos", "linux"]);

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

export const device = z.object({
  id,
  name: z.string(),
  platform: devicePlatform,
  isOnline: z.boolean(),
  /** Null until it connects for the first time. */
  seenAt: instant.nullable(),
});
export type Device = z.infer<typeof device>;
export const devices = z.object({
  devices: z.array(device),
  /** What to run on a computer to add it. */
  command: z.string(),
});

/** The largest message on any WebSocket of the API, in bytes. */
export const SOCKET_MESSAGE_LIMIT = 300_000;
/** What the API sends to a computer that is connected, as JSON. */
export const toDevice = z.discriminatedUnion("type", [z.object({ type: z.literal("ping") })]);
export type ToDevice = z.infer<typeof toDevice>;
/** What the computer sends back. It is online as long as it answers. */
export const fromDevice = z.discriminatedUnion("type", [z.object({ type: z.literal("pong") })]);
export type FromDevice = z.infer<typeof fromDevice>;
export const DEVICE_PING_SECONDS = 10;

/**
 * The runner names its version, the SHA-256 of its program. The API answers any other than its own
 * with status 426 and the version to get.
 */
export const RUNNER_VERSION_HEADER = "x-runhall-runner";
/** With the value `gone` when no device has the key. A proxy in between never sets it. */
export const DEVICE_HEADER = "x-runhall-device";
/** The codes that end a connection for good. After any other, the runner connects again. */
export const DEVICE_CLOSED = { gone: 4401, replaced: 4409 } as const;
