import type { IssueSide } from "@company/shared";

const SIDES = {
  parent: ["parent", "child"],
  blocks: ["blocks", "blocked_by"],
  related: ["related", "related"],
  duplicate: ["duplicate_of", "duplicated_by"],
} as const;
/** As it is stored, by the numbers of the issue that points and the one it points to. */
export interface Relation {
  source: number;
  kind: keyof typeof SIDES;
  target: number;
}

export function relationAt(number: number, side: IssueSide, other: number): Relation {
  switch (side) {
    case "parent":
      return { source: number, kind: "parent", target: other };
    case "child":
      return relationAt(other, "parent", number);
    case "blocks":
      return { source: number, kind: "blocks", target: other };
    case "blocked_by":
      return relationAt(other, "blocks", number);
    case "related":
      return { source: Math.min(number, other), kind: "related", target: Math.max(number, other) };
    case "duplicate_of":
      return { source: number, kind: "duplicate", target: other };
    case "duplicated_by":
      return relationAt(other, "duplicate_of", number);
  }
}

/** What this issue is to the other one, or `parent` and `child` for what the other one is. */
export const sideAt = (number: number, { source, kind }: Relation): IssueSide =>
  SIDES[kind][source === number ? 0 : 1];
