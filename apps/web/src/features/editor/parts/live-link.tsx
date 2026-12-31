import type { ReactNode } from "react";
import { Link } from "react-router";
import type { LiveTarget } from "@/features/editor/model/live-links";
import { LiveName } from "@/features/editor/parts/live-name";
import { useLivePath } from "@/features/editor/parts/use-live-path";

/** Leads to its target, with the words that its writer gave it or else the name of now. */
export function LiveLink({
  workspaceId,
  target,
  className,
  children,
}: {
  workspaceId: string;
  target: LiveTarget;
  className?: string;
  children?: ReactNode;
}) {
  const livePath = useLivePath(workspaceId);
  return (
    <Link to={livePath(target)} className={className}>
      {children ?? <LiveName target={target} />}
    </Link>
  );
}
