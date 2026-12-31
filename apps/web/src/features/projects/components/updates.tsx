import { NO_UPDATE, endpoints, healthName, postUpdateInput, workHealth } from "@company/shared";
import type {
  Objective,
  ObjectiveSummary,
  PostUpdateInput,
  Project,
  ProjectSummary,
  WorkHealth,
  WorkUpdate,
} from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronRight,
  CircleCheck,
  CircleDashed,
  MessageSquareText,
  OctagonAlert,
  Plus,
  Send,
  TriangleAlert,
} from "lucide-react";
import { useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Author, AuthorFace, ThreadLink } from "@/features/people/parts/author";
import { PendingButton } from "@/components/common/buttons";
import { EmptyState, ErrorText, Loaded } from "@/components/common/feedback";
import { CancelButton, FormDialog } from "@/components/common/form-dialog";
import { FormField } from "@/components/common/form-field";
import { LeaveGuard } from "@/components/common/leave-guard";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useShell } from "@/hooks/use-shell";
import { call, codeOf, isUnanswered } from "@/lib/api/call";
import { explain, formatInstant } from "@/lib/messages";
import { formatUpdateDay, projectPath } from "@/features/projects/model/projects";
import { updatesQuery, useChange } from "@/lib/queries";

const healthIcon: Record<WorkHealth, ReactNode> = {
  on_track: <CircleCheck aria-hidden className="text-emerald-600 dark:text-emerald-500" />,
  at_risk: <TriangleAlert aria-hidden className="text-amber-600 dark:text-amber-500" />,
  off_track: <OctagonAlert aria-hidden className="text-destructive" />,
};

export const Health = ({ health }: { health: WorkHealth | undefined }) => (
  <Badge variant="secondary">
    {health ? healthIcon[health] : <CircleDashed aria-hidden />}
    {health ? healthName[health] : NO_UPDATE}
  </Badge>
);

const UpdateDay = ({ at }: Pick<WorkUpdate, "at">) => (
  <time dateTime={at} title={formatInstant(at)}>
    {formatUpdateDay(at)}
  </time>
);

/** The health in a list, with who said so and when. */
export const LatestHealth = ({ latest }: Pick<ProjectSummary | ObjectiveSummary, "latest">) => (
  <span className="inline-flex max-w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
    <Health health={latest?.health} />
    {latest ? (
      <span className="min-w-0 text-xs text-muted-foreground wrap-anywhere">
        <Author by={latest.by} /> · <UpdateDay at={latest.at} />
      </span>
    ) : null}
  </span>
);

function UpdateCard({
  update: { health, by, at, thread, body },
  children,
}: {
  update: WorkUpdate;
  children?: ReactNode;
}) {
  return (
    <Card size="sm">
      <CardContent>
        <div className="grid gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <Health health={health} />
            <AuthorFace by={by} />
            <span className="min-w-0 font-medium wrap-anywhere">{by.name}</span>
            <span className="text-muted-foreground">
              <UpdateDay at={at} />
              {thread ? (
                <>
                  {" · "}
                  <ThreadLink thread={thread} />
                </>
              ) : null}
            </span>
            {children}
          </div>
          <p className="whitespace-pre-wrap wrap-anywhere">{body}</p>
        </div>
      </CardContent>
    </Card>
  );
}

/** The newest update on the first tab, with the way to the others. */
export function LatestUpdate({ project }: { project: Project | Objective }) {
  const { workspace } = useShell();
  const { latest } = project;
  return (
    <section aria-label="Latest update">
      {latest ? (
        <UpdateCard update={latest}>
          <Link
            to={`${projectPath(workspace.id, project)}/updates`}
            className={`ml-auto ${buttonVariants({ variant: "ghost", size: "sm" })}`}
          >
            All updates
            <ChevronRight aria-hidden data-icon="inline-end" />
          </Link>
        </UpdateCard>
      ) : (
        <Health health={undefined} />
      )}
    </section>
  );
}

/** Every update, the newest first. */
export function Updates({ project }: { project: Project | Objective }) {
  const { workspace } = useShell();
  return (
    <Loaded query={useQuery(updatesQuery(workspace.id, project))}>
      {(updates) =>
        updates.length > 0 ? (
          <ol aria-label="Updates" className="grid gap-4">
            {updates.map((update) => (
              <li key={update.id}>
                <UpdateCard update={update} />
              </li>
            ))}
          </ol>
        ) : (
          <EmptyState
            icon={MessageSquareText}
            title={NO_UPDATE}
            body={`An update says in a few words how this ${project.kind} is going.`}
          />
        )
      }
    </Loaded>
  );
}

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
  const post = useChange(workspace.id, (input: PostUpdateInput) =>
    kind === "project"
      ? call(endpoints.postProjectUpdate, { workspaceId: workspace.id, projectId: targetId }, input)
      : call(
          endpoints.postObjectiveUpdate,
          { workspaceId: workspace.id, objectiveId: targetId },
          input,
        ),
  );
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
            <Select
              items={healths}
              value={health}
              disabled={post.isPending}
              onValueChange={setHealth}
            >
              <SelectTrigger {...control} ref={healthBox} className="w-full">
                <SelectValue placeholder="Choose how it stands" />
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                {healths.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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
        {post.error ? (
          <ErrorText>
            {codeOf(post.error) === "not_found"
              ? `Someone moved this ${kind} to Trash. Your update was not posted.`
              : isUnanswered(post.error)
                ? "We could not confirm the post. Post again with the same words, and it is there only once."
                : explain(post.error)}
          </ErrorText>
        ) : null}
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
