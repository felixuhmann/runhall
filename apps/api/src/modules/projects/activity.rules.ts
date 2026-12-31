import type { ProjectActivity } from "@company/shared";
import type { ProjectEvent } from "./projects.schemas.ts";

type Signed = Pick<ProjectActivity, "by" | "at" | "thread">;

export function toProjectActivity(
  { by, at, thread, kind, detail }: Signed & ProjectEvent,
  nameOf: (userId: string) => string,
): ProjectActivity {
  const signed = { by, at, thread };
  const person = (userId: string) => ({ userId, name: nameOf(userId) });
  const anyone = (userId: string | null) => (userId === null ? null : person(userId));
  switch (kind) {
    case "lead":
      return { kind, ...signed, from: anyone(detail.from), to: anyone(detail.to) };
    case "lead_left":
      return { kind, ...signed, who: person(detail.userId) };
    case "status":
      return { kind, ...signed, ...detail };
    case "name":
      return { kind, ...signed, ...detail };
    case "customer":
      return { kind, ...signed, ...detail };
    case "deal":
      return { kind, ...signed, ...detail };
    case "summary":
    case "start":
    case "target":
      return { kind, ...signed, ...detail };
    default:
      return { kind, ...signed };
  }
}
