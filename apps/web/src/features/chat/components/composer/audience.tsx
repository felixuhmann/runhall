import { ChevronDown, Lock, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const choices = {
  shared: { label: "Shared", icon: Users },
  alone: { label: "Only me", icon: Lock },
};

const SHARED_COMPUTER =
  "Everyone who uses this agent shares its computer, including files copied there.";

const keyOf = (isShared: boolean) => (isShared ? "shared" : "alone");

/** Who sees a thread with a public agent. It is chosen with the first message and stays. */
export function Audience({ isShared }: { isShared: boolean }) {
  const { label, icon: Icon } = choices[keyOf(isShared)];
  return (
    <span
      title={
        isShared
          ? "Everyone who can use this agent sees this thread and can write in it."
          : `Only you see this thread. ${SHARED_COMPUTER}`
      }
      className="flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-[0.8rem] text-muted-foreground"
    >
      <Icon aria-hidden className="size-3.5" />
      {label}
    </span>
  );
}

export function AudiencePicker({
  agent,
  isShared,
  onChange,
}: {
  agent: string;
  isShared: boolean;
  onChange: (isShared: boolean) => void;
}) {
  const { label, icon: Icon } = choices[keyOf(isShared)];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Who sees this thread: ${label}`}
            className="shrink-0 rounded-full text-muted-foreground"
          />
        }
      >
        <Icon aria-hidden />
        {label}
        <ChevronDown aria-hidden data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-72">
        <DropdownMenuRadioGroup
          value={keyOf(isShared)}
          onValueChange={(next) => {
            onChange(next === "shared");
          }}
        >
          <DropdownMenuRadioItem value="shared" closeOnClick className="items-start">
            <Users aria-hidden className="mt-0.5" />
            <span className="grid gap-0.5">
              Shared
              <span className="text-xs text-muted-foreground">
                Everyone who can use {agent} sees the thread and can write in it.
              </span>
            </span>
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="alone" closeOnClick className="items-start">
            <Lock aria-hidden className="mt-0.5" />
            <span className="grid gap-0.5">
              Only me
              <span className="text-xs text-muted-foreground">
                Nobody else sees the thread, not even the owner. {agent} reads the same pages as in
                a shared one. {SHARED_COMPUTER}
              </span>
            </span>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
