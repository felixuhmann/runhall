import { MessageSquare } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { CancelButton } from "@/components/common/form-dialog";
import { FormField } from "@/components/common/form-field";
import { LeaveGuard } from "@/components/common/leave-guard";
import { TextField } from "@/components/common/text-field";
import { localTimeZone } from "@/components/common/time-zone";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { RoutineValues } from "@/features/routines/model/form";
import { MoreFields } from "@/features/routines/parts/form/more-fields";
import { useRoutineCheck } from "@/features/routines/parts/form/use-routine-check";
import type { Checked } from "@/features/routines/parts/form/use-routine-check";
import { WhenField } from "@/features/routines/parts/form/when-field";

interface RoutineFormProps extends Checked {
  /** Whether its runs answer in one thread, and not each in a new one. */
  isInThread: boolean;
  isShared: boolean;
  /** Stands above the agent. */
  start?: ReactNode;
  /** The field of the agent. It says that one is missing once someone tried to go on without. */
  agent: (isTried: boolean) => ReactNode;
  /** The field that says who can use it. */
  audience: ReactNode;
  save: Checked["save"] & {
    /** What the button does. */
    action: { icon: LucideIcon; label: string };
  };
  /** Null where the chat could not do the same. */
  chat: { label: string; begin: string; open: (text: string) => void } | null;
  onChange: (change: Partial<RoutineValues>) => void;
}

const NameAndInstruction = ({
  values,
  words,
  onChange,
}: {
  values: RoutineValues;
  words: { name?: string; instruction?: string };
  onChange: (change: Partial<RoutineValues>) => void;
}) => (
  <>
    <TextField
      label="Name"
      error={words.name}
      value={values.name}
      onText={(name) => {
        onChange({ name });
      }}
    />
    <FormField
      label="Instruction"
      hint="What its agent does each time, and what it should tell you."
      error={words.instruction}
    >
      {(control) => (
        <Textarea
          {...control}
          className="max-h-72 min-h-24"
          value={values.instruction}
          onChange={({ target }) => {
            onChange({ instruction: target.value });
          }}
        />
      )}
    </FormField>
  </>
);

/** All that someone can choose about a routine. New and Edit put around it what differs. */
export function RoutineForm(props: RoutineFormProps) {
  const {
    routine,
    agentId,
    isInThread,
    isShared,
    values,
    hearers,
    start,
    notice,
    agent,
    audience,
    save,
    chat,
    onChange,
  } = props;
  const { isPending } = save;
  const check = useRoutineCheck(props);
  const { choices, words, isTried, told, draft, trySave } = check;
  return (
    <form
      ref={check.form}
      noValidate
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        if (!isPending && !notice) {
          trySave();
        }
      }}
    >
      <LeaveGuard draft={draft} />
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        <fieldset disabled={isPending} className="grid min-w-0 grid-cols-1 gap-6">
          {notice?.(trySave)}
          {start}
          {agent(isTried)}
          <NameAndInstruction values={values} words={isTried ? words : {}} onChange={onChange} />
          <WhenField
            tools={{ list: choices.tools, error: choices.toolsError, hasAgent: agentId !== null }}
            value={values.when}
            timeZone={localTimeZone}
            sentence={check.sentence}
            problem={words.when}
            onChange={(when) => {
              onChange({ when });
            }}
          />
          {audience}
          <MoreFields
            routine={routine}
            isInThread={isInThread}
            isShared={isShared}
            values={values}
            words={words}
            choices={choices}
            hearers={hearers}
            onChange={onChange}
          />
        </fieldset>
      </div>
      {check.failure ? (
        <div className="px-4 pb-3">
          <ErrorText>{check.failure}</ErrorText>
        </div>
      ) : null}
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t p-4">
        {chat ? (
          <Button
            type="button"
            variant="outline"
            className="mr-auto"
            disabled={isPending}
            onClick={() => {
              if (agentId === null) {
                check.mark();
                return;
              }
              // Its words go along, so nothing is lost.
              draft.set(false);
              chat.open(told ? `${chat.begin}\n${told}` : `${chat.begin} `);
            }}
          >
            <MessageSquare aria-hidden data-icon="inline-start" />
            {chat.label}
          </Button>
        ) : null}
        <CancelButton isSaving={isPending} />
        {notice ? null : (
          <PendingButton icon={save.action.icon} type="submit" pending={isPending}>
            {save.action.label}
          </PendingButton>
        )}
      </div>
    </form>
  );
}
