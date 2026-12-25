import { endpoints } from "@company/shared";
import type { Member, Page, PageAccessInput } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { toast } from "sonner";
import { PendingButton } from "@/components/buttons";
import { ErrorText, Loaded } from "@/components/feedback";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { call, codeOf } from "@/lib/api";
import { describeReaders, explainPage } from "@/lib/messages";
import { pageQuery, peopleQuery, useChange } from "@/lib/queries";
import { useShell } from "@/routes/shell";

/** A choice still being made. It keeps the chosen people while "Everyone" is selected. */
export interface AccessDraft {
  kind: PageAccessInput["kind"];
  readerIds: Array<string>;
}

export const draftOf = (access: Page["access"]): AccessDraft => ({
  kind: access.kind,
  readerIds: access.kind === "selected" ? access.readers.map(({ userId }) => userId) : [],
});

const inputOf = (access: Page["access"]): PageAccessInput =>
  access.kind === "selected"
    ? { kind: "selected", readerIds: access.readers.map(({ userId }) => userId) }
    : { kind: "everyone" };

/** Leaves out people who left the workspace since they were chosen. They are not on screen. */
export function accessInput(draft: AccessDraft, members: Array<Member>): PageAccessInput {
  return draft.kind === "everyone"
    ? { kind: "everyone" }
    : {
        kind: "selected",
        readerIds: draft.readerIds.filter((id) => members.some(({ userId }) => userId === id)),
      };
}

/** Whether this choice lets in someone who could not read the page before. */
const letsMoreIn = (from: Page["access"], to: PageAccessInput) =>
  from.kind === "selected" &&
  (to.kind === "everyone" ||
    to.readerIds.some((id) => !from.readers.some(({ userId }) => userId === id)));

export function AccessFields({
  draft,
  onChange,
  members,
}: {
  draft: AccessDraft;
  onChange: (draft: AccessDraft) => void;
  members: Array<Member>;
}) {
  const { me, workspace } = useShell();
  const id = useId();
  const always = (member: Member) => {
    if (member.role === "owner") {
      return "Owner, can always read";
    }
    return member.userId === me.user.id ? "You" : null;
  };
  return (
    <FieldGroup>
      <FieldSet>
        <FieldLegend variant="label">Who can read this page?</FieldLegend>
        <FieldDescription className="wrap-anywhere">
          The workspace owner, {workspace.owner.name}, can always read it. Readers can also edit it.
        </FieldDescription>
        <RadioGroup
          value={draft.kind}
          onValueChange={(kind: AccessDraft["kind"]) => {
            onChange({ ...draft, kind });
          }}
        >
          <Field orientation="horizontal">
            <RadioGroupItem value="everyone" id={`${id}-everyone`} />
            <FieldLabel htmlFor={`${id}-everyone`} className="min-w-0 wrap-anywhere">
              Everyone at {workspace.name}
            </FieldLabel>
          </Field>
          <Field orientation="horizontal">
            <RadioGroupItem value="selected" id={`${id}-selected`} />
            <FieldLabel htmlFor={`${id}-selected`}>Selected people</FieldLabel>
          </Field>
        </RadioGroup>
      </FieldSet>
      {draft.kind === "selected" ? (
        <FieldSet>
          <FieldLegend variant="label">Selected people</FieldLegend>
          <FieldGroup data-slot="checkbox-group">
            {members.map((member) => {
              const { userId, name, email } = member;
              const reason = always(member);
              return (
                <Field
                  key={userId}
                  orientation="horizontal"
                  data-disabled={reason === null ? undefined : true}
                >
                  <Checkbox
                    id={`${id}-${userId}`}
                    checked={reason !== null || draft.readerIds.includes(userId)}
                    disabled={reason !== null}
                    onCheckedChange={(isChecked) => {
                      const others = draft.readerIds.filter((reader) => reader !== userId);
                      onChange({ ...draft, readerIds: isChecked ? [...others, userId] : others });
                    }}
                  />
                  <FieldContent className="min-w-0">
                    <FieldLabel htmlFor={`${id}-${userId}`} className="wrap-anywhere">
                      {name}
                    </FieldLabel>
                    <FieldDescription className="wrap-anywhere">{reason ?? email}</FieldDescription>
                  </FieldContent>
                </Field>
              );
            })}
          </FieldGroup>
        </FieldSet>
      ) : null}
    </FieldGroup>
  );
}

export function ShareDialog({ page, onClose }: { page: Page; onClose: () => void }) {
  const { workspace } = useShell();
  const people = useQuery(peopleQuery(workspace.id));
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-h-svh overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="min-w-0 wrap-anywhere">Share {page.title}</DialogTitle>
          <DialogDescription>Choose who can read and edit this page.</DialogDescription>
        </DialogHeader>
        <Loaded query={people}>
          {({ members }) => <ShareForm page={page} members={members} onClose={onClose} />}
        </Loaded>
      </DialogContent>
    </Dialog>
  );
}

function ShareForm({
  page,
  members,
  onClose,
}: {
  page: Page;
  members: Array<Member>;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const client = useQueryClient();
  /** What the choice below started from. The page itself may load again underneath it. */
  const [base, setBase] = useState(page.access);
  const [draft, setDraft] = useState(() => draftOf(base));
  const access = accessInput(draft, members);
  const change = useChange(workspace.id, async () => {
    const saved = await call(
      endpoints.setPageAccess,
      { workspaceId: workspace.id, pageId: page.id },
      { access, base: inputOf(base) },
    );
    client.setQueryData(pageQuery(workspace.id, page.id).queryKey, saved);
  });
  const isConflict = codeOf(change.error) === "changed_elsewhere";
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        change.mutate(undefined, {
          onSuccess: () => {
            toast.success("Access saved.");
            onClose();
          },
        });
      }}
    >
      <AccessFields draft={draft} onChange={setDraft} members={members} />
      {letsMoreIn(base, access) ? (
        <Alert role="status">
          <AlertDescription>
            New readers can also open every earlier version of this page. Check its history for
            anything they should not see.
          </AlertDescription>
        </Alert>
      ) : null}
      {isConflict ? (
        <Alert variant="destructive">
          <AlertTitle>Someone else changed who can read this page</AlertTitle>
          <AlertDescription>
            <p className="wrap-anywhere">
              Your choice was not saved.
              {/* The same object until the page has loaded again with another access. */}
              {page.access === base
                ? null
                : ` Who can read it now: ${describeReaders(page.access, workspace)}.`}
            </p>
            {page.access === base ? null : (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setBase(page.access);
                  setDraft(draftOf(page.access));
                  change.reset();
                }}
              >
                Start again from the current access
              </Button>
            )}
          </AlertDescription>
        </Alert>
      ) : null}
      {change.error && !isConflict ? <ErrorText>{explainPage(change.error)}</ErrorText> : null}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
        <PendingButton type="submit" pending={change.isPending}>
          Save
        </PendingButton>
      </DialogFooter>
    </form>
  );
}
