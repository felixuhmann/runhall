import { endpoints } from "@company/shared";
import type { Agent, Skill } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Blocks, FileDiff, GraduationCap, Undo2 } from "lucide-react";
import { use, useState } from "react";
import { Link } from "react-router";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { ErrorText, Loaded } from "@/components/common/feedback";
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
import { agentSettingsPath } from "@/features/agents/model/agents";
import { TaskContext } from "@/features/chat/components/messages/task-group";
import { mergeResponse, nameFor } from "@/features/chat/model/conversations";
import type { Authors, Learned } from "@/features/chat/model/conversations";
import { ChangedFile } from "@/features/skills/components/skill-update";
import { skillPath } from "@/features/skills/model/skills";
import { useShell } from "@/hooks/use-shell";
import { call, codeOf } from "@/lib/api/call";
import { explain } from "@/lib/messages";
import {
  agentsQuery,
  agentVersionsQuery,
  conversationQuery,
  skillFileQuery,
  skillsQuery,
  skillVersionQuery,
  useChange,
} from "@/lib/queries";

type Change<Of> = Extract<Learned["change"], { of: Of }>;

/** One thing the agent learned or changed about itself, with why. Anyone here can look at it. */
export function LearnedLine({
  lesson,
  authors,
}: {
  lesson: Learned;
  authors: Authors | undefined;
}) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const conversation = use(TaskContext)?.conversation;
  const agentId = conversation?.agent.id ?? "";
  const { data: agents = [] } = useQuery(agentsQuery(workspace.id));
  const [isLooking, setIsLooking] = useState(false);
  const target = { workspaceId: workspace.id, conversationId: conversation?.id ?? "" };
  const undo = useChange(workspace.id, () =>
    call(endpoints.undoLesson, { ...target, position: String(lesson.position) }, null),
  );
  const { name, reason, change, undoneBy } = lesson;
  const isSkill = change.of === "skill";
  const mayUndo = isSkill || agents.some(({ id, canEdit }) => id === agentId && canEdit);
  const versions = isSkill
    ? `${skillPath(workspace.id, change.skillId)}/versions`
    : `${agentSettingsPath(workspace.id, agentId)}/versions`;
  const title = isSkill ? `Learned: ${name}` : "Changed its own settings";
  return (
    <section aria-label={title} className="flex max-w-full flex-col gap-2">
      <div className="flex w-fit max-w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2 text-sm">
        <GraduationCap aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1 basis-48 wrap-anywhere">
          <p className="font-medium">{title}</p>
          <p className="text-muted-foreground">{reason}</p>
          {undoneBy ? (
            <p className="text-muted-foreground">{nameFor(undoneBy, authors)} undid this.</p>
          ) : null}
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setIsLooking(true);
            }}
          >
            <FileDiff aria-hidden data-icon="inline-start" />
            View
          </Button>
          {undoneBy || !mayUndo ? null : (
            <PendingButton
              icon={Undo2}
              size="sm"
              variant="outline"
              pending={undo.isPending}
              onClick={() => {
                undo.mutate(undefined, {
                  onSuccess: (undone) => {
                    const { queryKey } = conversationQuery(workspace.id, undone.id);
                    client.setQueryData(queryKey, (saved) => mergeResponse(saved, undone));
                  },
                });
              }}
            >
              Undo
            </PendingButton>
          )}
        </div>
      </div>
      {undo.error ? (
        <ErrorText>
          {codeOf(undo.error) === "changed_elsewhere" ? (
            <>
              Undo would overwrite later changes. Open <Link to={versions}>Versions</Link> to
              compare.
            </>
          ) : (
            explain(undo.error)
          )}
        </ErrorText>
      ) : null}
      <Dialog open={isLooking} onOpenChange={setIsLooking}>
        <DialogContent className="max-h-svh grid-cols-1 overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="mr-6 wrap-anywhere">{title}</DialogTitle>
            <DialogDescription className="wrap-anywhere">{reason}</DialogDescription>
          </DialogHeader>
          {isSkill ? (
            change.from === null ? (
              <NewSkill change={change} />
            ) : (
              <ChangedSkill change={change} from={change.from} name={name} />
            )
          ) : (
            <ChangedSettings agentId={agentId} change={change} name={name} />
          )}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Close</DialogClose>
            {isSkill ? (
              <LinkButton icon={Blocks} to={skillPath(workspace.id, change.skillId)}>
                Open skill
              </LinkButton>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

const textOf = (path: string, before: string | null, after: string) => ({
  path,
  isScript: false,
  before: before === null ? null : { text: before, isExecutable: false },
  after: { text: after, isExecutable: false },
});

function NewSkill({ change: { skillId, to } }: { change: Change<"skill"> }) {
  const { workspace } = useShell();
  return (
    <Loaded query={useQuery(skillVersionQuery(workspace.id, skillId, to))}>
      {({ description, body, files }) => (
        <div className="grid grid-cols-1 gap-4">
          <ChangedFile file={textOf("Description", null, description)} />
          <ChangedFile file={textOf("Instructions", null, body)} />
          {files.length > 0 ? (
            <p className="text-sm wrap-anywhere text-muted-foreground">
              It came with {files.map(({ path }) => path).join(", ")}. Open the skill to read more.
            </p>
          ) : null}
        </div>
      )}
    </Loaded>
  );
}

function ChangedSkill({
  change: { skillId, file, to, isNew },
  from,
  name,
}: {
  change: Change<"skill">;
  from: number;
  name: string;
}) {
  return (
    <div className="grid grid-cols-1 gap-4">
      {isNew ? (
        <p className="text-sm wrap-anywhere text-muted-foreground">
          This is a copy of the team skill {name}, which stays as it was. The agent uses the copy
          from now on.
        </p>
      ) : null}
      {file === null ? (
        <ChangedBody skillId={skillId} from={from} to={to} />
      ) : (
        <ChangedText skillId={skillId} from={from} to={to} path={file} />
      )}
    </div>
  );
}

interface Versions {
  skillId: string;
  from: number;
  to: number;
}

function ChangedBody({ skillId, from, to }: Versions) {
  const { workspace } = useShell();
  const before = useQuery(skillVersionQuery(workspace.id, skillId, from));
  const after = useQuery(skillVersionQuery(workspace.id, skillId, to));
  return (
    <Loaded query={before}>
      {({ body: old }: Skill["newest"]) => (
        <Loaded query={after}>
          {({ body }) => <ChangedFile file={textOf("Instructions", old, body)} />}
        </Loaded>
      )}
    </Loaded>
  );
}

function ChangedText({ skillId, from, to, path }: Versions & { path: string }) {
  const { workspace } = useShell();
  const before = useQuery(skillFileQuery(workspace.id, skillId, from, path));
  const after = useQuery(skillFileQuery(workspace.id, skillId, to, path));
  return (
    <Loaded query={before}>
      {({ text: old }) => (
        <Loaded query={after}>
          {({ text }) => <ChangedFile file={textOf(path, old, text ?? "")} />}
        </Loaded>
      )}
    </Loaded>
  );
}

function ChangedSettings({
  agentId,
  change: { nameBefore, from, to },
  name,
}: {
  agentId: string;
  change: Change<"settings">;
  name: string;
}) {
  const { workspace } = useShell();
  const { data: skills = [] } = useQuery(skillsQuery(workspace.id));
  const namesOf = ({ skillIds }: Agent["newest"]) =>
    skillIds
      .map((id) => skills.find((skill) => skill.id === id)?.name ?? "A skill only its owner sees")
      .toSorted()
      .join("\n");
  return (
    <Loaded query={useQuery(agentVersionsQuery(workspace.id, agentId))}>
      {(versions) => {
        const [before, after] = [from, to].map((number) =>
          versions.find((version) => version.number === number),
        );
        if (!before || !after) {
          return null;
        }
        const files = [
          textOf("Name", nameBefore, name),
          textOf("Instructions", before.instructions, after.instructions),
          textOf("Skills", namesOf(before), namesOf(after)),
        ];
        return (
          <div className="grid grid-cols-1 gap-4">
            {files.map((file) =>
              file.before?.text === file.after.text ? null : (
                <ChangedFile key={file.path} file={file} />
              ),
            )}
          </div>
        );
      }}
    </Loaded>
  );
}
