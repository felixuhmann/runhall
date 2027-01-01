import type { Skill } from "@company/shared";
import { useState } from "react";
import { toast } from "sonner";
import { Conflict } from "@/components/common/conflict";
import { ErrorText } from "@/components/common/feedback";
import { LeaveGuard } from "@/components/common/leave-guard";
import { SaveBar } from "@/components/common/save-bar";
import { TextField } from "@/components/common/text-field";
import { useSaveSkill } from "@/features/skills/api/mutations";
import { ReadVersion } from "@/features/skills/components/read-version";
import { Details } from "@/features/skills/components/skill-details";
import { SkillForm } from "@/features/skills/components/skill-form";
import { skillPath } from "@/features/skills/model/address";
import { writtenIn } from "@/features/skills/model/skill";
import type { SkillValues } from "@/features/skills/model/skill";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useShell } from "@/hooks/use-shell";
import type { useVersionedDraft } from "@/hooks/use-versioned-draft";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

/** An archived one is only to read, unless someone was writing when a teammate archived it. */
export function EditSkill({
  skill,
  draft,
}: {
  skill: Skill;
  draft: ReturnType<typeof useVersionedDraft<Skill, SkillValues>>;
}) {
  const { workspace } = useShell();
  const { from, values, isUnsaved, write, forget, send, settle } = draft;
  const [reason, setReason] = useState("");
  const change = useSaveSkill(workspace.id, skill.id, (saved, input) => {
    // A file can still be read while the rest is saved.
    settle(saved, input);
    setReason("");
  });
  // While it saves, a newer version is most likely this one.
  const isBehind = draft.isBehind && !change.isPending;
  const guard = useFormDraft(isUnsaved, () => writtenIn(values, reason));
  const save = () => {
    send();
    change.mutate(
      { ...values, reason, base: skill.newest.number },
      {
        onSuccess: (saved) => {
          toast.success(
            saved.newest.number === skill.newest.number
              ? "Nothing had changed."
              : `Saved as version ${saved.newest.number}. Agents use it from the next message on.`,
          );
        },
      },
    );
  };
  if (skill.isArchived && !isUnsaved) {
    return <ReadVersion skillId={skill.id} version={skill.newest} />;
  }
  return (
    <>
      <LeaveGuard draft={guard} />
      {isBehind ? (
        <Conflict
          what="skill"
          path={skillPath(workspace.id, skill.id)}
          onDiscard={() => {
            change.reset();
            forget();
          }}
          onOverwrite={save}
        />
      ) : null}
      <SkillForm
        values={values}
        from={{ ...from.newest, skillId: skill.id }}
        isLocked={change.isPending}
        onChange={write}
        onSubmit={() => {
          // Enter must not save over what someone else wrote.
          if (!isBehind) {
            save();
          }
        }}
        after={
          <>
            <Details details={skill.newest.details} />
            {isUnsaved ? (
              <TextField
                label="What changed"
                hint="Optional. It stands in the list of versions."
                value={reason}
                maxLength={200}
                onText={setReason}
              />
            ) : null}
          </>
        }
      >
        {change.error && !(isBehind && codeOf(change.error) === "changed_elsewhere") ? (
          <ErrorText>{explain(change.error)}</ErrorText>
        ) : null}
        {isBehind ? null : (
          <SaveBar action="Save changes" isUnsaved={isUnsaved} isPending={change.isPending} />
        )}
      </SkillForm>
    </>
  );
}
