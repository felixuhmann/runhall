import type { Routine } from "@company/shared";
import { ChevronRight, House, Laptop } from "lucide-react";
import { useId, useState } from "react";
import { Checklist, toggled } from "@/components/common/checklist";
import { NotLoaded } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { OptionSelect } from "@/components/common/option-select";
import { TextField } from "@/components/common/text-field";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { FieldDescription, FieldError, FieldLegend, FieldSet } from "@/components/ui/field";
import { sourceIdOf } from "@/features/models/model/sources";
import { PeopleGroup } from "@/features/people/parts/people-group";
import type { RoutineValues, RoutineWords } from "@/features/routines/model/form";
import { FixedField } from "@/features/routines/parts/form/fixed-field";
import type { Choices } from "@/features/routines/parts/form/use-choices";
import { useShell } from "@/hooks/use-shell";

interface Props {
  /** Null for a new one. */
  routine: Routine | null;
  /** Whether its runs answer in one thread, which then says where they run. */
  isInThread: boolean;
  isShared: boolean;
  values: RoutineValues;
  words: RoutineWords;
  choices: Choices;
  hearers: Routine["alsoHear"];
  onChange: (change: Partial<RoutineValues>) => void;
}

/** What few people need. It opens by itself when something in it is wrong, or chosen by an agent. */
export function MoreFields(props: Props) {
  const { routine, values, words, onChange } = props;
  const { computer, runsLeft, alsoHear } = values;
  const isSuggested = !routine && (computer !== null || runsLeft !== "" || alsoHear.length > 0);
  const [isOpen, setIsOpen] = useState(computer === "removed" || isSuggested);
  const isWrong = Boolean(words.computer ?? words.runsLeft ?? words.alsoHear);
  return (
    <Collapsible open={isOpen || isWrong} onOpenChange={setIsOpen}>
      <CollapsibleTrigger
        render={<Button type="button" variant="ghost" className="group/more -ml-2 max-w-full" />}
      >
        <ChevronRight
          aria-hidden
          data-icon="inline-start"
          className="transition-transform group-data-panel-open/more:rotate-90"
        />
        More
        <span className="truncate font-normal text-muted-foreground">
          Where it runs, how often, who hears about it
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mt-6 grid grid-cols-1 gap-6">
          <WhereField {...props} />
          <TextField
            label="Number of runs"
            hint="Without a number it goes on until someone ends it."
            error={words.runsLeft}
            inputMode="numeric"
            className="max-w-28"
            value={runsLeft}
            onText={(typed) => {
              onChange({ runsLeft: typed });
            }}
          />
          <HearsField {...props} />
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

const WORKSPACE = "workspace";
const REMOVED = "removed";

/** Only one for a single person can use their computer, and one that answers in a thread runs where that does. */
function WhereField({ routine, isInThread, isShared, values, words, choices, onChange }: Props) {
  if (isShared || isInThread) {
    return (
      <FixedField label="Where it runs" icon={House}>
        {isShared ? "In the workspace" : "Where the thread runs in which it answers"}
      </FixedField>
    );
  }
  const { computer } = values;
  const chosen = typeof computer === "object" ? computer : null;
  const sourceId = chosen && sourceIdOf(chosen);
  const source = choices.computers.find(({ id }) => id === sourceId);
  const models = source?.models ?? [];
  const isOffered = models.some(({ model }) => model === chosen?.model);
  return (
    <>
      <FormField label="Where it runs" hint={source?.note ?? undefined} error={words.computer}>
        {(control) => (
          <OptionSelect
            {...control}
            className="w-full"
            icon={computer === null ? <House aria-hidden /> : <Laptop aria-hidden />}
            value={computer === REMOVED ? REMOVED : (sourceId ?? WORKSPACE)}
            options={[
              { value: WORKSPACE, label: "In the workspace" },
              ...choices.computers
                .filter((it) => it.models.length > 0 || it.id === sourceId)
                .map(({ id, name }) => ({ value: id, label: name })),
              ...(computer === REMOVED
                ? [{ value: REMOVED, label: "On a computer that was disconnected" }]
                : []),
              ...(sourceId && !source
                ? [{ value: sourceId, label: routine?.computer?.name ?? "Your computer" }]
                : []),
            ]}
            onChange={(next) => {
              const [first] = choices.computers.find(({ id }) => id === next)?.models ?? [];
              // One that offers nothing now stays as it is, and never becomes the workspace.
              if (first || next === WORKSPACE) {
                onChange({ computer: first ?? null });
              }
            }}
          />
        )}
      </FormField>
      {choices.failedComputers ? (
        <NotLoaded query={choices.failedComputers}>Your computers did not load.</NotLoaded>
      ) : null}
      {chosen ? (
        <FormField label="Model">
          {(control) => (
            <OptionSelect
              {...control}
              className="w-full"
              value={chosen.model}
              options={[
                ...models.map(({ model }) => ({
                  value: model,
                  label: source?.titles.get(model) ?? model,
                })),
                ...(isOffered ? [] : [{ value: chosen.model, label: chosen.model }]),
              ]}
              onChange={(model) => {
                onChange({ computer: { ...chosen, model } });
              }}
            />
          )}
        </FormField>
      ) : null}
    </>
  );
}

function HearsField(props: Props) {
  const { routine, isShared, values, words, choices, hearers, onChange } = props;
  const { me } = useShell();
  const noteId = useId();
  if (!isShared) {
    return (
      <FixedField label="Who hears about it" icon={null}>
        Only you, because nobody else sees it
      </FixedField>
    );
  }
  const always = routine
    ? routine.owners.filter(({ id }) => !hearers.some((it) => it.id === id)).map(({ id }) => id)
    : [me.user.id];
  // Also one who cannot use the agent that someone chose since, so that they can be taken off.
  const lost = [...new Set([...hearers.map(({ id }) => id), ...values.alsoHear])].filter(
    (id) => !choices.people.some(({ userId }) => userId === id),
  );
  return (
    <FieldSet className="min-w-0" aria-describedby={noteId}>
      <FieldLegend variant="label">Who hears about it</FieldLegend>
      <div className="grid gap-2">
        {choices.failedPeople ? (
          <NotLoaded query={choices.failedPeople}>
            The people who can use this agent did not load.
          </NotLoaded>
        ) : (
          <Checklist label="Who hears about it" placeholder="Find a person…">
            <PeopleGroup
              members={[
                ...choices.people,
                ...lost.map((id) => ({
                  userId: id,
                  name:
                    choices.names.get(id) ?? hearers.find((it) => it.id === id)?.name ?? "Someone",
                  email: choices.arePeopleKnown ? "Cannot use this agent" : "",
                })),
              ]}
              chosen={values.alsoHear}
              fixed={({ userId }) => (always.includes(userId) ? "Always hears about it" : null)}
              onToggle={(userId) => {
                onChange({ alsoHear: toggled(values.alsoHear, userId) });
              }}
            />
          </Checklist>
        )}
        {words.alsoHear ? (
          <FieldError id={noteId}>{words.alsoHear}</FieldError>
        ) : (
          <FieldDescription id={noteId}>
            They hear what its runs find and when they fail, and own the threads of its runs.
          </FieldDescription>
        )}
      </div>
    </FieldSet>
  );
}
