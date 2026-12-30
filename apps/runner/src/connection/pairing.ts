import { createHash, randomBytes } from "node:crypto";
import { BlockList, isIP } from "node:net";
import { hostname } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { DEVICE_REQUEST_MINUTES, endpoints, problem } from "@company/shared";
import type { z } from "zod";
import { devicesFolder, removeFolder, saveDevice } from "../device/folder.ts";
import { openInBrowser } from "../system/host.ts";
import type { Host } from "../system/host.ts";

const nearby = new BlockList();
for (const [network, prefix] of [
  ["127.0.0.0", 8],
  ["10.0.0.0", 8],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["169.254.0.0", 16],
] as const) {
  nearby.addSubnet(network, prefix);
}
nearby.addAddress("::1", "ipv6");
nearby.addSubnet("fc00::", 7, "ipv6");
nearby.addSubnet("fe80::", 10, "ipv6");

/** The key goes there, so anything but a private network needs HTTPS. */
export function readOrigin(address: string): string {
  const url = URL.canParse(address) ? new URL(address) : null;
  const host = url?.hostname.replaceAll(/[[\]]/gu, "") ?? "";
  const version = isIP(host);
  const isNearby =
    host === "localhost" ||
    host.endsWith(".local") ||
    (version > 0 && nearby.check(host, version === 6 ? "ipv6" : "ipv4"));
  if (url?.protocol !== "https:" && !(url?.protocol === "http:" && isNearby)) {
    throw new Error("Use the command from Your devices. Its address starts with https://");
  }
  return url.origin;
}

async function ownName({ platform, run }: Host): Promise<string> {
  const given = platform === "macos" ? await run("scutil", ["--get", "ComputerName"]) : null;
  return given?.trim() || hostname();
}

/** Undefined when nobody answered, or something that is not Runhall. */
async function ask<Output extends z.ZodType>(
  origin: string,
  { method, path, output }: { method: string; path: string; output: Output },
  init: RequestInit,
) {
  const response = await fetch(origin + path, {
    ...init,
    method,
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const body: unknown = await response?.json().catch(() => null);
  return response?.ok ? output.safeParse(body).data : problem.safeParse(body).data;
}

export interface Connected {
  folder: string;
  workspace: string;
  person: string;
}

/** Asks for a connection and waits for someone to allow it. Nothing stays here when nobody does. */
export async function connect(
  host: Host,
  {
    origin,
    name,
    program,
    opensBrowser,
    say,
    signal,
    pause = 2000,
  }: {
    origin: string;
    name: string | undefined;
    program: Uint8Array;
    opensBrowser: boolean;
    say: (line: string) => void;
    signal: AbortSignal;
    pause?: number;
  },
): Promise<Connected> {
  const key = randomBytes(32).toString("base64url");
  const made = await ask(origin, endpoints.requestDevice, {
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: (name ?? (await ownName(host))).slice(0, 60),
      platform: host.platform,
      keyHash: createHash("sha256").update(key).digest("hex"),
      folder: devicesFolder(host),
    }),
  });
  if (!made || "error" in made) {
    throw new Error(
      made?.error === "too_many_requests"
        ? "Too many computers asked to connect. Wait ten minutes and run the command again."
        : `Runhall did not answer at ${origin}. Check the address and your connection.`,
    );
  }
  const folder = await saveDevice(host, made.id, { origin, key }, program);
  try {
    say(`
  Open   ${made.link}
  Code   ${made.code}

Enter the code on that page and press Allow. It works for ${DEVICE_REQUEST_MINUTES} minutes.
`);
    if (opensBrowser) {
      openInBrowser(host, made.link);
    }
    for (;;) {
      await sleep(pause, undefined, { signal });
      const now = await ask(origin, endpoints.deviceState, {
        headers: { authorization: "Bearer " + key },
      });
      if (now && "error" in now && now.error === "not_found") {
        throw new Error(
          "Not connected. The request was refused or is over. Run the command again.",
        );
      }
      if (now && "state" in now && now.state === "allowed") {
        return { folder, workspace: now.workspace, person: now.person };
      }
    }
  } catch (error) {
    await removeFolder(folder);
    throw error;
  }
}
