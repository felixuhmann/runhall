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
import { widerAllowances } from "@/features/requests/model/decision";

/** Allows a call or not. Whoever does not allow it can say why first. */
export function Decision({
  card,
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
  /** Null until someone chooses Don’t allow. */
  reason: string | null;
  setReason: (reason: string | null) => void;
  allow: (allowance: Allowance) => void;
  decline: () => void;
}) {
  if (reason !== null) {
    return (
      <Declining
        agent={card.agent.name}
        reason={reason}
        setReason={setReason}
        isSending={isSending}
        decline={decline}
      />
    );
  }
  const isOff = !isReady || isSending;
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
      {card.asksEachTime ? null : <AllowMore card={card} isOff={isOff} allow={allow} />}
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

function Declining({
  agent,
  reason,
  setReason,
  isSending,
  decline,
}: {
  agent: string;
  reason: string;
  setReason: (reason: string | null) => void;
  isSending: boolean;
  decline: () => void;
}) {
  return (
    <div className="grid gap-2">
      <Textarea
        aria-label="Reason"
        placeholder={`Tell ${agent} why, or what to do instead. You can leave this empty.`}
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

const AllowMore = ({
  card,
  isOff,
  allow,
}: {
  card: Card;
  isOff: boolean;
  allow: (allowance: Allowance) => void;
}) => (
  <DropdownMenu>
    <DropdownMenuTrigger render={<Button variant="outline" size="sm" disabled={isOff} />}>
      More
      <ChevronDown aria-hidden data-icon="inline-end" />
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-72">
      {widerAllowances(card).map(({ allowance, title, about }) => (
        <DropdownMenuItem
          key={allowance}
          className="items-start"
          onClick={() => {
            allow(allowance);
          }}
        >
          <Check aria-hidden className="mt-0.5" />
          <span className="grid gap-0.5">
            {title}
            <span className="text-xs text-muted-foreground">{about}</span>
          </span>
        </DropdownMenuItem>
      ))}
    </DropdownMenuContent>
  </DropdownMenu>
);
