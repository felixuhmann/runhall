import type { Progress as Counted } from "@company/shared";
import { Progress } from "@/components/ui/progress";
import { countOf, percentOf } from "@/features/projects/model/projects";

/** A bar. What it shows stands in words beside it, or in what a screen reader says. */
export const ProjectProgress = ({
  label,
  progress,
  words = countOf(progress, "issue"),
}: {
  label: string;
  progress: Counted;
  words?: string;
}) => <Progress aria-label={label} value={percentOf(progress)} getAriaValueText={() => words} />;
