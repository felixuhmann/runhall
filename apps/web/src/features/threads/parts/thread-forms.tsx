import { threadTitle } from "@company/shared";
import type { OrganizeInput, Thread } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { AlarmClock, Check, UserCheck } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import { PendingButton } from "@/components/common/buttons";
import { Checklist, ChecklistItem } from "@/components/common/checklist";
import { ErrorText } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { CommandGroup } from "@/components/ui/command";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PersonAvatar } from "@/features/people/parts/names";
import { threadPeopleQuery, threadQuery } from "@/features/threads/api/queries";
import { toLocalInput, tomorrowMorning } from "@/features/threads/model/snooze";
import { nameOfThread } from "@/features/threads/model/threads";
import { explainOrganize } from "@/features/threads/model/wording";
import { ShareThreadDialog } from "@/features/threads/parts/share-dialog";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { useOrganize } from "./use-organize.ts";

/** What about a thread takes more than one click. */
export type ThreadForm = keyof typeof forms | "share";

interface FormProps {
  workspaceId: string;
  userId: string;
  /** How it stood when the form opened, or after a refusal that showed how it stands now. */
  thread: Thread;
  isPending: boolean;
  error: Error | null;
  save: (change: OrganizeInput) => void;
}

const forms = {
  rename: { title: "Rename thread", Form: RenameForm },
  snooze: { title: "Snooze until", Form: SnoozeForm },
  assign: { title: "Assign thread", Form: AssignForm },
};

interface DialogProps {
  workspaceId: string;
  /** The person who changes it. */
  userId: string;
  form: ThreadForm;
  thread: Thread;
  onClose: () => void;
  /** After it closed, once everything on the screen shows the change. */
  onSaved?: () => void;
  /** Where the focus goes afterwards, or false if whoever opens it sees to that. */
  finalFocus: false | (() => HTMLElement | null);
}

export const ThreadDialog = ({ form, ...props }: DialogProps) =>
  form === "share" ? <ShareThreadDialog {...props} /> : <ChangeDialog form={form} {...props} />;

/** Stays open until the change is saved, and says why it was not. */
function ChangeDialog({
  workspaceId,
  userId,
  form,
  thread: opened,
  onClose,
  onSaved,
  finalFocus,
}: DialogProps & { form: keyof typeof forms }) {
  const organize = useOrganize(workspaceId, { isForm: true });
  const latest = useQuery(threadQuery(workspaceId, opened.id));
  const [seen, setSeen] = useState(opened);
  const { title, Form } = forms[form];
  return (
    <Dialog
      open
      onOpenChange={() => {
        if (!organize.isPending) {
          onClose();
        }
      }}
    >
      <DialogContent finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            <span className="line-clamp-2 wrap-anywhere">{nameOfThread(opened)}</span>
          </DialogDescription>
        </DialogHeader>
        <Form
          workspaceId={workspaceId}
          userId={userId}
          thread={seen}
          isPending={organize.isPending}
          error={organize.error}
          save={(change) => {
            organize.mutate(
              { thread: seen, change },
              {
                onSuccess: () => {
                  onClose();
                  onSaved?.();
                },
                // It says how the thread stands now, and saving again goes on from there.
                onError: () => {
                  void latest.refetch().then(({ data }) => {
                    setSeen(data ?? seen);
                  });
                },
              },
            );
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function RenameForm({ thread: { title: current, question }, isPending, error, save }: FormProps) {
  const [text, setText] = useState(current ?? "");
  const checked = threadTitle.safeParse(text);
  return (
    <form
      noValidate
      className="grid min-w-0 gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (checked.success) {
          save({ action: "rename", title: checked.data, base: current });
        }
      }}
    >
      <FormField
        label="Name"
        hint="Everyone in the thread sees it. Empty shows the first message again."
        error={checked.error?.issues[0]?.message}
      >
        {(control) => (
          <Input
            {...control}
            value={text}
            placeholder={question}
            autoComplete="off"
            readOnly={isPending}
            onChange={({ target }) => {
              setText(target.value);
            }}
          />
        )}
      </FormField>
      {error ? (
        <ErrorText>
          {codeOf(error) !== "changed_elsewhere"
            ? explainOrganize(error)
            : current === null
              ? "Someone took its name away since. Save again to use yours."
              : `Someone called it “${current}” since. Save again to use your name instead.`}
        </ErrorText>
      ) : null}
      <Buttons icon={Check} label="Save" isPending={isPending} isReady={checked.success} />
    </form>
  );
}

function SnoozeForm({ thread: { revision }, isPending, error, save }: FormProps) {
  const [value, setValue] = useState(() => toLocalInput(tomorrowMorning(new Date())));
  const [problem, setProblem] = useState<string>();
  return (
    <form
      noValidate
      className="grid min-w-0 gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        // Without a zone, this is a time in the zone of the browser.
        const until = new Date(value);
        const refused = Number.isNaN(until.getTime())
          ? "Choose a day and a time."
          : until <= new Date()
            ? "This time has passed. Choose a later one."
            : undefined;
        setProblem(refused);
        if (!refused) {
          save({ action: "snooze", until: until.toISOString(), base: revision });
        }
      }}
    >
      <FormField
        label="Day and time"
        hint="It comes back then for everyone in the thread, or as soon as someone writes."
        error={problem}
      >
        {(control) => (
          <Input
            {...control}
            type="datetime-local"
            value={value}
            readOnly={isPending}
            onChange={({ target }) => {
              setValue(target.value);
              setProblem(undefined);
            }}
          />
        )}
      </FormField>
      {error ? (
        <ErrorText>
          {codeOf(error) === "changed_elsewhere"
            ? "Something happened in this thread since. Snooze it again to do so anyway."
            : explainOrganize(error)}
        </ErrorText>
      ) : null}
      <Buttons icon={AlarmClock} label="Snooze" isPending={isPending} isReady />
    </form>
  );
}

function AssignForm({
  workspaceId,
  userId: me,
  thread: { id, owners },
  isPending,
  error,
  save,
}: FormProps) {
  const people = useQuery(threadPeopleQuery(workspaceId, id));
  const isOwned = (userId: string) => owners.some((owner) => owner.userId === userId);
  const isOwner = isOwned(me);
  const [chosen, setChosen] = useState<string>();
  return (
    <form
      className="grid min-w-0 gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (chosen !== undefined) {
          save({ action: "assign", userId: chosen });
        }
      }}
    >
      <p className="text-muted-foreground">
        {isOwner
          ? "Whoever you choose takes your place as an owner. You can still write in the thread."
          : "Whoever you choose becomes an owner too."}
      </p>
      {people.data ? (
        <Checklist label="People" placeholder="Find people…">
          <CommandGroup>
            {people.data
              .filter(({ userId }) => userId !== me || !isOwner)
              .map(({ userId, name }) => (
                <ChecklistItem
                  key={userId}
                  value={userId}
                  keywords={[name]}
                  isChecked={chosen === userId}
                  disabled={isPending}
                  onSelect={setChosen}
                >
                  <PersonAvatar name={name} />
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  {isOwned(userId) ? (
                    <span className="text-xs text-muted-foreground">Owner</span>
                  ) : null}
                </ChecklistItem>
              ))}
          </CommandGroup>
        </Checklist>
      ) : people.error ? (
        <ErrorText>{explain(people.error)}</ErrorText>
      ) : (
        <Skeleton className="h-24" />
      )}
      {error ? <ErrorText>{explainOrganize(error)}</ErrorText> : null}
      <Buttons
        icon={UserCheck}
        label="Assign"
        isPending={isPending}
        isReady={chosen !== undefined}
      />
    </form>
  );
}

function Buttons({
  icon,
  label,
  isPending,
  isReady,
}: {
  icon: LucideIcon;
  label: string;
  isPending: boolean;
  isReady: boolean;
}) {
  return (
    <DialogFooter>
      <DialogClose render={<Button variant="outline" />} disabled={isPending}>
        Cancel
      </DialogClose>
      <PendingButton icon={icon} type="submit" pending={isPending} disabled={!isReady}>
        {label}
      </PendingButton>
    </DialogFooter>
  );
}
