import { loggedKindName, mentionedIn, withNames } from "@company/shared";
import type { LogActivityInput, LoggedActivity } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import { alone } from "../customers/customers.service.ts";
import { reachAgents } from "../threads/work.service.ts";
import { addActivity, liveTarget } from "./sales-activity.service.ts";

function nameOf(input: LogActivityInput) {
  if (input.kind === "comment") {
    return input.parentId === null ? "Comment" : "Reply";
  }
  return loggedKindName[input.kind];
}

/** Each agent that something new names gets its words once. */
export async function logActivity(
  runtime: Runtime,
  actor: Actor,
  workspaceId: string,
  input: LogActivityInput,
): Promise<LoggedActivity> {
  const { database } = runtime;
  const { about, body } = input;
  const named = mentionedIn(body);
  const agentIds = named.flatMap((it) => (it.kind === "agent" ? [it.id] : []));
  await database.queue.ready();
  return enter(database, alone(actor, workspaceId), async (entry) => {
    const { records } = entry;
    if (agentIds.length === 0) {
      return (await addActivity(records, byPerson(actor), input)).activity;
    }
    const { name } = await liveTarget(records, about);
    const work = { on: about, title: `Work on ${name}` };
    const send = await reachAgents(runtime, entry, actor, work, agentIds);
    const { activity, told } = await addActivity(records, byPerson(actor), input);
    const names = await records.actors.names(named.map((it) => it.id));
    const words = withNames(body, (each) => names.get(each));
    const what = nameOf(input);
    for (const agentId of told) {
      await send(agentId, `${what} on the ${about.kind} “${name}”:\n\n${words}`);
    }
    return activity;
  });
}
