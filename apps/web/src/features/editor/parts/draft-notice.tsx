import { cn } from "cn";
import { Save, Undo2 } from "lucide-react";
import type { ReactNode } from "react";
import { ErrorText } from "@/components/common/feedback";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { explainText } from "@/features/pages/model/wording";
import { codeOf } from "@/lib/api/refusal";
import type { Autosave, SaveState } from "@/lib/autosave";
import { formatInstant } from "@/lib/format/time";
import type { Version } from "./use-draft.ts";

/** Why the last try was not saved, and what can be done about it. */
export function DraftNotice<Saved extends Version>({
  autosave,
  state,
  discard,
  newest,
  what,
  path,
  gone = null,
  whenGone,
}: {
  autosave: Autosave<Saved>;
  state: SaveState;
  discard: () => void;
  newest: Saved;
  what: "page" | "issue";
  /** Where the newer version is. */
  path: string;
  /** Why nobody can open it any more, once this window has read that. */
  gone?: Error | null;
  /** What can still be done then. */
  whenGone?: ReactNode;
}) {
  const problem = gone ?? (state.kind === "failed" ? state.error : null);
  if (problem) {
    return (
      <div className="grid justify-items-start gap-2">
        <ErrorText>{explainText(problem, what)}</ErrorText>
        {codeOf(problem) === "not_found" ? whenGone : null}
      </div>
    );
  }
  switch (state.kind) {
    case "conflict":
      return (
        <Conflict
          newer={newest.revision > autosave.revision ? newest : null}
          path={path}
          onOverwrite={autosave.overwrite}
          onDiscard={discard}
        />
      );
    case "refused":
      return <ErrorText>{state.reason}</ErrorText>;
    default:
      return null;
  }
}

/** Saving over a newer version names that version, so one saved after it is never lost unseen. */
function Conflict({
  newer,
  path,
  onOverwrite,
  onDiscard,
}: {
  /** Null until it has loaded. */
  newer: Version | null;
  path: string;
  onOverwrite: (baseRevision: number) => void;
  onDiscard: () => void;
}) {
  return (
    <Alert variant="destructive">
      <AlertTitle>Someone saved a newer version</AlertTitle>
      <AlertDescription>
        <p className="wrap-anywhere">
          {newer
            ? `${newer.lastEdit.by.name} saved version ${newer.revision} on ${formatInstant(newer.lastEdit.at)}. `
            : null}
          Your text is still here and is not saved. Compare the two, and copy over what you want to
          keep.
        </p>
        <div className="flex flex-wrap gap-2">
          <a
            href={path}
            target="_blank"
            rel="noreferrer"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Open the newer version in a new tab
          </a>
          {newer ? (
            <>
              <Button variant="outline" size="sm" onClick={onDiscard}>
                <Undo2 aria-hidden data-icon="inline-start" />
                Discard my changes
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => {
                  onOverwrite(newer.revision);
                }}
              >
                <Save aria-hidden data-icon="inline-start" />
                Save over version {newer.revision}
              </Button>
            </>
          ) : null}
        </div>
      </AlertDescription>
    </Alert>
  );
}
