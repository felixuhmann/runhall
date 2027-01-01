import { healthName, postUpdateInput, workHealth } from "@company/shared";
import type { Objective, PostUpdateInput, Project, WorkHealth } from "@company/shared";
import { Plus, Send } from "lucide-react";
import { useRef, useState } from "react";
import type { RefObject } from "react";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { CancelButton, FormDialog } from "@/components/common/form-dialog";
import { FormField } from "@/components/common/form-field";
import { LeaveGuard } from "@/components/common/leave-guard";
import { OptionSelect } from "@/components/common/option-select";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { usePostUpdate } from "@/features/projects/api/mutations";
import { describeUpdateRefusal } from "@/features/projects/model/wording";
import { healthIcon } from "@/features/projects/parts/health";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useShell } from "@/hooks/use-shell";

export function WriteUpdate({ project }: { project: Project | Objective }) {
  const [isWriting, setIsWriting] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={opener}
        size="sm"
        onClick={() => {
          setIsWriting(true);
        }}
      >
        <Plus aria-hidden data-icon="inline-start" />
        Write update
      </Button>
      {isWriting ? (
        <WriteUpdateDialog
          project={project}
          opener={opener}
          onClose={() => {
            setIsWriting(false);
          }}
        />
      ) : null}
    </>
  );
}

const healths = workHealth.options.map((value) => ({
  value,
  label: (
    <>
      {healthIcon[value]}
      {healthName[value]}
    </>
  ),
}));

function WriteUpdateDialog({
  project: { kind, id: targetId, name },
  opener,
  onClose,
}: {
  project: Project | Objective;
  /** Gets the focus back, also after the question whether to leave, which took it once. */
  opener: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const [health, setHealth] = useState<WorkHealth | null>(null);
  const [body, setBody] = useState("");
  const [problems, setProblems] = useState<{ health?: string; body?: string }>({});
  /** The last try. The same words again keep its ID, so that a lost answer posts nothing twice. */
  const [sent, setSent] = useState<PostUpdateInput | null>(null);
  const healthBox = useRef<HTMLButtonElement>(null);
  const bodyBox = useRef<HTMLTextAreaElement>(null);
  const post = usePostUpdate(workspace.id, kind, targetId);
  const draft = useFormDraft(body.trim() !== "", body, post.isPending);
  const submit = () => {
    const { data, error } = postUpdateInput.safeParse({ id: crypto.randomUUID(), health, body });
    const words = error?.issues.find(({ path }) => path[0] === "body")?.message;
    setProblems({
      ...(health === null && { health: "Choose how it stands." }),
      ...(words && { body: words }),
    });
    if (!data) {
      (health === null ? healthBox : bodyBox).current?.focus();
      return;
    }
    const input = sent?.health === data.health && sent.body === data.body ? sent : data;
    setSent(input);
    post.mutate(input, {
      onSuccess: () => {
        draft.set(false);
        onClose();
        toast.success("Update posted.");
      },
    });
  };
  return (
    <FormDialog onClose={onClose} finalFocus={opener} className="sm:max-w-xl">
      <DialogHeader>
        <DialogTitle className="wrap-anywhere">Update on {name}</DialogTitle>
        <DialogDescription>
          Everyone in this workspace sees it. Nobody can change or delete it. The next update
          corrects it.
        </DialogDescription>
      </DialogHeader>
      <form
        noValidate
        className="grid grid-cols-1 gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!post.isPending) {
            submit();
          }
        }}
      >
        <LeaveGuard draft={draft} />
        <FormField label="Health" error={problems.health}>
          {(control) => (
            <OptionSelect
              {...control}
              ref={healthBox}
              className="w-full"
              placeholder="Choose how it stands"
              options={healths}
              value={health}
              disabled={post.isPending}
              onChange={setHealth}
            />
          )}
        </FormField>
        <FormField label="Update" error={problems.body}>
          {(control) => (
            <Textarea
              {...control}
              ref={bodyBox}
              className="max-h-80 min-h-28"
              value={body}
              readOnly={post.isPending}
              onChange={({ target }) => {
                setBody(target.value);
              }}
            />
          )}
        </FormField>
        {post.error ? <ErrorText>{describeUpdateRefusal(post.error, kind)}</ErrorText> : null}
        <DialogFooter>
          <CancelButton isSaving={post.isPending} />
          <PendingButton icon={Send} type="submit" pending={post.isPending}>
            Post update
          </PendingButton>
        </DialogFooter>
      </form>
    </FormDialog>
  );
}
