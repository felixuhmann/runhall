import type { RoutineSuggestion } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Check, CircleSlash, Clock, Pencil, Plus, X } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { localTimeZone } from "@/components/common/time-zone";
import type { Work } from "@/features/chat/model/messages";
import { AgentFace } from "@/features/people/parts/names";
import { CallContent } from "@/features/requests/parts/request-content";
import { useCreateRoutine, useDismiss } from "@/features/routines/api/mutations";
import { suggestionQuery } from "@/features/routines/api/queries";
import {
  asSuggested,
  fieldsOf,
  problemOf,
  settledText,
} from "@/features/routines/model/suggestions";
import { SuggestionFailed } from "@/features/routines/parts/suggestion-failed";
import { useRoutineLink, useSuggestionLink } from "@/features/routines/parts/use-routine-at";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

/** The routines that the agent proposed since the message above. Its answer did not wait for them. */
export const SuggestionCards = ({ work }: { work: Array<Work> }) =>
  work.map((entry) =>
    entry.kind === "result" &&
    entry.change?.kind === "suggestion" &&
    entry.change.suggestion !== null ? (
      <Suggested key={entry.position} id={entry.change.suggestion.id} />
    ) : null,
  );

function Suggested({ id }: { id: string }) {
  const { workspace } = useShell();
  const query = useQuery(suggestionQuery(workspace.id, id));
  return query.data ? (
    <SuggestionCard suggestion={query.data} />
  ) : (
    <SuggestionFailed what="The routine that it suggests" query={query} />
  );
}

function SuggestionCard({ suggestion }: { suggestion: RoutineSuggestion }) {
  const { workspace } = useShell();
  const suggestionLink = useSuggestionLink();
  const add = useCreateRoutine(suggestion.id);
  const dismiss = useDismiss(suggestion.id);
  const box = useRef<HTMLElement>(null);
  const hadFocus = useRef(false);
  const { id, agent, content, state } = suggestion;
  const isOpen = state === "open";
  // The buttons go away with whoever decides, and focus with them.
  useLayoutEffect(() => {
    if (!isOpen && hadFocus.current && document.activeElement === document.body) {
      box.current?.focus({ preventScroll: true });
    }
  }, [isOpen]);
  const problem = problemOf(suggestion, localTimeZone);
  const error = add.error ?? dismiss.error;
  return (
    <section
      ref={box}
      role="group"
      aria-label={`${agent.name} suggests a routine: ${content.name}`}
      tabIndex={-1}
      onFocus={() => {
        hadFocus.current = true;
      }}
      onBlur={({ relatedTarget }) => {
        hadFocus.current &&= relatedTarget === null;
      }}
      className="grid scroll-my-6 gap-3 rounded-xl border p-4 text-sm leading-relaxed outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <header className="flex items-start gap-3">
        <AgentFace face={agent.face} />
        <div className="min-w-0 flex-1 wrap-anywhere">
          <p className="text-xs text-muted-foreground">{agent.name} suggests a routine</p>
          <p className="font-medium">{content.name}</p>
        </div>
      </header>
      {isOpen ? (
        <>
          <CallContent
            content={{ kind: "fields", fields: fieldsOf(suggestion, localTimeZone) }}
            workspace={workspace}
          />
          {problem ? <ErrorText>{problem}</ErrorText> : null}
          {error ? <ErrorText>{explain(error)}</ErrorText> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <PendingButton
              icon={X}
              size="sm"
              variant="outline"
              pending={dismiss.isPending}
              disabled={add.isPending}
              onClick={() => {
                dismiss.mutate();
              }}
            >
              Dismiss
            </PendingButton>
            <LinkButton
              icon={Pencil}
              size="sm"
              variant={problem ? "default" : "outline"}
              to={suggestionLink(workspace.id, id)}
            >
              Edit
            </LinkButton>
            {problem ? null : (
              <PendingButton
                icon={Plus}
                size="sm"
                pending={add.isPending}
                disabled={dismiss.isPending}
                onClick={() => {
                  add.mutate(asSuggested(suggestion));
                }}
              >
                Add
              </PendingButton>
            )}
          </div>
        </>
      ) : (
        <Decided suggestion={suggestion} />
      )}
    </section>
  );
}

/** What someone decided, and the way to the routine that came of it. */
function Decided({ suggestion }: { suggestion: RoutineSuggestion }) {
  const { me, workspace } = useShell();
  const routineLink = useRoutineLink();
  const { id, state } = suggestion;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
      <p className="flex items-center gap-2 text-muted-foreground">
        {state === "added" ? (
          <Check aria-hidden className="size-4 shrink-0" />
        ) : (
          <CircleSlash aria-hidden className="size-4 shrink-0" />
        )}
        {settledText(suggestion, me.user.id)}
      </p>
      {state === "added" ? (
        <LinkButton icon={Clock} size="sm" variant="outline" to={routineLink(workspace.id, id)}>
          Open routine
        </LinkButton>
      ) : null}
    </div>
  );
}
