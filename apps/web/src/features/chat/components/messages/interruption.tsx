import { CirclePause } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function Interruption({
  icon: Icon = CirclePause,
  title,
  children,
  actions,
}: {
  icon?: LucideIcon;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex w-fit max-w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-dashed px-3 py-2 text-sm">
      <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <div className="flex-1 basis-[min(20rem,calc(100%-2rem))]">
        <p className="font-medium">{title}</p>
        <p className="wrap-anywhere text-muted-foreground empty:hidden">{children}</p>
      </div>
      <div className="flex flex-wrap gap-2 empty:hidden">{actions}</div>
    </div>
  );
}
