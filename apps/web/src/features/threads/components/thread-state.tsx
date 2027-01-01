import { isUnderWay } from "@company/shared";
import type { Thread } from "@company/shared";
import { cn } from "cn";
import { AlarmClock, CircleHelp, CirclePause, Laptop } from "lucide-react";
import type { ReactNode } from "react";
import { Spinner } from "@/components/ui/spinner";
import { formatLeft } from "@/features/threads/model/snooze";
import { formatAge, formatAgo } from "@/lib/format/time";

/** What goes on in the thread, or how long ago something last did. */
export function ThreadState({ thread, now }: { thread: Thread; now: number }) {
  const { place, isWaiting, waitsForDevice, device, status, at } = thread;
  if (place.kind === "snoozed") {
    return (
      <Marked className="text-under-way" icon={<AlarmClock aria-hidden />}>
        <span className="sr-only">Snoozed for </span>
        {formatLeft(place.until, now)}
      </Marked>
    );
  }
  if (isWaiting) {
    return (
      <Marked className="font-medium text-waiting" icon={<CircleHelp aria-hidden />}>
        Waiting
      </Marked>
    );
  }
  if (waitsForDevice) {
    return (
      <Marked className="font-medium" icon={<Laptop aria-hidden />}>
        Waiting<span className="sr-only"> for {device}</span>
      </Marked>
    );
  }
  if (isUnderWay(status)) {
    return (
      <Marked className="font-medium text-under-way" icon={<Spinner aria-hidden />}>
        Working
      </Marked>
    );
  }
  if (status === "paused" && place.kind === "active") {
    return (
      <Marked className="font-medium" icon={<CirclePause aria-hidden />}>
        Paused
      </Marked>
    );
  }
  const since = place.kind === "settled" ? place.at : at;
  return (
    <time dateTime={since}>
      <span aria-hidden>{formatAge(since, now)}</span>
      <span className="sr-only">{formatAgo(since, now)}</span>
    </time>
  );
}

function Marked({
  icon,
  className,
  children,
}: {
  icon: ReactNode;
  className: string;
  children: ReactNode;
}) {
  return (
    <span className={cn("inline-flex items-center gap-1 [&>svg]:size-3.5", className)}>
      {icon}
      <span>{children}</span>
    </span>
  );
}
