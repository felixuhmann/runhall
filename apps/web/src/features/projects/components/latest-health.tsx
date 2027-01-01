import type { ObjectiveSummary, ProjectSummary, WorkUpdate } from "@company/shared";
import { Author } from "@/features/people/parts/author";
import { formatUpdateDay } from "@/features/projects/model/wording";
import { Health } from "@/features/projects/parts/health";
import { formatInstant } from "@/lib/format/time";

export const UpdateDay = ({ at }: Pick<WorkUpdate, "at">) => (
  <time dateTime={at} title={formatInstant(at)}>
    {formatUpdateDay(at)}
  </time>
);

/** The health in a list, with who said so and when. */
export const LatestHealth = ({ latest }: Pick<ProjectSummary | ObjectiveSummary, "latest">) => (
  <span className="inline-flex max-w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
    <Health health={latest?.health} />
    {latest ? (
      <span className="min-w-0 text-xs wrap-anywhere text-muted-foreground">
        <Author by={latest.by} /> · <UpdateDay at={latest.at} />
      </span>
    ) : null}
  </span>
);
