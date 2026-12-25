import type { Member, Page, PageAccessInput } from "@company/shared";
import { useId } from "react";
import type { ReactNode } from "react";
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

export const inputOf = (access: Page["access"]): PageAccessInput =>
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
export const letsMoreIn = (from: Page["access"], to: PageAccessInput) =>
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
  const always = (member: Member) => {
    if (member.role === "owner") {
      return "Owner, can always read";
    }
    return member.userId === me.user.id ? "You" : null;
  };
  return (
    <fieldset>
      <legend className="font-semibold">Who can read this page?</legend>
      <p className="mt-1 text-sm text-muted wrap-anywhere">
        The workspace owner, {workspace.owner.name}, can always read it. Readers can also edit it.
      </p>
      <div className="mt-4 grid gap-3">
        <Choice
          type="radio"
          isChecked={draft.kind === "everyone"}
          onChange={() => {
            onChange({ ...draft, kind: "everyone" });
          }}
        >
          Everyone at {workspace.name}
        </Choice>
        <Choice
          type="radio"
          isChecked={draft.kind === "selected"}
          onChange={() => {
            onChange({ ...draft, kind: "selected" });
          }}
        >
          Selected people
        </Choice>
      </div>
      {draft.kind === "selected" ? (
        <fieldset className="mt-4 grid gap-3 border-l-2 border-border pl-4">
          <legend className="sr-only">Selected people</legend>
          {members.map((member) => {
            const { userId, name, email } = member;
            const reason = always(member);
            return (
              <Choice
                key={userId}
                type="checkbox"
                isChecked={reason !== null || draft.readerIds.includes(userId)}
                isFixed={reason !== null}
                onChange={(isChecked) => {
                  const others = draft.readerIds.filter((id) => id !== userId);
                  onChange({ ...draft, readerIds: isChecked ? [...others, userId] : others });
                }}
              >
                {name} <span className="text-sm text-muted">{reason ?? email}</span>
              </Choice>
            );
          })}
        </fieldset>
      ) : null}
    </fieldset>
  );
}

function Choice({
  type,
  isChecked,
  isFixed = false,
  onChange,
  children,
}: {
  type: "radio" | "checkbox";
  isChecked: boolean;
  isFixed?: boolean;
  onChange: (isChecked: boolean) => void;
  children: ReactNode;
}) {
  const id = useId();
  const group = useShell().workspace.id;
  return (
    <label
      htmlFor={id}
      className="flex cursor-pointer items-start gap-3 rounded-xl border border-border px-4 py-3 has-checked:border-accent has-checked:bg-accent-soft has-disabled:cursor-default has-disabled:border-border has-disabled:bg-panel"
    >
      <input
        id={id}
        type={type}
        name={type === "radio" ? `access-${group}` : undefined}
        checked={isChecked}
        disabled={isFixed}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
        className="mt-1 size-4 shrink-0 accent-accent"
      />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </label>
  );
}
