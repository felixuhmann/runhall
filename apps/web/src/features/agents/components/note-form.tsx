import { NOTE_LENGTH } from "@company/shared";
import type { Agent, PersonNote } from "@company/shared";
import { Check, Eraser, Save, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { Confirm } from "@/components/common/confirm";
import { ErrorText } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { LeaveGuard } from "@/components/common/leave-guard";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useNoteEdit } from "@/features/agents/hooks/use-note-edit";
import { Author } from "@/features/people/parts/author";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { formatInstant } from "@/lib/format/time";

export function NoteForm({
  agent,
  note,
  isGone,
}: {
  agent: Agent;
  note: PersonNote;
  /** The agent is out of reach, so what is written here can only be copied. */
  isGone: boolean;
}) {
  const { text, isUnsaved, isBehind, isOther, problem, change, clear, draft, ...form } =
    useNoteEdit(agent.id, note);
  return (
    <form
      noValidate
      className="grid grid-cols-1 gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        form.save();
      }}
    >
      <LeaveGuard draft={draft} />
      {isGone ? (
        <ErrorText>
          You can no longer use this agent, so your text cannot be saved. You can still copy it.
        </ErrorText>
      ) : null}
      {isBehind && !isGone ? (
        <NewerNote
          note={note}
          pending={change.isPending}
          onDiscard={form.discard}
          onOverwrite={form.save}
        />
      ) : null}
      {isOther && !isBehind && !isGone ? (
        <ErrorText>
          The note changed before you cleared it, so nothing was cleared. Look at it again.
        </ErrorText>
      ) : null}
      <fieldset disabled={change.isPending} className="contents">
        <FormField
          label="Note"
          hint={`${text.trim().length.toLocaleString("en")} of ${NOTE_LENGTH.toLocaleString("en")} characters`}
          error={problem}
        >
          {(control) => (
            <Textarea
              {...control}
              className="max-h-96 min-h-40"
              value={text}
              readOnly={isGone}
              placeholder="I like short answers, with the numbers in a table."
              onChange={({ target: { value } }) => {
                form.write(value);
              }}
            />
          )}
        </FormField>
      </fieldset>
      {change.error && !isGone && !(isBehind && codeOf(change.error) === "changed_elsewhere") ? (
        <ErrorText>{explain(change.error)}</ErrorText>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <p className="mr-auto text-sm wrap-anywhere text-muted-foreground">
          {isUnsaved ? "Unsaved changes" : <LastEdit edit={note.lastEdit} />}
        </p>
        {note.text && !isUnsaved ? (
          <Button type="button" variant="outline" onClick={form.askToClear}>
            <Eraser aria-hidden data-icon="inline-start" />
            Clear
          </Button>
        ) : null}
        {isBehind || isGone ? null : (
          <PendingButton icon={Check} type="submit" pending={change.isPending}>
            Save
          </PendingButton>
        )}
      </div>
      <Confirm
        isOpen={form.isClearing && !isGone}
        onOpenChange={form.keep}
        icon={Eraser}
        title="Clear this note?"
        body={`${agent.name} forgets what it knows about you. Your threads stay as they are. Nobody can undo this.`}
        action="Clear note"
        // The screen says that the note changed, not a question that is about to close.
        mutation={{ ...clear, error: isOther ? null : clear.error }}
        onDone={() => {
          form.discard();
          toast.success("Note cleared.");
        }}
      />
    </form>
  );
}

const LastEdit = ({ edit }: { edit: PersonNote["lastEdit"] }) =>
  edit ? (
    <>
      Last changed by <Author by={edit.by} />, {formatInstant(edit.at)}
    </>
  ) : (
    "It knows nothing about you yet."
  );

/** Shows the newer text, so that saving over it never loses something unseen. */
function NewerNote({
  note,
  pending,
  onDiscard,
  onOverwrite,
}: {
  note: PersonNote;
  pending: boolean;
  onDiscard: () => void;
  onOverwrite: () => void;
}) {
  return (
    <Alert variant="destructive">
      <AlertTitle>The note changed while you were writing</AlertTitle>
      <AlertDescription>
        <p>
          Your text is still below and is not saved.{" "}
          {note.text ? "The note now says:" : "The note is empty now."}
        </p>
        {note.text ? (
          <p className="max-h-60 w-full overflow-y-auto rounded-md border p-3 wrap-anywhere whitespace-pre-wrap text-foreground">
            {note.text}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={pending} onClick={onDiscard}>
            <Undo2 aria-hidden data-icon="inline-start" />
            Discard my changes
          </Button>
          <PendingButton
            icon={Save}
            type="button"
            variant="destructive"
            size="sm"
            pending={pending}
            onClick={onOverwrite}
          >
            Save over it
          </PendingButton>
        </div>
      </AlertDescription>
    </Alert>
  );
}
