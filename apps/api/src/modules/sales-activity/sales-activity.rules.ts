import { todayIn } from "@company/shared";
import type {
  AboutSales,
  CompanyLine,
  DealActivity,
  DealLine,
  LoggedKind,
  LoggedLine,
  WorkUpdate,
  WrittenLine,
} from "@company/shared";
import { ofComments } from "../issues/comments.rules.ts";
import type { CommentLine } from "../issues/comments.rules.ts";

/** A company or a deal by its name of now. */
export type About = AboutSales;

/** Something written about a company or a deal, also once it was deleted. */
export type WrittenRow = CommentLine & {
  about: About;
  kind: "comment" | LoggedKind;
  /** Null for a comment. */
  day: string | null;
  contacts: LoggedLine["contacts"];
};

/** Deleted ones are left out, except comments above replies that are still there. */
export const toWritten = (rows: Array<WrittenRow>): Array<WrittenLine> => [
  ...ofComments(
    rows.flatMap(({ about: _, kind, day: __, contacts: ___, ...comment }) =>
      kind === "comment" ? [comment] : [],
    ),
  ),
  ...toLogged(rows).map(({ about: _, ...line }) => line),
];
export const toLogged = (rows: Array<WrittenRow>): Array<LoggedLine & Pick<WrittenRow, "about">> =>
  rows.flatMap(({ kind, day, parentId: _, ...line }) =>
    kind === "comment" || day === null || line.body === null
      ? []
      : [{ ...line, kind: "logged" as const, what: kind, day }],
  );

type Line = { at: string } & (
  | { kind: "logged"; day: string }
  | { kind: "deal"; line: DealLine }
  | { kind: string }
);
/**
 * The oldest first. A call, meeting or email stands at the end of its day, which can be long before
 * someone wrote it down.
 */
export function inOrder<Each extends Line>(lines: Array<Each>, timeZone: string): Array<Each> {
  const dayOf = (line: Line): string =>
    "day" in line
      ? line.day
      : "line" in line
        ? dayOf(line.line)
        : todayIn(timeZone, new Date(line.at));
  return lines
    .map((line) => ({ line, day: dayOf(line), at: Date.parse(line.at) }))
    .toSorted((one, other) =>
      one.day === other.day ? one.at - other.at : one.day < other.day ? -1 : 1,
    )
    .map(({ line }) => line);
}

/** What a company shows of its deals and projects, not yet in order. */
export function fromElsewhere(
  changes: Array<{ dealId: string | null; line: DealActivity }>,
  written: Array<WrittenRow>,
  deals: Array<{ id: string; name: string }>,
  updates: Array<WorkUpdate & { project: { id: string; name: string } }>,
): Array<CompanyLine> {
  const changesOf = Map.groupBy(changes, ({ dealId }) => dealId);
  const writtenOf = Map.groupBy(written, ({ about }) => about.id);
  return [
    ...deals.flatMap(({ id, name }) =>
      [
        ...(changesOf.get(id) ?? []).map(({ line }) => line),
        ...toWritten(writtenOf.get(id) ?? []),
      ].map((line) => ({
        kind: "deal" as const,
        by: line.by,
        at: line.at,
        thread: line.thread,
        deal: { id, name },
        line,
      })),
    ),
    ...updates.map(({ id: _, ...update }) => ({ kind: "update" as const, ...update })),
  ];
}
