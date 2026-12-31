import { UserRound } from "lucide-react";
import { PersonAvatar } from "./names.tsx";

export function AssigneeIcon({ name }: { name: string | undefined }) {
  return name ? (
    <PersonAvatar name={name} />
  ) : (
    <span
      aria-hidden
      className="flex size-6 shrink-0 items-center justify-center rounded-full border border-dashed border-muted-foreground/60 text-muted-foreground"
    >
      <UserRound className="size-3" />
    </span>
  );
}
