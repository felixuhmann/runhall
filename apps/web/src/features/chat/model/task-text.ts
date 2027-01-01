import type { Task } from "@company/shared";
import { nameOfLookup } from "./lookup-text.ts";
import { pauseText } from "./pauses.ts";
import { connectedActivity } from "./thread-text.ts";
import { shortCommand } from "./work-text.ts";

/** How a task stands, for its row. */
export function labelOfTask({ state, reason, activity, agent, waitingOn }: Task) {
  if (reason === "deleted") {
    return "Agent deleted";
  }
  if (state === "complete") {
    return "Done";
  }
  if (state === "stopped") {
    return "Stopped";
  }
  if (reason === "request") {
    return "Waiting for your decision";
  }
  if (reason) {
    // A task also waits when an agent it handed on to is paused, any number of levels below.
    const who = waitingOn && waitingOn.id !== agent.id ? `${waitingOn.name} is paused` : "Paused";
    return `${who}. ${pauseText(reason)}`;
  }
  if (!activity) {
    return "Working";
  }
  if (activity.waitsFor) {
    return `Waiting for ${activity.waitsFor}`;
  }
  if (activity.status === "queued") {
    return "Waiting to start";
  }
  if (activity.status === "complete") {
    return "Waiting for results";
  }
  if (activity.doing === "retrying") {
    return "Trying again";
  }
  if (activity.doing === "summarizing") {
    return "Summarizing";
  }
  if (activity.doing) {
    return connectedActivity(activity.doing);
  }
  if (activity.lookup) {
    return nameOfLookup(activity.lookup);
  }
  if (activity.command) {
    return `Running ${shortCommand(activity.command)}`;
  }
  return activity.writing ? "Writing" : "Thinking";
}
