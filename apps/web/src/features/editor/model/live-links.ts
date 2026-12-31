import { salesKind } from "@company/shared";
import type { SalesKind } from "@company/shared";
import { customerPath } from "@/features/customers/model/address";
import { manyCustomers } from "@/features/customers/model/names";
import { issuePath, linkedIssue, pastedIssue } from "@/features/issues/model/address";
import { addressIn, linkedPageId, pagePath, pastedPage } from "@/features/pages/model/address";
import type { Here } from "@/features/pages/model/address";

/** Where a link leads that shows what its target is called now, as `<page:ID>` or `<deal:ID>` does. */
export type LiveTarget =
  | { kind: "page"; id: string }
  | { kind: "issue"; number: number }
  | { kind: SalesKind; id: string };

const salesLink = /^(company|contact|deal):([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/iu;

/** What a Markdown address points to here, or undefined for any other address. */
export function targetOf(address: string): LiveTarget | undefined {
  const pageId = linkedPageId(address);
  if (pageId) {
    return { kind: "page", id: pageId };
  }
  const number = linkedIssue(address);
  if (number !== undefined) {
    return { kind: "issue", number };
  }
  const [, kind, id] = salesLink.exec(address.toLowerCase()) ?? [];
  const { data: sales } = salesKind.safeParse(kind);
  return sales && id ? { kind: sales, id } : undefined;
}

/** What the text leads to when all of it is an address in the workspace that is open. */
export function pastedTarget(text: string, here: Here): LiveTarget | undefined {
  const pageId = pastedPage(text, here);
  if (pageId) {
    return { kind: "page", id: pageId };
  }
  const number = pastedIssue(text, here);
  if (number !== undefined) {
    return { kind: "issue", number };
  }
  return salesKind.options
    .map((kind) => targetOf(`${kind}:${addressIn(`sales/${manyCustomers[kind]}`, text, here)}`))
    .find(Boolean);
}

export const addressOf = (target: LiveTarget) =>
  target.kind === "issue" ? `issue:${target.number}` : `${target.kind}:${target.id}`;

export function pathOf(workspaceId: string, target: LiveTarget): string {
  switch (target.kind) {
    case "page":
      return pagePath(workspaceId, target.id);
    case "issue":
      return issuePath(workspaceId, target.number, { view: "all" });
    default:
      return customerPath(workspaceId, target);
  }
}
