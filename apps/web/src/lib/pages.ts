import type { Page, PageAccessInput, PageListItem } from "@company/shared";

/** The home page has the ID of its workspace. */
export const pagePath = (workspaceId: string, pageId: string) =>
  `/w/${workspaceId}/brain/${pageId}`;

/** What a page is called until someone names it. */
export const NEW_PAGE_TITLE = "Untitled";

/** Who can read a page, the way a request says it. */
export const accessInput = (access: Page["access"]): PageAccessInput =>
  access.kind === "selected"
    ? {
        kind: "selected",
        readerIds: access.readers.map(({ userId }) => userId),
        roleIds: access.roles.map(({ id }) => id),
      }
    : access;

export interface PageNode extends PageListItem {
  children: Array<PageNode>;
}

/**
 * Home first, then by title. The pages below Home stand beside it at the top level, and so does a
 * page whose parent is not listed.
 */
export function pageTree(pages: Array<PageListItem>, homeId: string): Array<PageNode> {
  const nodes = pages
    .toSorted(
      (a, b) =>
        Number(b.id === homeId) - Number(a.id === homeId) ||
        a.title.localeCompare(b.title, undefined, { numeric: true }),
    )
    .map((page): PageNode => ({ ...page, children: [] }));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const top: Array<PageNode> = [];
  for (const node of nodes) {
    const parent = node.parentId === homeId ? undefined : byId.get(node.parentId ?? "");
    (parent?.children ?? top).push(node);
  }
  return top;
}

/** The listed pages above this one, topmost first. */
export function pagesAbove(pages: Array<PageListItem>, parentId: string | null) {
  const above: Array<PageListItem> = [];
  let next = pages.find(({ id }) => id === parentId);
  while (next) {
    above.unshift(next);
    const { parentId: upper } = next;
    next = pages.find(({ id }) => id === upper);
  }
  return above;
}

const pageLink = /^page:([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/iu;

/** The page a Markdown address points to, or undefined for any other address. */
export const linkedPageId = (address: string) => pageLink.exec(address)?.[1]?.toLowerCase();

/** An address a page may link to. Any other shows as plain words. */
export const isOutside = (address: string) => /^(?:https?:\/\/|mailto:)/iu.test(address);

/** Markdown for a link to a page. Punctuation in the words loses its Markdown meaning. */
export const linkToPage = (pageId: string, words: string) =>
  `[${words.replaceAll(/[!-/:-@[-`{-~]/gu, String.raw`\$&`)}](page:${pageId})`;

/** Completes an address someone typed without its beginning. Undefined when it is no address. */
export function addressFrom(text: string): string | undefined {
  const typed = text.trim();
  if (isOutside(typed)) {
    return typed;
  }
  if (/^[^\s@/]+@[^\s@/]+\.[a-z]{2,}$/iu.test(typed)) {
    return `mailto:${typed}`;
  }
  return /^[^\s/:@]+\.[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?$/iu.test(typed)
    ? `https://${typed}`
    : undefined;
}
