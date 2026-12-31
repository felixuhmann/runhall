// Removes the computers that belong to one database, before that database goes away. The label is a
// random ID that only this database has, so nothing of anyone else is touched.
import { z } from "zod";
import { runSql } from "../fresh-database.mts";
import { docker } from "./docker.ts";

/** No such database, table or column. */
const MISSING = new Set(["3D000", "42P01", "42703"]);

const installations = z.array(z.object({ docker_label: z.string() }));

export async function removeComputers(url: string) {
  let rows: Array<unknown>;
  try {
    rows = await runSql(url, 'SELECT "docker_label" FROM "installation"');
  } catch (error) {
    // There is no such database, or it is from before there were computers.
    if (error instanceof Error && "code" in error && MISSING.has(String(error.code))) {
      return;
    }
    throw error;
  }
  for (const { docker_label: label } of installations.parse(rows)) {
    const found = (...list: Array<string>) =>
      docker(...list, "--quiet", "--filter", "label=runhall.installation=" + label)
        .split("\n")
        .filter(Boolean);
    for (const id of found("ps", "--all")) {
      docker("rm", "--force", id);
    }
    for (const id of found("volume", "ls")) {
      docker("volume", "rm", id);
    }
    for (const id of found("network", "ls")) {
      docker("network", "rm", id);
    }
  }
}

/** A template for `docker inspect`, whose labels are at another place in each kind of thing. */
const labels = (at: string) =>
  `{{index ${at} "runhall.installation"}} {{index ${at} "runhall.computer"}}`;

/**
 * What the only computer of an agent is called in Docker. Fails unless both the container and the
 * volume of that name carry its ID and the label of this database, because other checkouts and
 * installations have computers in the same Docker.
 */
export async function computerOf(url: string, agentId: string) {
  if (!/^[\da-f-]{36}$/u.test(agentId)) {
    throw new Error("This is no ID of an agent: " + agentId);
  }
  const rows = await runSql(
    url,
    `SELECT "id", (SELECT "docker_label" FROM "installation") AS "label"
     FROM "computer" WHERE "agent_id" = '${agentId}'`,
  );
  if (rows.length !== 1) {
    throw new Error("This agent has " + rows.length + " computers, and it has to be one");
  }
  const { id, label } = z.object({ id: z.string(), label: z.string() }).parse(rows[0]);
  const name = "runhall-" + id;
  const wanted = label + " " + id;
  if (
    docker("container", "inspect", "--format", labels(".Config.Labels"), name) !== wanted ||
    docker("volume", "inspect", "--format", labels(".Labels"), name) !== wanted
  ) {
    throw new Error("Not the computer of this copy: " + name);
  }
  return name;
}

if (process.argv[1] === import.meta.filename) {
  await removeComputers(process.env.DATABASE_URL ?? "");
}
