import { salesKind } from "@company/shared";
import type { SalesKind } from "@company/shared";
import { z } from "zod";
import { customerPath } from "@/features/customers/model/address";
import { manyCustomers } from "@/features/customers/model/names";
import { issuePath, linkedIssue, pastedIssue } from "@/features/issues/model/address";
import { addressIn, linkedPageId, pagePath, pastedPage } from "@/features/pages/model/address";
import type { Here } from "@/features/pages/model/address";
import { routinePath } from "@/features/routines/model/routines";

/** Where a link leads that shows what its target is called now, as `<page:ID>` or `<deal:ID>` does. */
export type LiveTarget =
  | { kind: "page"; id: string }
  | { kind: "issue"; number: number }
  | { kind: SalesKind; id: string }
  | { kind: "routine"; id: string };

const kindsWithId = z.enum([...salesKind.options, "routine"]);
const idLink = /^(\w+):([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/u;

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
  const [, named, id] = idLink.exec(address.toLowerCase()) ?? [];
  const { data: kind } = kindsWithId.safeParse(named);
  return kind && id ? { kind, id } : undefined;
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
  const areas = {
    ...Object.fromEntries(salesKind.options.map((kind) => [kind, `sales/${manyCustomers[kind]}`])),
    routine: "agents/routines",
  };
  return Object.entries(areas)
    .map(([kind, area]) => targetOf(`${kind}:${addressIn(area, text, here)}`))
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
    case "routine":
      return routinePath(workspaceId, target.id);
    default:
      return customerPath(workspaceId, target);
  }
}
