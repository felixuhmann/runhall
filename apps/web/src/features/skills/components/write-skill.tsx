import { Plus } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { LeaveGuard } from "@/components/common/leave-guard";
import { useCreateSkill } from "@/features/skills/api/mutations";
import { AudienceField } from "@/features/skills/components/audience-field";
import { SkillForm } from "@/features/skills/components/skill-form";
import { useGivenAudience } from "@/features/skills/hooks/use-given-audience";
import { skillPath } from "@/features/skills/model/address";
import { encodeText } from "@/features/skills/model/files";
import { NO_SKILL, isChosen, isSameSkill } from "@/features/skills/model/skill";
import type { AudienceChoice } from "@/features/skills/model/skill";
import { explainAdded } from "@/features/skills/model/wording";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useRetryId } from "@/hooks/use-retry-id";
import { useShell } from "@/hooks/use-shell";

export function WriteSkill() {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const { id: skillId, renewIfTaken } = useRetryId();
  const [values, setValues] = useState(NO_SKILL);
  const given = useGivenAudience();
  const [audience, setAudience] = useState<AudienceChoice>(given ?? { kind: "team" });
  const create = useCreateSkill(workspace.id, skillId);
  const draft = useFormDraft(!isSameSkill(values, NO_SKILL), "");
  return (
    <SkillForm
      values={values}
      isLocked={create.isPending}
      onChange={(change) => {
        setValues((now) => ({ ...now, ...change }));
      }}
      onSubmit={() => {
        if (!isChosen(audience)) {
          return;
        }
        const files = values.files.map((file) => ({
          ...file,
          content: file.content ?? encodeText(""),
        }));
        create.mutate(
          { ...values, audience, files },
          {
            onSuccess: ({ id, name }) => {
              draft.set(false);
              toast.success(`${name} is ready.`);
              void navigate(skillPath(workspace.id, id));
            },
            onError: renewIfTaken,
          },
        );
      }}
      after={<AudienceField value={audience} onChange={setAudience} />}
    >
      <LeaveGuard draft={draft} />
      {create.error ? <ErrorText>{explainAdded(create.error)}</ErrorText> : null}
      <div className="flex items-center justify-end gap-3">
        <PendingButton
          icon={Plus}
          type="submit"
          pending={create.isPending}
          disabled={!isChosen(audience)}
        >
          Add skill
        </PendingButton>
      </div>
    </SkillForm>
  );
}
