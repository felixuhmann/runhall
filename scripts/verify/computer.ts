import { basename } from "node:path";
import { databaseUrl } from "../fresh-database.mts";
import { docker } from "../stack/docker.ts";
import { computerOf } from "../stack/remove-computers.ts";
import { DATABASE, requireInstance, say } from "./state.ts";

/** Puts the only computer of this agent to sleep, or loses it with its files. */
export async function computer(change: string, agent: string) {
  requireInstance();
  const name = await computerOf(databaseUrl(DATABASE), basename(agent));
  if (change !== "sleep" && change !== "lose") {
    throw new Error("Use sleep or lose");
  }
  docker("stop", name);
  if (change === "lose") {
    docker("rm", name);
    docker("volume", "rm", name);
  }
  say(name);
}
