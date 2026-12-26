import { NOTE_LENGTH, endpoints, saveNoteInput } from "@company/shared";
import type { Agent, PersonNote, SaveNoteInput } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Eraser, Save, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { toast } from "sonner";
import { Author } from "@/components/author";
import { PendingButton } from "@/components/buttons";
import { Confirm } from "@/components/confirm";
import { ErrorText, Loaded } from "@/components/feedback";
import { FormField } from "@/components/form-field";
import { LeaveGuard } from "@/components/leave-guard";
import { Screen } from "@/components/screen";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { agentPath, agentsPath } from "@/lib/agents";
import { call, codeOf } from "@/lib/api";
import { formDraft } from "@/lib/leaving";
import { explain, formatInstant } from "@/lib/messages";
import { agentQuery, noteQuery, useChange } from "@/lib/queries";
import { LoadedScreen, useShell } from "@/routes/shell";

/** What an agent knows about whoever opens this. */
export function AgentNote() {
  const { workspace } = useShell();
  const { agentId = "" } = useParams();
  const note = useQuery(noteQuery(workspace.id, agentId));
  return (
    <LoadedScreen query={useQuery(agentQuery(workspace.id, agentId))} workspace={workspace}>
      {(agent) => (
        <Screen
          title={`What ${agent.name} knows about you`}
          workspace={workspace.name}
          trail={[
            { label: "Agents", to: agentsPath(workspace.id) },
            { label: agent.name, to: agentPath(workspace.id, agent.id) },
          ]}
        >
          <p className="text-sm text-muted-foreground wrap-anywhere">
            {agent.name} gets this note each time you begin something with it. Nobody else can see
            it, not even those who can change the agent.
          </p>
          <Loaded query={note} workspace={workspace}>
            {(saved) => <NoteForm key={agent.id} agent={agent} note={saved} />}
          </Loaded>
        </Screen>
      )}
    </LoadedScreen>
  );
}

/** Spaces around the text are not saved, so they are no change. */
const isSame = (one: string, other: string) => one.trim() === other.trim();

function NoteForm({ agent, note }: { agent: Agent; note: PersonNote }) {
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
    draft.set(isUnsaved);
  }, [draft, isUnsaved]);
  const [problem, setProblem] = useState<string>();
  const [isClearing, setIsClearing] = useState(false);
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
  const clear = useChange(workspace.id, () => send({ text: "", baseRevision: note.revision }));
  const save = () => {
    const issue = saveNoteInput.shape.text.safeParse(text).error?.issues[0];
    setProblem(issue?.message);
    if (issue) {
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
      {isBehind ? (
        <NewerNote note={note} pending={change.isPending} onDiscard={discard} onOverwrite={save} />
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
              placeholder="I like short answers, with the numbers in a table."
              onChange={({ target: { value } }) => {
                setProblem(undefined);
                setWritten({ on: edit?.on ?? note, text: value });
              }}
            />
          )}
        </FormField>
      </fieldset>
      {change.error && !(isBehind && codeOf(change.error) === "changed_elsewhere") ? (
        <ErrorText>{explain(change.error)}</ErrorText>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <p className="mr-auto text-sm text-muted-foreground wrap-anywhere">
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
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setIsClearing(true);
            }}
          >
            <Eraser aria-hidden data-icon="inline-start" />
            Clear
          </Button>
        ) : null}
        {isBehind ? null : (
          <PendingButton icon={Check} type="submit" pending={change.isPending}>
            Save
          </PendingButton>
        )}
      </div>
      <Confirm
        isOpen={isClearing}
        onOpenChange={setIsClearing}
        icon={Eraser}
        title="Clear this note?"
        body={`${agent.name} forgets what it knows about you. Your threads stay as they are. Nobody can undo this.`}
        action="Clear note"
        mutation={clear}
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
          <p className="max-h-60 w-full overflow-y-auto rounded-md border p-3 whitespace-pre-wrap text-foreground wrap-anywhere">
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
