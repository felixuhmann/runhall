import type { RequestContent, ToolRule } from "@company/shared";
import { tool } from "ai";
import type { Tool } from "ai";
import type { z } from "zod";
// oxlint-disable-next-line import/no-cycle -- A tool gets the runtime, and the runtime lists the tools.
import type { Runtime } from "../../app/runtime.ts";
import type { Reader } from "../../database/actors.ts";
import { enterAs } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import type { Job } from "../../platform/queue.ts";
import type { Address } from "../computers/computers.schemas.ts";
import type { ServerSkill } from "../connections/connections.schemas.ts";
import type { Plan } from "../runs/approvals.rules.ts";
import { SWITCHED_OFF } from "../runs/requests.text.ts";
import type { Draft } from "../runs/runs.schemas.ts";
import type { ServerAccess } from "../skills/loaded-skill.text.ts";
import type { UsedSkill } from "../skills/skills.schemas.ts";

type RunSkills = Awaited<ReturnType<WorkspaceRecords["runSkills"]["ofRun"]>>;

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

/** What a read gets. It works before the transaction that saves the step, so it opens its own. */
export interface Reading extends RunContext {
  /** One transaction, with the access that whoever reads in the thread has at that moment. */
  inRecords: <T>(work: (entry: Pick<Entry, "records" | "workspace">) => Promise<T>) => Promise<T>;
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
  /** The IDs of what it made, when the output does not name them. */
  made?: Array<string>;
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
  /**
   * Whether it saves the calling agent, or something that no two of its calls may do at once. It takes
   * the lock on the agent alone, ahead of that on its rule.
   */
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
interface Setting {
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

/** Tools that share the rule that holds until an editor chooses another. */
export interface Family {
  rule: ToolRule;
  /** Whether an agent has them only where there are computers for agents. */
  needsComputer?: true;
  tools: Record<string, ToolSpec>;
}

/** Every tool that Runhall itself brings, by its name and in the order in which a model gets them. */
export type AgentTools = ReadonlyMap<
  string,
  Pick<Family, "rule" | "needsComputer"> & { spec: ToolSpec }
>;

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

const reading = (context: RunContext): Reading => ({
  ...context,
  inRecords: (work) =>
    enterAs(context.runtime.database, context.job.workspaceId, context.reader, work),
});

/** The SDK validates the input and runs reads during the step. It can repeat them. */
export function reads<Input>({
  description,
  input,
  offered = always,
  setting,
  run,
}: Definition<Input> & {
  setting: Setting | null;
  run: (context: Reading, input: Input) => Promise<object | string>;
}): ToolSpec {
  return {
    effect: "read",
    offered,
    setting,
    tool: (context, isSwitchedOff) =>
      tool({
        description,
        inputSchema: input,
        execute: async (given) => {
          if (!offered(context)) {
            return unavailable;
          }
          return (await isSwitchedOff()) ? SWITCHED_OFF : run(reading(context), given);
        },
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

/** The same for a tool that also gets what its `bring` brought. */
export type Knowing<Input, Brought, Result> = (
  call: Call,
  input: Input,
  brought: Brought,
) => Promise<Result>;

/** People can switch it off, or have it ask them first with `card`. */
export const writes = <Input, Brought = null>({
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
  /** What it brings is null until it has. */
  bring?: (context: Bringing, input: Input) => Promise<Brought | string>;
  /** Takes the locks that a change of what it shows needs, so that nothing changes before `run`. */
  card: Knowing<Input, Brought | null, Approvable | string>;
  run: Knowing<Input, Brought | null, Outcome>;
}): ToolSpec =>
  saved(definition, setting, (input) => {
    let brought: Brought | null = null;
    return {
      kind: "write",
      exclusive: exclusive?.(input) ?? false,
      into: into?.(input) ?? null,
      also: also?.(input),
      agentIds: agentIds?.(input) ?? [],
      savesAgent,
      bring:
        bring &&
        (async (context) => {
          const found = await bring(context, input);
          if (typeof found === "string") {
            return found;
          }
          brought = found;
          return null;
        }),
      card: (call) => card(call, input, brought),
      run: (call) => run(call, input, brought),
    };
  });

type Working = Pick<Call, "records" | "job" | "step">;
/** Whose work a call does, which everything that it hands on does too. */
export const workOf = async ({ records, job: { conversationId }, step }: Working) => {
  const [work] = await records.runs.worksOf([{ conversationId, step }]);
  if (!work) {
    throw new Problem("not_found");
  }
  return work;
};
/** The routine that a call works for. Null for a person. */
export const routineOf = async (call: Working) => (await workOf(call)).routineId;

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
