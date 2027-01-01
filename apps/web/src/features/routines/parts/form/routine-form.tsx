import type { Routine } from "@company/shared";
import { MessageSquare } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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
import {
  inWords,
  refusedIn,
  thenOf,
  wordsAbout,
  wordsAboutStart,
} from "@/features/routines/model/form";
import type { RoutineValues } from "@/features/routines/model/form";
import { MoreFields } from "@/features/routines/parts/form/more-fields";
import { useChoices } from "@/features/routines/parts/form/use-choices";
import { WhenField } from "@/features/routines/parts/form/when-field";
import { useFormDraft } from "@/hooks/use-form-draft";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { formatNames } from "@/lib/format/names";

/** What the notice says already. */
const SAID_ABOVE: ReadonlySet<unknown> = new Set(["changed_elsewhere", "already_created"]);

/** All that someone can choose about a routine. New and Edit put around it what differs. */
export function RoutineForm({
  routine,
  agentId,
  isInThread,
  isShared,
  values,
  hearers,
  written,
  isUnsaved,
  start,
  notice,
  agent,
  audience,
  save,
  chat,
  onChange,
  onSave,
}: {
  /** Null for a new one. */
  routine: Routine | null;
  /** Null until someone chose one. */
  agentId: string | null;
  /** Whether its runs answer in one thread, and not each in a new one. */
  isInThread: boolean;
  isShared: boolean;
  values: RoutineValues;
  /** Who is in `alsoHear` of the routine or the suggestion. Their names are here before the others load. */
  hearers: Routine["alsoHear"];
  /** What of the values someone wrote here, or an agent or an example for them. The chat gets it. */
  written: Partial<RoutineValues>;
  /** Whether closing the form loses something that a person wrote. */
  isUnsaved: boolean;
  /** Stands above the agent. */
  start?: ReactNode;
  /** Stands above everything and takes the place of Save. It can save too. */
  notice?: ((save: () => void) => ReactNode) | null;
  /** The field of the agent. It says that one is missing once someone tried to go on without. */
  agent: (isTried: boolean) => ReactNode;
  /** The field that says who can use it. */
  audience: ReactNode;
  save: {
    /** What the button does. */
    action: { icon: LucideIcon; label: string };
    isPending: boolean;
    error: Error | null;
    /** What else came of the last try. */
    problem?: string | undefined;
  };
  /** Null where the chat could not do the same. */
  chat: { label: string; begin: string; open: (text: string) => void } | null;
  onChange: (change: Partial<RoutineValues>) => void;
  onSave: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [tries, setTries] = useState(0);
  const choices = useChoices(agentId);
  const { isPending, error } = save;
  const refused = refusedIn(error);
  const isKnown = refused ?? (notice && SAID_ABOVE.has(codeOf(error)));
  const failure = save.problem ?? (error && !isKnown ? explain(error) : undefined);
  const own = wordsAbout(routine ? written : values);
  const then = thenOf(routine, values, localTimeZone);
  const problem = then && "problem" in then ? then.problem : null;
  const words = { ...(problem && { [problem.field]: problem.text }), ...own, ...refused };
  const isWrong =
    Object.keys({ ...own, ...(problem && { problem }) }).length > 0 ||
    values.when.some((start) => wordsAboutStart(start, choices.tools) !== undefined);
  const isTried = tries > 0;
  const names = new Map([...hearers.map(({ id, name }) => [id, name] as const), ...choices.names]);
  const told = inWords(written, {
    namesOf: (ids) => formatNames(ids.flatMap((id) => names.get(id) ?? [])),
    computers: choices.computers,
  });
  const trySave = () => {
    setTries(tries + 1);
    if (agentId !== null && !isWrong) {
      onSave();
    }
  };
  const draft = useFormDraft(isUnsaved, told, isPending);
  useEffect(() => {
    if (tries > 0) {
      form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [tries, error]);
  return (
    <form
      ref={form}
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
          <TextField
            label="Name"
            error={isTried ? words.name : undefined}
            value={values.name}
            onText={(name) => {
              onChange({ name });
            }}
          />
          <FormField
            label="Instruction"
            hint="What its agent does each time, and what it should tell you."
            error={isTried ? words.instruction : undefined}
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
          <WhenField
            tools={{ list: choices.tools, error: choices.toolsError, hasAgent: agentId !== null }}
            value={values.when}
            timeZone={localTimeZone}
            sentence={then && "sentence" in then ? then.sentence : undefined}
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
      {failure ? (
        <div className="px-4 pb-3">
          <ErrorText>{failure}</ErrorText>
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
                setTries(tries + 1);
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
