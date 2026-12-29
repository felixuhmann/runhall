import type { LinkTarget, WorkLink } from "@company/shared";

export const LINKED_ALREADY =
  "It links to this address already, with another title. Take that link away first.";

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
