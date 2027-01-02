import type { LinkTarget, WorkLink } from "@company/shared";
import { z } from "zod";

/** How a call links a page or an address to a project or a company, and takes a link off. */
export const linkChanges = [
  z.object({ property: z.literal("page"), pageId: z.string() }),
  z.object({ property: z.literal("web"), url: z.string(), title: z.string() }),
  z.object({ property: z.literal("unlink"), id: z.string() }),
] as const;

/** Not everyone who sees a card can open a page that it names, so its title stays out. */
const said = (link: LinkTarget | WorkLink) =>
  link.kind === "page" ? `<page:${link.pageId}>` : `${link.title}, ${link.url}`;

/** What a card says about a link that comes or goes. `links` are those of now. */
export const linkFields = (
  part: { property: "link"; to: LinkTarget } | { property: "unlink"; id: string },
  links: Array<WorkLink>,
) =>
  part.property === "link"
    ? [{ name: part.to.kind === "page" ? "Page" : "Link", value: said(part.to) }]
    : links.flatMap((link) =>
        link.id === part.id ? [{ name: "No longer linked", value: said(link) }] : [],
      );
