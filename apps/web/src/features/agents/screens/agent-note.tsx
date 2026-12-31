import { NOTE_LENGTH, endpoints, saveNoteInput } from "@company/shared";
import type { Agent, PersonNote, SaveNoteInput } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Eraser, Save, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { toast } from "sonner";
import { LoadedScreen } from "@/app/shell/shell";
import { PendingButton } from "@/components/common/buttons";
import { Confirm } from "@/components/common/confirm";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { LeaveGuard } from "@/components/common/leave-guard";
import { Screen } from "@/components/common/screen";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { agentPath, agentsPath } from "@/features/agents/model/agents";
import { Author } from "@/features/people/parts/author";
import { useShell } from "@/hooks/use-shell";
import { call, codeOf } from "@/lib/api/call";
import { formDraft } from "@/lib/leaving";
import { explain, formatInstant } from "@/lib/messages";
import { agentQuery, noteQuery, useChange } from "@/lib/queries";

/** What an agent knows about whoever opens this. */
export function AgentNote() {
  const { workspace } = useShell();
  const { agentId = "" } = useParams();
  const agentLoaded = useQuery(agentQuery(workspace.id, agentId));
  const noteLoaded = useQuery(noteQuery(workspace.id, agentId));
  const [hasDraft, setHasDraft] = useState(false);
  // Losing the agent must not take away text that is saved nowhere. Its writer can still copy it.
  const isKept = hasDraft && agentLoaded.data !== undefined && noteLoaded.data !== undefined;
  const isGone = [agentLoaded, noteLoaded].some(({ error }) => codeOf(error) === "not_found");
  return (
    <LoadedScreen
      query={isKept ? { ...agentLoaded, error: null } : agentLoaded}
      workspace={workspace}
    >
      {(agent) => (
        <Screen
          title={`What ${agent.name} knows about you`}
          workspace={workspace.name}
          trail={[
            { label: "Agents", to: agentsPath(workspace.id) },
            { label: agent.name, to: agentPath(workspace.id, agent.id) },
          ]}
        >
          <p className="text-sm wrap-anywhere text-muted-foreground">
            {agent.name} gets this note each time you begin something with it. Only you can open it,
            not even those who can change the agent.
            {agent.access.kind === "public"
              ? " It counts in shared threads too, where others read the answers, so leave out anything sensitive."
              : null}
          </p>
          <Loaded
            query={isKept ? { ...noteLoaded, error: null } : noteLoaded}
            workspace={workspace}
          >
            {(note) => (
              <NoteForm
                key={agent.id}
                agent={agent}
                note={note}
                isGone={isGone}
                onDraft={setHasDraft}
              />
            )}
          </Loaded>
        </Screen>
      )}
    </LoadedScreen>
  );
}

/** Spaces around the text are not saved, so they are no change. */
const isSame = (one: string, other: string) => one.trim() === other.trim();

function NoteForm({
  agent,
  note,
  isGone,
  onDraft,
}: {
  agent: Agent;
  note: PersonNote;
  /** The agent is out of reach, so what is written here can only be copied. */
  isGone: boolean;
  /** Tells whether something here is not saved. */
  onDraft: (isUnsaved: boolean) => void;
}) {
  const { workspace } = useShell();
  const client = useQueryClient();
  /** What someone writes, and the note as it was when they began. */
  const [written, setWritten] = useState<{ on: PersonNote; text: string } | null>(null);
  const edit = written && !isSame(written.text, note.text) ? written : null;
  const text = written?.text ?? note.text;
  const isUnsaved = edit !== null;
  /** It changed meanwhile, in another window or in a thread. */
  const isBehind = edit !== null && !isSame(edit.on.text, note.text);
  const [draft] = useState(formDraft);
  useEffect(() => {
    draft.set(isUnsaved, text);
    onDraft(isUnsaved);
  }, [draft, isUnsaved, text, onDraft]);
  const [problem, setProblem] = useState<string>();
  /** The note as it was when someone chose to clear it. */
  const [toClear, setToClear] = useState<PersonNote | null>(null);
  const target = { workspaceId: workspace.id, agentId: agent.id };
  const { queryKey } = noteQuery(workspace.id, agent.id);
  const send = async (input: SaveNoteInput) => {
    try {
      const saved = await call(endpoints.saveNote, target, input);
      client.setQueryData(queryKey, saved);
      return saved;
    } catch (error) {
      if (codeOf(error) === "changed_elsewhere") {
        // The next Save goes on top of the newer one, so it waits until that is here.
        await client.refetchQueries({ queryKey });
      }
      throw error;
    }
  };
  const change = useChange(workspace.id, send);
  const clear = useChange(workspace.id, () =>
    send({ text: "", baseRevision: (toClear ?? note).revision }),
  );
  /** The question is about the note that was on screen. Another one has to be looked at first. */
  const isOther = toClear !== null && !clear.isPending && toClear.revision !== note.revision;
  const askToClear = () => {
    clear.reset();
    setToClear(note);
  };
  const save = () => {
    const checked = saveNoteInput.shape.text.safeParse(text);
    setProblem(checked.error?.issues[0]?.message);
    if (!checked.success) {
      return;
    }
    if (checked.data === "" && note.text) {
      askToClear();
      return;
    }
    change.mutate(
      { text, baseRevision: note.revision },
      {
        onSuccess: () => {
          setWritten(null);
          toast.success("Note saved.");
        },
      },
    );
  };
  const discard = () => {
    change.reset();
    setProblem(undefined);
    setWritten(null);
    setToClear(null);
  };
  return (
    <form
      noValidate
      className="grid grid-cols-1 gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <LeaveGuard draft={draft} />
      {isGone ? (
        <ErrorText>
          You can no longer use this agent, so your text cannot be saved. You can still copy it.
        </ErrorText>
      ) : isBehind ? (
        <NewerNote note={note} pending={change.isPending} onDiscard={discard} onOverwrite={save} />
      ) : isOther ? (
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
                setProblem(undefined);
                setToClear(null);
                setWritten({ on: edit?.on ?? note, text: value });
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
          {isUnsaved ? (
            "Unsaved changes"
          ) : note.lastEdit ? (
            <>
              Last changed by <Author by={note.lastEdit.by} />, {formatInstant(note.lastEdit.at)}
            </>
          ) : (
            "It knows nothing about you yet."
          )}
        </p>
        {note.text && !isUnsaved ? (
          <Button type="button" variant="outline" onClick={askToClear}>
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
        isOpen={toClear !== null && !isOther && !isGone}
        onOpenChange={() => {
          setToClear(null);
        }}
        icon={Eraser}
        title="Clear this note?"
        body={`${agent.name} forgets what it knows about you. Your threads stay as they are. Nobody can undo this.`}
        action="Clear note"
        // The screen says that the note changed, not a question that is about to close.
        mutation={{ ...clear, error: isOther ? null : clear.error }}
        onDone={() => {
          discard();
          toast.success("Note cleared.");
        }}
      />
    </form>
  );
}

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
