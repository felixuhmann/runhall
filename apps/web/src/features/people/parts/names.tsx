import { Avatar, AvatarFallback } from "@/components/ui/avatar";

export function Logo() {
  return (
    <span className="flex items-center gap-2 text-sm font-medium">
      <svg viewBox="0 0 30 20" aria-hidden className="h-4 fill-current">
        <path d="M8 0h7L7 20H0zM18 0h7l-8 20h-7zM25 8l5 12H20z" />
      </svg>
      Runhall
    </span>
  );
}

function initials(name: string): string {
  const [first = "", second] = name.split(/[\s@.]+/u).filter(Boolean);
  return (second ? first.slice(0, 1) + second.slice(0, 1) : first.slice(0, 2)).toUpperCase();
}

export function PersonAvatar({ name }: { name: string }) {
  return (
    <Avatar aria-hidden size="sm">
      <AvatarFallback>{initials(name)}</AvatarFallback>
    </Avatar>
  );
}

export function WorkspaceMark({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary text-xs font-medium text-primary-foreground"
    >
      {initials(name)}
    </span>
  );
}

/** The emoji of an agent. Its name always stands beside it. */
export function AgentFace({ face, isLarge = false }: { face: string; isLarge?: boolean }) {
  return (
    <span aria-hidden className={`shrink-0 leading-none ${isLarge ? "text-4xl" : "text-lg"}`}>
      {face}
    </span>
  );
}
