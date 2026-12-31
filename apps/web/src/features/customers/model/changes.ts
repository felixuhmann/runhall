import type { CompanyActivity, ContactActivity, CustomerKind, SalesKind } from "@company/shared";
import { writeValue } from "@/features/sales-fields/model/fields";

/** Such as “set the phone number to …”. */
export function describeText(
  what: string,
  { from, to }: { from: string | null; to: string | null },
): string {
  if (to === null) {
    return `removed the ${what} ${from ?? ""}`;
  }
  return from === null ? `set the ${what} to ${to}` : `changed the ${what} from ${from} to ${to}`;
}

type Common = Extract<CompanyActivity, ContactActivity>;
export function describeCommon(line: Common, kind: SalesKind): string {
  const who = line.by.name;
  const them = kind === "contact" ? "them" : "it";
  switch (line.kind) {
    case "created":
      return `${who} added this ${kind}`;
    case "imported":
      return `${who} imported ${them} from ${line.file}`;
    case "merged":
      return `${who} merged ${line.name} into ${them}`;
    case "name":
      return `${who} renamed ${them} from “${line.from}” to “${line.to}”`;
    case "owner":
      if (!line.to) {
        return `${who} removed the owner ${line.from?.name ?? ""}`;
      }
      return line.from
        ? `${who} changed the owner from ${line.from.name} to ${line.to.name}`
        : `${who} made ${line.to.name} the owner`;
    case "owner_left":
      return `${line.who.name} left the workspace, so this ${kind} has no owner`;
    case "field": {
      const { name, type } = line.field;
      const from = line.from === null ? "" : writeValue(type, line.from);
      if (line.to === null) {
        return `${who} cleared ${name}, which was ${from}`;
      }
      const to = writeValue(type, line.to);
      return line.from === null
        ? `${who} set ${name} to ${to}`
        : `${who} changed ${name} from ${from} to ${to}`;
    }
    case "trashed":
      return `${who} moved ${them} to Trash`;
    case "restored":
      return `${who} restored ${them} from Trash`;
  }
}

export const nameOfCustomer = (other: { name: string | null } | null, kind: CustomerKind) =>
  other?.name ?? `a deleted ${kind}`;

export const NOT_SAVED = "Your change was not saved.";
export const gone = (kind: SalesKind) => `Someone moved this ${kind} to Trash or deleted it.`;
/** Says what somebody else did, from the newest line about it. */
export const changedBy = (line: string | undefined) =>
  `${line ?? "This changed elsewhere"}. ${NOT_SAVED}`;
/** The newest change to what this one wanted to change. What people wrote and what happened elsewhere is none. */
export const lastChange = <Line extends { kind: string; field?: { id: string } }>(
  lines: Array<Line>,
  change: { property: string; fieldId?: string },
) =>
  lines.findLast(
    (line): line is Exclude<Line, { kind: "comment" | "logged" | "deal" | "update" }> =>
      line.kind === change.property
        ? line.field?.id === change.fieldId
        : line.kind === "owner_left" && change.property === "owner",
  );
export const fieldGone = `Someone deleted this field or choice. ${NOT_SAVED}`;
export const ownerLeft = `This person is no longer in the workspace. ${NOT_SAVED}`;
