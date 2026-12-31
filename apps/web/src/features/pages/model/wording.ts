import type { Page, Workspace } from "@company/shared";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { formatNames } from "@/lib/format/names";

/** What went wrong with a draft that is still on screen. */
export function explainText(error: unknown, what: "page" | "issue"): string {
  switch (codeOf(error)) {
    case "not_found":
      return what === "page"
        ? "This page is no longer available to you. Copy your text before you leave."
        : "Someone moved this issue to Trash. Restore it to save your text, or copy it before you leave.";
    case "invalid":
      return "This was not saved. The text has characters that cannot be stored.";
    default:
      return explain(error);
  }
}

/** Who can read a page. The workspace owner always can, whether or not they were chosen. */
export function describeReaders(
  access: Page["access"],
  { name, owner }: Pick<Workspace, "name" | "owner">,
): string {
  if (access.kind === "everyone") {
    return `Everyone at ${name}`;
  }
  const readers = new Map([...access.readers, owner].map((reader) => [reader.userId, reader.name]));
  return `Only ${formatNames([...access.roles.map((role) => role.name), ...readers.values()])}`;
}
