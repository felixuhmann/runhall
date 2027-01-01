import type { LanguageModelV4Prompt } from "@ai-sdk/provider";
import type { Runtime } from "../../app/runtime.ts";
import type { Reader } from "../../database/actors.ts";
import type { Database } from "../../database/database.ts";
import { enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import type { DeviceInUse } from "../models/open-model.service.ts";
import type { Claim } from "../runs/claims.repository.ts";
import type { TurnOf } from "./turns.repository.ts";
import { ASIDE } from "./turns.rules.ts";
import type { Cost, Read, StepPart, Word } from "./turns.rules.ts";

export interface Turn {
  id: string;
  on: DeviceInUse;
  /** What its last request asked, without the instructions. */
  prompt: LanguageModelV4Prompt;
  /** How many parts came and how many results went down. */
  heard: number;
  told: number;
  /**
   * Every call so far, those of the last step, and those of them whose result has not gone down. The
   * harness itself has the results of its own.
   */
  calls: Set<string>;
  last: Set<string>;
  waiting: Set<string>;
  /** Up to where its harness has read. */
  read: Read;
  /** Something new ends it. What it still says comes first. */
  isClosing: boolean;
  isOver: boolean;
}

/** What the turns are for, and whose they are. */
export interface TurnWork {
  runtime: Runtime;
  workspaceId: string;
  reader: Reader;
  claim: TurnOf;
  /** Whether the work still goes on and is that of this worker. */
  isHeld: (records: WorkspaceRecords) => Promise<boolean>;
}

/** What one worker knows about the turns of its work. The functions beside this change it in place. */
export interface TurnState extends Omit<TurnWork, "runtime"> {
  database: Database;
  personId: string | null;
  run: Claim | null;
  turn: Turn | null;
  /** What the harness said about its own calls while a worker that was lost had the run. */
  left: Array<Word>;
  /** Whether the plan or key of the person does not work now. Another request must not go out then. */
  isRefused: boolean;
  /** Whether the harness had begun something that no saved step says. */
  hasStarted: boolean;
  /** Whether the run waits for its device now. This worker has nothing more to do with it. */
  isWaiting: boolean;
  /** Whether a turn has closed for something new, and more can have come meanwhile. */
  hasClosed: boolean;
  /** What the harness has written of the next step so far. That step can come without it. */
  draft: string;
  /** The session that ends with the last step. */
  session: string | null;
  /** What the model had read that made the last step. */
  read: Read;
  /** What answers cost that no step says yet. */
  cost: Cost | null;
}

export const newState = ({
  runtime: { database },
  workspaceId,
  reader,
  claim,
  isHeld,
}: TurnWork): TurnState => ({
  database,
  workspaceId,
  reader,
  claim,
  isHeld,
  personId: "userId" in reader ? reader.userId : reader.privateTo,
  run: "runId" in claim ? claim : null,
  turn: null,
  left: [],
  isRefused: false,
  hasStarted: false,
  isWaiting: false,
  hasClosed: false,
  draft: "",
  session: null,
  read: ASIDE.read,
  cost: null,
});

export function addCost(
  state: TurnState,
  { picked }: DeviceInUse,
  { tokens: { input, output } }: StepPart,
) {
  const before = state.cost?.tokens ?? { input: 0, output: 0 };
  state.cost = {
    ...picked,
    tokens: { input: before.input + (input ?? 0), output: before.output + (output ?? 0) },
  };
}

export function asPerson<T>(
  { database, workspaceId, personId }: TurnState,
  work: (turns: WorkspaceRecords["turns"]) => Promise<T>,
) {
  if (personId === null) {
    throw new Error("A shared thread has no device");
  }
  return database.inWorkspace({ workspaceId, userId: personId }, ({ turns }) => work(turns));
}

/** Does nothing and returns null once the run was stopped or another worker has it. */
export const whileHeld = <T>(
  { database, workspaceId, reader, personId, isHeld }: TurnState,
  work: (turns: WorkspaceRecords["turns"]) => Promise<T>,
) =>
  enterAs(database, workspaceId, reader, async ({ records }) =>
    personId !== null && (await isHeld(records))
      ? records.actingAs(personId, () => work(records.turns))
      : null,
  );

/** What the device says next in this turn. */
export const nextNews = (state: TurnState, open: Turn) =>
  asPerson(state, (turns) => turns.news(open.id, open.heard + 1));

/** How often a worker looks for the next part. It waits longer while nothing comes. */
export const SOONEST_MS = 100;
const LATEST_MS = 1000;
export const longer = (wait: number) => Math.min(wait * 2, LATEST_MS);

/**
 * Why the plan or key failed, also when nobody has read that yet, because a message can have ended the
 * turn before, or null once its person tried again. Comes before anything that deletes a turn. Needs
 * `hold`, so that no part comes after it.
 */
export async function readRefusal(state: TurnState, { actingAs, turns }: WorkspaceRecords) {
  const { personId, claim } = state;
  const refusal = personId === null ? null : await actingAs(personId, () => turns.refusal(claim));
  state.isRefused = refusal !== null;
  return refusal;
}
