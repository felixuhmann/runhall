import type { Recording } from "@company/shared";
import { Save } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { LeaveGuard } from "@/components/common/leave-guard";
import { useSaveDraft } from "@/features/skills/api/drafts";
import { AudienceField } from "@/features/skills/components/audience-field";
import { DraftButtons, DiscardDraft } from "@/features/skills/components/draft-buttons";
import { SkillForm } from "@/features/skills/components/skill-form";
import { skillPath } from "@/features/skills/model/address";
import { encodeText } from "@/features/skills/model/files";
import { isChosen, isSameSkill } from "@/features/skills/model/skill";
import type { AudienceChoice, SkillValues } from "@/features/skills/model/skill";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { formDraft } from "@/lib/leaving";

export function DraftForm({
  recording,
  draft: { name, description, body },
  thread,
  isPrivate,
}: {
  recording: Recording;
  draft: Extract<Recording["draft"], { state: "ready" }>;
  thread: string;
  /** Whether the agent it was shown to can use a skill that only this person sees. */
  isPrivate: boolean;
}) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [written] = useState<SkillValues>({ name, description, body, files: [] });
  const [values, setValues] = useState(written);
  const [audience, setAudience] = useState<AudienceChoice>({ kind: isPrivate ? "mine" : "team" });
  // The same for every try, so that sending again after a lost answer adds one.
  const [skillId] = useState(() => crypto.randomUUID());
  const isChanged = !isSameSkill(values, written);
  const [guard] = useState(formDraft);
  useEffect(() => {
    guard.set(isChanged, [values.name, values.description, values.body].join("\n\n"));
  }, [guard, isChanged, values]);
  const save = useSaveDraft(workspace.id, recording.id, async (skill) => {
    guard.set(false);
    // Leaves before everything loads again, because the draft is gone.
    await navigate(skillPath(workspace.id, skill.id));
    toast.success(`${skill.name} is ready.`);
  });
  return (
    <>
      <p className="text-sm">Check the steps against what you did before you save.</p>
      <SkillForm
        values={values}
        isLocked={save.isPending}
        onChange={(change) => {
          setValues((now) => ({ ...now, ...change }));
        }}
        onSubmit={() => {
          if (isChosen(audience)) {
            const files = values.files.map((file) => ({
              ...file,
              content: file.content ?? encodeText(""),
            }));
            save.mutate({ ...values, skillId, audience, files });
          }
        }}
        after={<AudienceField value={audience} onChange={setAudience} />}
      >
        <LeaveGuard draft={guard} />
        {save.error ? (
          <ErrorText>
            {codeOf(save.error) === "already_created"
              ? "An earlier try already saved this draft, before you changed it. You find it under Skills."
              : explain(save.error)}
          </ErrorText>
        ) : null}
        <DraftButtons>
          <PendingButton icon={Save} type="submit" pending={save.isPending}>
            Save
          </PendingButton>
          <DiscardDraft
            recording={recording}
            thread={thread}
            onDone={() => {
              guard.set(false);
            }}
          />
        </DraftButtons>
      </SkillForm>
    </>
  );
}
