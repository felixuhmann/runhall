import { endpoints, skillName } from "@company/shared";
import type { Audience, Skill } from "@company/shared";
import { Copy } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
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
import { AudienceField } from "@/features/skills/components/audience-field";
import { isChosen, skillPath } from "@/features/skills/model/skills";
import type { AudienceChoice } from "@/features/skills/model/skills";
import { explainAdded } from "@/features/skills/model/wording";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { codeOf } from "@/lib/api/refusal";
import { useChange } from "@/lib/api/use-change";

/**
 * The copy is a skill of its own that people can change. It gets no updates from the first one.
 * `skill` is as it was when someone opened this.
 */
export function CopySkillDialog({ skill, onClose }: { skill: Skill; onClose: () => void }) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  // The same for every try, so that sending again after a lost answer makes one.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(`${skill.name}-copy`);
  const [audience, setAudience] = useState<AudienceChoice>({
    kind: skill.isMine || skill.owner ? "mine" : "team",
  });
  const [problem, setProblem] = useState<string>();
  const copy = useChange(workspace.id, (audience: Audience) =>
    call(
      endpoints.copySkill,
      { workspaceId: workspace.id, skillId: skill.id },
      { id, version: skill.newest.number, name, audience },
    ),
  );
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-h-svh overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="mr-6 wrap-anywhere">Copy {skill.name}</DialogTitle>
          <DialogDescription>
            You can change the copy. This skill stays as it is, and later changes to it do not reach
            the copy.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid grid-cols-1 gap-6"
          onSubmit={(event) => {
            event.preventDefault();
            const refused = skillName.safeParse(name).error?.issues[0]?.message;
            setProblem(refused);
            if (!refused && isChosen(audience)) {
              copy.mutate(audience, {
                onSuccess: (made) => {
                  toast.success(`${made.name} is ready to change.`);
                  void navigate(skillPath(workspace.id, made.id));
                  onClose();
                },
                onError: (error) => {
                  if (codeOf(error) === "already_created") {
                    setId(crypto.randomUUID());
                  }
                },
              });
            }
          }}
        >
          <fieldset disabled={copy.isPending} className="contents">
            <FormField label="Name" error={problem}>
              {(control) => (
                <Input
                  {...control}
                  value={name}
                  autoComplete="off"
                  autoCapitalize="none"
                  onChange={({ target }) => {
                    setName(target.value);
                  }}
                />
              )}
            </FormField>
            <AudienceField value={audience} onChange={setAudience} />
          </fieldset>
          {copy.error ? <ErrorText>{explainAdded(copy.error)}</ErrorText> : null}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <PendingButton
              icon={Copy}
              type="submit"
              pending={copy.isPending}
              disabled={!isChosen(audience)}
            >
              Make a copy
            </PendingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
