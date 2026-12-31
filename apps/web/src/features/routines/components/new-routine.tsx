import { createRoutineInput } from "@company/shared";
import type { RoutineSuggestion } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Lock, MessageSquare, Users } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { FormField } from "@/components/common/form-field";
import { FormSheet } from "@/components/common/form-sheet";
import { OptionSelect } from "@/components/common/option-select";
import { localTimeZone } from "@/components/common/time-zone";
import { agentQuery, agentsQuery } from "@/features/agents/api/queries";
import { AgentFace } from "@/features/people/parts/names";
import { useCreateRoutine } from "@/features/routines/api/mutations";
import { FixedField } from "@/features/routines/components/fixed-field";
import { RoutineForm } from "@/features/routines/components/routine-form";
import { StartFrom } from "@/features/routines/components/start-from";
import { useInChat } from "@/features/routines/hooks/use-in-chat";
import { examples, startOf } from "@/features/routines/model/examples";
import type { Example } from "@/features/routines/model/examples";
import {
  changedIn,
  fitting,
  choicesOf,
  newValues,
  refusedIn,
  valuesOf,
} from "@/features/routines/model/form";
import type { RoutineValues } from "@/features/routines/model/form";
import { routinePath } from "@/features/routines/model/routines";
import { valuesIn } from "@/features/routines/model/suggestions";
import { useCreate } from "@/hooks/use-create";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

const FOREVER = "Each run opens a new thread for the same people. Neither can change later.";

const BLANK = "";

/** A new routine: an empty form, an example, or what an agent proposed. */
export function NewRoutine({
  start,
  suggestion,
  onClose,
}: {
  /** What is filled in already. Then there is nothing to begin with instead. */
  start?: Partial<RoutineValues>;
  /** Saving adds this one, as someone changed it here. */
  suggestion?: RoutineSuggestion;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const openChat = useInChat();
  const [empty] = useState(() => newValues(localTimeZone));
  const [blank] = useState(() => ({ ...empty, ...(suggestion ? valuesIn(suggestion) : start) }));
  const [isExample, setIsExample] = useState(false);
  const [example, setExample] = useState<Example | null>(null);
  // What someone changed about an example stays while they look at another one.
  const [drafts, setDrafts] = useState<ReadonlyMap<string, RoutineValues>>(new Map());
  const from = (isExample && example) || null;
  const key = from?.name ?? BLANK;
  const values = drafts.get(key) ?? beginningOf(blank, from);
  const [picked, setPicked] = useState(suggestion?.agent.id ?? null);
  const [isForAll, setIsForAll] = useState(suggestion?.content.isShared ?? false);
  const { data } = useQuery(agentsQuery(workspace.id));
  const agents = (data ?? []).filter(({ canUse }) => canUse);
  const only = agents.length === 1 ? agents[0]?.id : undefined;
  const agent = agents.find(({ id }) => id === (picked ?? only));
  const agentId = agent?.id ?? null;
  const isPublic = agent?.access.kind === "public";
  const isShared = isPublic && isForAll;
  const fits = fitting(values, isShared);
  const mutation = useCreateRoutine(suggestion?.id);
  const create = useCreate({
    mutation,
    schema: createRoutineInput,
    what: "routine",
    action: "Save",
    fieldOf: () => undefined,
    nameOf: ({ name }) => `“${name}”`,
    isAsSent: (made) =>
      // A suggestion is added only once, so its routine is the one that this adds.
      suggestion !== undefined ||
      (made.agent.id === agentId &&
        made.isShared === isShared &&
        Object.keys(changedIn(valuesOf(made), fits)).length === 0),
    onMade: ({ id }) => {
      onClose();
      if (!suggestion) {
        void navigate(routinePath(workspace.id, id));
      }
      toast.success("Routine created");
    },
    // The form says it at the field.
    onRefused: (error) =>
      refusedIn(error)
        ? undefined
        : suggestion && codeOf(error) === "changed_elsewhere"
          ? "Someone else added this routine just now."
          : explain(error),
  });
  /** What was wrong with the last try, because it can be right now. */
  const forget = () => {
    mutation.reset();
    create.setProblem({});
  };
  const isUnsaved = [...drafts].some(([name, draft]) => {
    const begun = examples.find((it) => it.name === name) ?? null;
    return Object.keys(changedIn(beginningOf(blank, begun), draft)).length > 0;
  });
  const answersHere = suggestion?.content.answersHere === true;
  return (
    <FormSheet
      title={suggestion ? "Suggested routine" : "New routine"}
      description={
        suggestion
          ? `${suggestion.agent.name} could do this on its own. Nothing runs before you save it.`
          : "Work that an agent does on its own."
      }
      onClose={onClose}
    >
      <RoutineForm
        routine={null}
        agentId={agentId}
        isShared={isShared}
        values={values}
        written={changedIn(empty, fits)}
        isUnsaved={isUnsaved}
        start={
          suggestion || start ? null : (
            <StartFrom
              agentId={agentId}
              isExample={isExample}
              picked={example}
              onExamples={(next) => {
                setIsExample(next);
                forget();
              }}
              onPick={(next) => {
                setExample(next);
                forget();
              }}
            />
          )
        }
        agent={(isTried) =>
          suggestion && agent ? (
            <FixedField label="Agent" icon={null}>
              <span className="flex items-center gap-2">
                <AgentFace face={agent.face} />
                {agent.name}
              </span>
            </FixedField>
          ) : (
            <AgentField
              agents={agents}
              value={agentId}
              isGone={picked !== null && agentId === null}
              isMissing={isTried && agentId === null}
              isOnComputer={fits.computer !== null}
              onChange={(chosen) => {
                setPicked(chosen);
                forget();
              }}
            />
          )
        }
        audience={
          answersHere ? (
            <>
              <FixedField
                label="Who can use it"
                icon={isShared ? Users : Lock}
                hint="It answers in a thread, so it is for whoever reads that. This can never change."
              >
                {isShared && agent ? `Everyone with access to ${agent.name}` : "Only me"}
              </FixedField>
              <FixedField label="Answers in" icon={MessageSquare}>
                The thread where {suggestion.agent.name} suggested it
              </FixedField>
            </>
          ) : isPublic ? (
            <FormField label="Who can use it" hint={FOREVER}>
              {(control) => (
                <OptionSelect
                  {...control}
                  className="w-full"
                  icon={isShared ? <Users aria-hidden /> : <Lock aria-hidden />}
                  value={isShared ? "everyone" : "me"}
                  options={[
                    { value: "me", label: "Only me" },
                    { value: "everyone", label: `Everyone with access to ${agent.name}` },
                  ]}
                  onChange={(who) => {
                    setIsForAll(who === "everyone");
                    setPicked(agentId);
                  }}
                />
              )}
            </FormField>
          ) : (
            <FixedField label="Who can use it" icon={Lock} hint={FOREVER}>
              Only me
            </FixedField>
          )
        }
        save={{
          isPending: create.isPending,
          error: mutation.error,
          problem: create.problem.form,
        }}
        chat={{
          label: "Create in chat",
          begin: suggestion ? "Create the routine that you suggested." : "Create a routine.",
          open: (text) => {
            if (agentId !== null) {
              onClose();
              openChat({ agentId, isShared }, text);
            }
          },
        }}
        onChange={(change) => {
          setDrafts(new Map(drafts).set(key, { ...values, ...change }));
          // What someone writes is for the agent that stands there, also for the only one.
          setPicked(picked ?? agentId);
          forget();
        }}
        onSave={() => {
          if (agentId !== null) {
            create.send({ ...choicesOf(fits), agentId, isShared });
          }
        }}
      />
    </FormSheet>
  );
}

/** The form with nothing written yet, or with the texts of an example. */
const beginningOf = (blank: RoutineValues, example: Example | null): RoutineValues =>
  example
    ? {
        ...blank,
        name: example.name,
        instruction: example.instruction,
        when: [startOf(example, localTimeZone)],
      }
    : blank;

function AgentField({
  agents,
  value,
  isGone,
  isMissing,
  isOnComputer,
  onChange,
}: {
  agents: Array<{ id: string; name: string; face: string }>;
  value: string | null;
  /** Whether someone chose one that they can no longer use. */
  isGone: boolean;
  isMissing: boolean;
  isOnComputer: boolean;
  onChange: (agentId: string) => void;
}) {
  const { workspace } = useShell();
  const { data } = useQuery({ ...agentQuery(workspace.id, value ?? ""), enabled: value !== null });
  const hasNoModel = data?.id === value && data?.yours?.model === null && !isOnComputer;
  return (
    <FormField
      label="Agent"
      hint={
        hasNoModel
          ? `${data.name} has no model, so its runs fail until someone chooses one in its settings.`
          : undefined
      }
      error={
        isGone
          ? "You can no longer use the agent that you chose. Choose an agent."
          : isMissing
            ? "Choose an agent."
            : undefined
      }
    >
      {(control) => (
        <OptionSelect
          {...control}
          className="w-full"
          placeholder="Choose an agent"
          value={value}
          options={agents.map(({ id, name, face }) => ({
            value: id,
            name,
            label: (
              <span className="flex min-w-0 items-center gap-2">
                <AgentFace face={face} />
                <span className="truncate">{name}</span>
              </span>
            ),
          }))}
          onChange={onChange}
        />
      )}
    </FormField>
  );
}
