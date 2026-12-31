import { tool } from "ai";
import type { Tool } from "ai";
import type { RequestContent } from "@company/shared";
import type { Draft } from "../runs/history.rules.ts";
import type { z } from "zod";
import { SWITCHED_OFF } from "../runs/requests.text.ts";
import { isOnDevice } from "../devices/turns.schemas.ts";
import type { Reader } from "../../database/database.ts";
import { pickedModel } from "../models/picked-model.rules.ts";
import type { Plan } from "../pages/agent-pages.service.ts";
import type { ServerAccess, UsedSkill } from "../skills/loaded-skill.text.ts";
import type { Job } from "../../platform/queue.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import type { ServerSkill } from "../connections/tools/connected-tools.ts";
import type { Address } from "../computers/computer.client.ts";
import { Problem } from "../../platform/problem.ts";
import type { Runtime } from "../../app/runtime.ts";

type RunSkills = Awaited<ReturnType<WorkspaceRecords["skills"]["ofRun"]>>;

export interface RunContext {
  runtime: Runtime;
  reader: Reader;
  job: Job;
  agentId: string;
  /** Those the run can use when its model is asked. */
  skills: RunSkills;
  /** What a look back loaded, because the run it looks at has ended and keeps its skills. Null in a run. */
  loads: Array<UsedSkill> | null;
  serverSkills: Array<ServerSkill>;
  serverAccess: ServerAccess;
  signal: AbortSignal;
  readsPictures: boolean;
  /** Whether the thread runs on a device of its person. */
  onDevice: boolean;
}

export interface Call extends RunContext {
  records: WorkspaceRecords;
  run: NonNullable<Awaited<ReturnType<WorkspaceRecords["runs"]["hold"]>>>;
  step: number;
  /** Which call of its step it is, from 1. */
  call: number;
  toolCallId: string;
}

/** Do any preparation first. Only send after markSent returns true, once. */
export interface Dispatch extends RunContext {
  approved: RequestContent | null;
  mouse: { computer: Address | null };
  step: number;
  /** Which call of its step it is, from 1. */
  call: number;
  toolCallId: string;
  markSent: (detail: Output, check?: Does<boolean>) => Promise<boolean>;
  /** What a worker that was lost had marked, for a tool that `repeats`. It is marked already. */
  sent: Sent | null;
  /** Shows people a command under way. Returns false once the run was stopped or changed hands. */
  show: (command: NonNullable<Draft["command"]>) => Promise<boolean>;
}
export interface Sent {
  runId: string;
  detail: Output;
  at: Date;
}

type Offered = (context: RunContext) => boolean;
type Output = z.core.util.JSONType;
/** What a person sees before they decide. It says everything that `run` does with the same input. */
export interface Card {
  title: string;
  content: RequestContent;
  /**
   * Whom and what it is about, by ID: the readers of a page, or the people and labels it names. The
   * same name can stand for another one by the time it runs.
   */
  plan?: Plan | { ids: Array<string> };
  /** The person who should answer. */
  askedId?: string;
}
/** `run` uses what the card was made from and looks nothing up again, so that both are the same. */
export interface Approvable extends Card {
  run: () => Promise<Outcome>;
}
/** What the model gets back, and whether something changed. People see that on the card. */
export interface Outcome {
  output: NonNullable<Output>;
  isDone: boolean;
}
type Does<Result> = (call: Call) => Promise<Result>;
/** A string instead of a card is an answer for the model, when there is nothing to decide about. */
type Shows<Shown extends Card = Card> = Does<Shown | string>;

/** What a call can know before the transaction that saves it. */
export type Bringing = RunContext & Pick<Dispatch, "step" | "call" | "signal">;

/** Without a card it always runs. A question has only the card. */
export type Write = {
  kind: "write";
  exclusive: boolean;
  /** Another thread that the call writes into. */
  into: string | null;
  /**
   * Another tool that can do a part of this too. The stricter rule of both holds. `refusal` is the
   * answer when only that one is switched off.
   */
  also?: { tool: string; refusal: string } | undefined;
  /**
   * Gets what the call needs from a computer, before its card or its transaction. It can happen more
   * than once for one call. A string is an answer for the model, and then the call does nothing.
   */
  bring?: ((context: Bringing) => Promise<string | null>) | undefined;
  /** Those that the input names, and null for the calling one. They stay as they are until it is saved. */
  agentIds: Array<string | null>;
  /** Whether it saves the calling agent, which takes the lock on it alone, ahead of that on its rule. */
  savesAgent: boolean;
} & (
  | { card: Shows<Approvable>; run: Does<Outcome> }
  | { card: null; run: Does<Output> }
  | { card: Shows; run: null }
);

export interface Outside {
  kind: "outside";
  exclusive: false;
  card: Shows | null;
  /** Null when the run was lost, and whoever has it now finds out what came of the call. */
  send: (context: Dispatch) => Promise<Outcome | null>;
  repeats: boolean;
}

/** How people see a tool in the settings of an agent. */
export interface Setting {
  title: string;
  about: string;
}

/** Without a `setting`, nobody can change the rule, because the work of an agent depends on it. */
export type ToolSpec = {
  offered: Offered;
  setting: Setting | null;
  /** The tool whose rule holds for this one too. */
  follows?: string | undefined;
} & (
  | {
      effect: "read";
      tool: (context: RunContext, isSwitchedOff: () => Promise<boolean>) => Tool;
    }
  | { effect: "write" | "outside"; tool: Tool; prepare: (input: unknown) => Write | Outside }
);

interface Definition<Input> {
  description: string;
  input: z.ZodType<Input>;
  /** Without it, every agent has the tool. */
  offered?: Offered;
}

const always: Offered = () => true;

export const unavailable = "This tool is unavailable. Nothing changed.";
const refused: Write = {
  kind: "write",
  exclusive: false,
  into: null,
  agentIds: [],
  savesAgent: false,
  card: null,
  run: async () => "The input was invalid. Nothing changed.",
};

/** The SDK validates the input and runs reads during the step. It can repeat them. */
export function reads<Input>({
  description,
  input,
  offered = always,
  setting,
  run,
}: Definition<Input> & {
  setting: Setting | null;
  run: (context: RunContext, input: Input) => Promise<object | string>;
}): ToolSpec {
  return {
    effect: "read",
    offered,
    setting,
    tool: (context, isSwitchedOff) =>
      tool({
        description,
        inputSchema: input,
        execute: async (given) =>
          !offered(context)
            ? unavailable
            : (await isSwitchedOff())
              ? SWITCHED_OFF
              : run(context, given),
      }),
  };
}

type With<Input, Result> = (call: Call, input: Input) => Promise<Result>;

/** A saved call chooses its locks before entering the transaction that also saves the receipt. */
function saved<Input>(
  { description, input, offered = always }: Definition<Input>,
  setting: Setting | null,
  write: (input: Input) => Write | Outside,
  effect: "write" | "outside" = "write",
  follows?: string,
): ToolSpec {
  return {
    effect,
    follows,
    offered,
    setting,
    tool: tool({ description, inputSchema: input }),
    prepare: (given) => {
      const { data, success } = input.safeParse(given);
      return success ? write(data) : refused;
    },
  };
}

/** People can switch it off, or have it ask them first with `card`. */
export const writes = <Input>({
  setting,
  exclusive,
  into,
  also,
  agentIds,
  savesAgent = false,
  bring,
  card,
  run,
  ...definition
}: Definition<Input> & {
  setting: Setting;
  exclusive?: (input: Input) => boolean;
  into?: (input: Input) => string;
  also?: (input: Input) => Write["also"];
  agentIds?: (input: Input) => Write["agentIds"];
  savesAgent?: boolean;
  bring?: (context: Bringing, input: Input) => Promise<string | null>;
  /** Takes the locks that a change of what it shows needs, so that nothing changes before `run`. */
  card: With<Input, Approvable | string>;
  run: With<Input, Outcome>;
}): ToolSpec =>
  saved(definition, setting, (input) => ({
    kind: "write",
    exclusive: exclusive?.(input) ?? false,
    into: into?.(input) ?? null,
    also: also?.(input),
    agentIds: agentIds?.(input) ?? [],
    savesAgent,
    bring: bring && ((context) => bring(context, input)),
    card: (call) => card(call, input),
    run: (call) => run(call, input),
  }));

/**
 * Whether the plan or key has failed in the turn that makes this call. What starts or goes on because
 * of it would make another request there before its person says so.
 */
export const isPlanOut = async ({ records, reader, job }: Call) => {
  const personId = "userId" in reader ? reader.userId : reader.privateTo;
  return (
    personId !== null &&
    (await records.actingAs(personId, () => records.turns.refusal(job))) !== null
  );
};

/**
 * What the threads run on that this call starts. Work on a device stays on it, and other work has the
 * model of its agent. What has lost its model never moves to one that the workspace pays. The caller is
 * held, so this is what it runs on now, also when someone allowed the call later.
 */
export const modelChooser = async ({ records, job }: Call) => {
  const own = (await records.runs.thread(job.conversationId))?.model ?? null;
  return (agent: Parameters<typeof pickedModel>[0]) =>
    own && !isOnDevice(own) ? pickedModel(agent) : own;
};

/** Whose work a call does, which everything that it hands on does too. */
export const workOf = async ({ records, job: { conversationId }, step }: Call) => {
  const [work] = await records.runs.worksOf([{ conversationId, step }]);
  if (!work) {
    throw new Problem("not_found");
  }
  return work;
};
/** The routine that a call works for. Null for a person. */
export const routineOf = async (call: Call) => (await workOf(call)).routineId;

export const refusal = (output: string): Outcome => ({ output, isDone: false });

/** For a tool that looks at everything once, for its card and for what it then does. */
export const prepared = <Input>(prepare: With<Input, Approvable | string>) => ({
  card: prepare,
  run: async (call: Call, input: Input): Promise<Outcome> => {
    const found = await prepare(call, input);
    return typeof found === "string" ? refusal(found) : found.run();
  },
});

/**
 * The worker releases the thread lock before this runs. A thrown error after dispatch means unknown,
 * unless the call `repeats`: then the next worker makes it again, and the tool sees to it that this
 * does nothing twice.
 */
export const outside = <Input>({
  setting,
  card,
  run,
  repeats = false,
  follows,
  ...definition
}: Definition<Input> & {
  run: (context: Dispatch, input: Input) => Promise<Outcome | null>;
  repeats?: boolean;
  follows?: string;
} & (
    | { setting: Setting; card: With<Input, Card | string> }
    | { setting: null; card: null }
  )): ToolSpec =>
  saved(
    definition,
    setting,
    (input) => ({
      kind: "outside",
      exclusive: false,
      card: card && ((call: Call) => card(call, input)),
      send: (context: Dispatch) => run(context, input),
      repeats,
    }),
    "outside",
    follows,
  );

/** Part of how an agent works, so it always runs. */
export const works = <Input>({
  exclusive,
  run,
  ...definition
}: Definition<Input> & {
  exclusive?: (input: Input) => boolean;
  run: With<Input, Output>;
}): ToolSpec =>
  saved(definition, null, (input) => ({
    kind: "write",
    exclusive: exclusive?.(input) ?? false,
    into: null,
    agentIds: [],
    savesAgent: false,
    card: null,
    run: (call) => run(call, input),
  }));

/** Only ever shows a card. What a person answers comes back as their words. */
export const asks = <Input>({
  card,
  ...definition
}: Definition<Input> & { card: With<Input, Card | string> }): ToolSpec =>
  saved(definition, null, (input) => ({
    kind: "write",
    exclusive: false,
    into: null,
    agentIds: [],
    savesAgent: false,
    card: (call) => card(call, input),
    run: null,
  }));
