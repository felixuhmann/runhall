import { whensInWords } from "@company/shared";
import type { RoutineSuggestion } from "@company/shared";
import { Lock, MessageSquare, Plus, X } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { RowMenu } from "@/components/common/row-menu";
import { localTimeZone } from "@/components/common/time-zone";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { conversationPath } from "@/features/chat/model/address";
import { AgentFace } from "@/features/people/parts/names";
import { useCreateRoutine, useDismiss } from "@/features/routines/api/mutations";
import { asSuggested, problemOf, readersOf } from "@/features/routines/model/suggestions";
import { showError } from "@/features/routines/parts/routine-notices";
import { useSuggestionLink } from "@/features/routines/parts/use-routine-at";
import { useShell } from "@/hooks/use-shell";

/** What an agent proposed, in the list of routines. A click opens the form with all of it. */
export function SuggestionRow({ suggestion }: { suggestion: RoutineSuggestion }) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const form = useSuggestionLink()(workspace.id, suggestion.id);
  const add = useCreateRoutine(suggestion.id);
  const dismiss = useDismiss(suggestion.id);
  const { agent, content, conversationId } = suggestion;
  return (
    <li className="@container relative flex items-center gap-3 px-4 py-3 text-sm hover:bg-muted/50">
      <AgentFace face={agent.face} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5">
          <Link
            to={form}
            className="truncate rounded-sm font-medium outline-none after:absolute after:inset-0 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {content.name}
          </Link>
          {content.isShared ? null : (
            <Lock role="img" aria-label="Only me" className="size-3.5 shrink-0" />
          )}
        </p>
        <p className="wrap-anywhere text-muted-foreground">
          {whensInWords(content.when)} · {content.isShared ? readersOf(suggestion) : agent.name}
        </p>
        {/* Nobody adds what they have not read. */}
        <p className="line-clamp-3 wrap-anywhere">{content.instruction}</p>
      </div>
      <div className="relative flex shrink-0 items-center gap-2">
        <PendingButton
          icon={X}
          size="sm"
          variant="outline"
          pending={dismiss.isPending}
          disabled={add.isPending}
          onClick={() => {
            dismiss.mutate(undefined, { onError: showError });
          }}
        >
          <span className="sr-only @lg:not-sr-only">Dismiss</span>
        </PendingButton>
        <PendingButton
          icon={Plus}
          size="sm"
          variant="outline"
          pending={add.isPending}
          disabled={dismiss.isPending}
          onClick={() => {
            // The form says what has to change first.
            if (problemOf(suggestion, localTimeZone) !== null) {
              void navigate(form);
              return;
            }
            add.mutate(asSuggested(suggestion), {
              onSuccess: () => toast.success("Routine created"),
              onError: showError,
            });
          }}
        >
          <span className="sr-only @lg:not-sr-only">Add</span>
        </PendingButton>
        <RowMenu name={content.name}>
          <DropdownMenuItem
            render={<Link to={conversationPath(workspace.id, agent.id, conversationId)} />}
          >
            <MessageSquare aria-hidden />
            Open thread
          </DropdownMenuItem>
        </RowMenu>
      </div>
    </li>
  );
}
