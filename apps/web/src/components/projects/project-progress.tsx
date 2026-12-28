import type { Progress as Counted } from "@company/shared";
import { Progress } from "@/components/ui/progress";
import { countOf, percentOf } from "@/lib/projects";

/** A bar. What it shows stands in words beside it, or in what a screen reader says. */
export const ProjectProgress = ({ label, progress }: { label: string; progress: Counted }) => (
  <Progress
    aria-label={label}
    value={percentOf(progress)}
    getAriaValueText={() => countOf(progress, "issue")}
  />
);
