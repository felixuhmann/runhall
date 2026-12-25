import type { WorkspaceKind } from "@company/shared";
import { Lock } from "lucide-react";

export function Logo() {
  return (
    <span className="flex items-center gap-2.5 text-xl font-semibold">
      <svg viewBox="0 0 30 20" aria-hidden className="h-5 fill-current">
        <path d="M8 0h7L7 20H0zM18 0h7l-8 20h-7zM25 8l5 12H20z" />
      </svg>
      Runhall
    </span>
  );
}

function initials(name: string): string {
  const [first = "", second] = name.split(/[\s@.]+/).filter(Boolean);
  return (second ? first.slice(0, 1) + second.slice(0, 1) : first.slice(0, 2)).toUpperCase();
}

export function Avatar({ name, self = false }: { name: string; self?: boolean }) {
  return (
    <span
      aria-hidden
      className={`grid size-9 shrink-0 place-items-center rounded-full text-sm font-semibold ${self ? "bg-self" : "bg-avatar"}`}
    >
      {initials(name)}
    </span>
  );
}

const teamTones = ["bg-accent-soft text-accent", "bg-team-soft text-team"];

export function WorkspaceTile({
  workspace,
}: {
  workspace: { id: string; name: string; kind: WorkspaceKind };
}) {
  const isPrivate = workspace.kind === "private";
  const teamTone = teamTones[Number.parseInt(workspace.id.slice(-1), 16) % teamTones.length];
  return (
    <span
      aria-hidden
      className={`grid size-9 shrink-0 place-items-center rounded-lg text-sm font-semibold ${isPrivate ? "bg-private-soft text-private" : teamTone}`}
    >
      {isPrivate ? <Lock className="size-4" /> : initials(workspace.name)}
    </span>
  );
}
