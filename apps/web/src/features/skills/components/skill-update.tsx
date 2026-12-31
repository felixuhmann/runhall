import { endpoints } from "@company/shared";
import type { SkillSummary, SkillUpdate as Update } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Check, FileDiff, RefreshCw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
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
import { shortCommit } from "@/features/skills/model/skills";
import { useShell } from "@/hooks/use-shell";
import { call, codeOf } from "@/lib/api/call";
import { lineDiff, nearChanges } from "@/lib/line-diff";
import { explain } from "@/lib/messages";
import { skillUpdateQuery, useChange } from "@/lib/queries";

/** A newer version waits at the source. Nothing changes until someone has seen it and applies it. */
export function SkillUpdate({ skill, commit }: { skill: SkillSummary; commit: string }) {
  const [isLooking, setIsLooking] = useState(false);
  return (
    <Alert role="status">
      <RefreshCw />
      <AlertDescription>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>There is a newer version on GitHub. Agents still use the one you have here.</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setIsLooking(true);
            }}
          >
            <FileDiff aria-hidden data-icon="inline-start" />
            See what changes
          </Button>
        </div>
      </AlertDescription>
      <Dialog open={isLooking} onOpenChange={setIsLooking}>
        <DialogContent className="max-h-svh grid-cols-1 overflow-y-auto sm:max-w-3xl">
          <Changes
            skill={skill}
            commit={commit}
            onApplied={() => {
              setIsLooking(false);
            }}
          />
        </DialogContent>
      </Dialog>
    </Alert>
  );
}

/** Stays with the version and the commit it opened with, whatever anyone finds or saves meanwhile. */
function Changes({
  skill,
  commit,
  onApplied,
}: {
  skill: SkillSummary;
  commit: string;
  onApplied: () => void;
}) {
  const { workspace } = useShell();
  const [shown] = useState({
    from: {
      number: skill.version,
      name: skill.name,
      commit: skill.source.kind === "github" ? skill.source.commit : null,
    },
    commit,
  });
  const update = { base: shown.from.number, commit: shown.commit };
  const query = useQuery(skillUpdateQuery(workspace.id, skill.id, update));
  const apply = useChange(workspace.id, () =>
    call(endpoints.applySkillUpdate, { workspaceId: workspace.id, skillId: skill.id }, update),
  );
  return (
    <>
      <DialogHeader>
        <DialogTitle className="mr-6 wrap-anywhere">What changes in {shown.from.name}</DialogTitle>
        <DialogDescription>
          From commit {shortCommit(shown.from.commit ?? "")} to {shortCommit(shown.commit)}. Read it
          before you apply it, and scripts most of all.
        </DialogDescription>
      </DialogHeader>
      <Loaded query={query}>
        {({ files }) => (
          <div className="grid grid-cols-1 gap-4">
            {files.map((file) => (
              <ChangedFile key={file.path} file={file} />
            ))}
          </div>
        )}
      </Loaded>
      {apply.error ? (
        <ErrorText>
          {codeOf(apply.error) === "changed_elsewhere"
            ? "Someone else just changed this skill. Close this and look again."
            : explain(apply.error)}
        </ErrorText>
      ) : null}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Not now</DialogClose>
        <PendingButton
          icon={Check}
          pending={apply.isPending}
          disabled={!query.data}
          onClick={() => {
            apply.mutate(undefined, {
              onSuccess: ({ newest }) => {
                onApplied();
                toast.success(`Version ${newest.number} is in use from the next message on.`);
              },
            });
          }}
        >
          Apply update
        </PendingButton>
      </DialogFooter>
    </>
  );
}

const marks = { same: " ", added: "+", removed: "−" } as const;
const lineClass = {
  same: "text-muted-foreground",
  added: "bg-line-added/15",
  removed: "bg-line-removed/15",
} as const;

/** The lines that one text lost and got. Also for what an agent learned. */
export function ChangedFile({
  file: { path, isScript, before, after },
}: {
  file: Update["files"][number];
}) {
  const isText = before?.text !== null && after?.text !== null;
  return (
    <section aria-label={path} className="grid grid-cols-1 gap-2">
      <h3 className="flex flex-wrap items-center gap-2 text-sm font-medium wrap-anywhere">
        {path}
        {isScript ? <Badge variant="outline">Script</Badge> : null}
        {before ? null : <Badge variant="secondary">New</Badge>}
        {after ? null : <Badge variant="secondary">Removed</Badge>}
        {before && after && before.isExecutable !== after.isExecutable ? (
          <Badge variant="secondary">
            {after.isExecutable ? "Now executable" : "No longer executable"}
          </Badge>
        ) : null}
      </h3>
      {isText ? (
        <div className="max-h-96 overflow-auto rounded-lg border py-2 text-xs">
          {nearChanges(lineDiff(before?.text ?? "", after?.text ?? "")).map((line, index) =>
            typeof line === "number" ? (
              <p key={index} className="px-3 py-1 text-muted-foreground">
                {line === 1 ? "1 line stays the same" : `${line} lines stay the same`}
              </p>
            ) : (
              <pre
                key={index}
                className={`px-3 font-mono wrap-anywhere whitespace-pre-wrap ${lineClass[line.kind]}`}
              >
                {marks[line.kind]} {line.text}
              </pre>
            ),
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          This file is not text, so its changes cannot be shown.
        </p>
      )}
    </section>
  );
}
