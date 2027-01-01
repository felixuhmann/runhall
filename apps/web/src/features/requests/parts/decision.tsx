import type { Allowance, RequestCard as Card } from "@company/shared";
import { Ban, Check, ChevronDown, X } from "lucide-react";
import { PendingButton } from "@/components/common/buttons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";

export function Decision({
  card: { agent, tool, canAllowAlways, asksEachTime, isPublic, routine },
  isReady,
  isSending,
  reason,
  setReason,
  allow,
  decline,
}: {
  card: Card;
  /** Nobody decides about something they cannot see yet. */
  isReady: boolean;
  isSending: boolean;
  reason: string | null;
  setReason: (reason: string | null) => void;
  allow: (allowance: Allowance) => void;
  decline: () => void;
}) {
  if (reason !== null) {
    return (
      <div className="grid gap-2">
        <Textarea
          aria-label="Reason"
          placeholder={`Tell ${agent.name} why, or what to do instead. You can leave this empty.`}
          rows={2}
          className="max-h-60"
          autoFocus
          value={reason}
          readOnly={isSending}
          onChange={({ target }) => {
            setReason(target.value);
          }}
        />
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={isSending}
            onClick={() => {
              setReason(null);
            }}
          >
            <X aria-hidden data-icon="inline-start" />
            Cancel
          </Button>
          <PendingButton icon={Ban} size="sm" pending={isSending} onClick={decline}>
            Don’t allow
          </PendingButton>
        </div>
      </div>
    );
  }
  const isOff = !isReady || isSending;
  /** What someone allows beyond this call has no limits of its own, so it says so. */
  const free = `“${tool}” needs no permission for anything ${agent.name} has access to`;
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button
        variant="outline"
        size="sm"
        disabled={isOff}
        onClick={() => {
          setReason("");
        }}
      >
        <Ban aria-hidden data-icon="inline-start" />
        Don’t allow
      </Button>
      {asksEachTime ? null : (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" disabled={isOff} />}>
            More
            <ChevronDown aria-hidden data-icon="inline-end" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
            <Choice
              title="Allow in this thread"
              about={`${free}, here and in the tasks of this thread.`}
              onClick={() => {
                allow("thread");
              }}
            />
            {routine ? (
              <Choice
                title="Allow in this routine"
                about={`${free}, in each run of “${routine.name}” and its tasks, also when its instruction changes.`}
                onClick={() => {
                  allow("routine");
                }}
              />
            ) : null}
            {canAllowAlways ? (
              <Choice
                title="Always allow"
                about={
                  isPublic
                    ? `${free}, for everyone who uses it.`
                    : `${free}, when it works for you.`
                }
                onClick={() => {
                  allow("always");
                }}
              />
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <PendingButton
        icon={Check}
        size="sm"
        pending={isSending}
        disabled={!isReady}
        onClick={() => {
          allow("once");
        }}
      >
        Allow once
      </PendingButton>
    </div>
  );
}

function Choice({ title, about, onClick }: { title: string; about: string; onClick: () => void }) {
  return (
    <DropdownMenuItem className="items-start" onClick={onClick}>
      <Check aria-hidden className="mt-0.5" />
      <span className="grid gap-0.5">
        {title}
        <span className="text-xs text-muted-foreground">{about}</span>
      </span>
    </DropdownMenuItem>
  );
}
