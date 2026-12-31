import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { browserConfig, evidence, quiet, requireInstance, say } from "./state.ts";
import type { Instance } from "./state.ts";

const PLAYWRIGHT = "node_modules/.bin/playwright";
// Playwright shares its browser names between checkouts, so the port keeps ours apart.
const sessionOf = ({ webPort }: Instance, person: string) => webPort + "-" + person;

/** Passes on what Playwright prints, and its failure. */
function playwright(person: string, args: Array<string>) {
  const session = "-s=" + sessionOf(requireInstance(), person);
  const { status: code } = spawnSync(PLAYWRIGHT, ["cli", session, ...args], { stdio: "inherit" });
  if (code !== 0) {
    process.exitCode = 1;
  }
}

const list = z.object({ browsers: z.array(z.object({ name: z.string() })).default([]) });

export function closeBrowsers(instance: Instance) {
  const { browsers } = list.parse(JSON.parse(quiet(PLAYWRIGHT, ["cli", "list", "--json"]) || "{}"));
  for (const { name } of browsers.filter((open) => open.name.startsWith(sessionOf(instance, "")))) {
    quiet(PLAYWRIGHT, ["cli", "-s=" + name, "close"]);
  }
}

/** Runs one Playwright CLI command in this person's own browser. Paths open in the running app. */
export function as(person: string, command: string, ...rest: Array<string>) {
  const { baseUrl } = requireInstance();
  const inApp = rest.map((arg) =>
    ["open", "goto", "tab-new"].includes(command) && arg.startsWith("/") ? baseUrl + arg : arg,
  );
  const config = command === "open" ? ["--config=" + browserConfig] : [];
  playwright(person, [command, ...inApp, ...config]);
}

/** Waits for text on this person's screen, and fails if it never appears. */
export async function see(person: string, text: string) {
  const session = "-s=" + sessionOf(requireInstance(), person);
  let found = "";
  for (let tries = 0; tries < 10; tries += 1) {
    found = quiet(PLAYWRIGHT, ["cli", session, "--raw", "find", text]);
    if (found.startsWith("Found")) {
      say("seen: " + text);
      return;
    }
    await sleep(300);
  }
  throw new Error(person + " does not see: " + text + "\n" + found);
}

/** Saves what this person sees as text and as a picture. */
export function proof(person: string, name: string) {
  const file = resolve(evidence, name);
  mkdirSync(dirname(file), { recursive: true });
  playwright(person, ["snapshot", "--filename=" + file + ".yml"]);
  playwright(person, ["screenshot", "--filename=" + file + ".png"]);
}
