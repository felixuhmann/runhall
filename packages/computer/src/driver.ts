import type { Driver, Takeover } from "./contract.ts";
import { Problem } from "./problem.ts";
import { settings } from "./settings.ts";

/**
 * The person who has the screen, or null. Agents get nothing as long as there is one. Their input only
 * counts between the end of the last agent action and the hand-back. This process is the only one that
 * hands the screen out.
 */
let driver: (Takeover & { since: string; until: number; hasInput: boolean }) | null = null;

/** Browser and screen actions of agents that have begun. */
const actions = new Set<Promise<unknown>>();

export const currentDriver = (): Driver | null =>
  driver && {
    thread: driver.thread,
    since: driver.since,
    person: driver.person,
    name: driver.name,
    until: new Date(driver.until).toISOString(),
  };

/** Whether keys and clicks of this person reach the screen now. */
export const hasInput = (person: string) => driver?.person === person && driver.hasInput;

export const driving = () => driver?.hasInput === true;

export const isOverdue = () => driver !== null && Date.now() > driver.until;

/** Counts a key or a pressed button of the driver. */
export function keepDriving() {
  if (driver) {
    driver.until = Date.now() + settings.TAKEOVER_SECONDS * 1000;
  }
}

export function setDriver(next: Takeover | null) {
  driver = next && { ...next, since: new Date().toISOString(), until: 0, hasInput: false };
  keepDriving();
}

export function setInput(isOpen: boolean) {
  if (driver) {
    driver.hasInput = isOpen;
  }
}

/**
 * Runs an action of an agent, unless a person has the screen. The answer of an action that a takeover
 * overtook is withheld too, because it could show what the person types.
 */
export async function asAgentAction<Result>(act: () => Promise<Result>) {
  if (driver) {
    throw takenOver(driver.name, "");
  }
  const action = act();
  actions.add(action);
  await Promise.allSettled([action]);
  actions.delete(action);
  const overtakenBy = currentDriver();
  if (overtakenBy) {
    throw takenOver(overtakenBy.name, "This action may have happened. ");
  }
  return await action;
}

const takenOver = (name: string, before: string) =>
  new Problem(
    "taken_over",
    before +
      name +
      " has taken over the screen and may be typing a password. You get no page text, clicks or pictures until they hand it back. Go on with commands, or call ask_to_take_over to wait.",
  );

export const actionsFinished = () => Promise.allSettled(actions);
