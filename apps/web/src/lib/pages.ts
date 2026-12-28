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

/** Keeps the order of the list. A page whose parent is not in it stands at the top level. */
export function pageTree(pages: Array<PageListItem>): Array<PageNode> {
  const nodes = pages.map((page): PageNode => ({ ...page, children: [] }));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const top: Array<PageNode> = [];
  for (const node of nodes) {
    (byId.get(node.parentId ?? "")?.children ?? top).push(node);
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

/** Whether a page is another one or somewhere below it. */
export const isWithin = (pages: Array<PageListItem>, pageId: string, topId: string) =>
  pagesAbove(pages, pageId).some(({ id }) => id === topId);

/** Where a page goes: below `parentId`, behind `afterId` or in front of the others there. */
export interface PageMove {
  pageId: string;
  parentId: string | null;
  afterId: string | null;
}

/** Where a page is dropped on the row of another. `first` puts it in front of the pages inside. */
export type Side = "before" | "inside" | "first" | "after";

/** The pages with this parent. Home stays first whatever happens, so nothing is placed by it. */
const beside = (
  pages: Array<PageListItem>,
  homeId: string,
  parentId: string | null,
  except: string,
) => pages.filter((page) => page.parentId === parentId && page.id !== except && page.id !== homeId);

/** The last page below another one, or at the top level. */
export const lastBelow = (
  pages: Array<PageListItem>,
  homeId: string,
  parentId: string | null,
  except: string,
) => beside(pages, homeId, parentId, except).at(-1)?.id ?? null;

export function moveTo(
  pages: Array<PageListItem>,
  homeId: string,
  pageId: string,
  { targetId, side }: { targetId: string; side: Side },
): PageMove {
  if (side === "inside" || side === "first") {
    const afterId = side === "first" ? null : lastBelow(pages, homeId, targetId, pageId);
    return { pageId, parentId: targetId, afterId };
  }
  const parentId = pages.find(({ id }) => id === targetId)?.parentId ?? null;
  const row = beside(pages, homeId, parentId, pageId).map(({ id }) => id);
  const index = row.indexOf(targetId) - (side === "before" ? 1 : 0);
  return { pageId, parentId, afterId: row[index] ?? null };
}

/** The list as it will be after a move. */
export function withMoved(
  pages: Array<PageListItem>,
  homeId: string,
  { pageId, parentId, afterId }: PageMove,
): Array<PageListItem> {
  const page = pages.find(({ id }) => id === pageId);
  if (!page) {
    return pages;
  }
  const others = pages.filter(({ id }) => id !== pageId);
  const next = afterId ?? beside(others, homeId, parentId, pageId)[0]?.id;
  const index = others.findIndex(({ id }) => id === next);
  const at = index === -1 ? others.length : index + (afterId ? 1 : 0);
  return others.toSpliced(at, 0, { ...page, parentId });
}

const pageLink = /^page:([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/iu;

/** The page a Markdown address points to, or undefined for any other address. */
export const linkedPageId = (address: string) => pageLink.exec(address)?.[1]?.toLowerCase();

export type Here = Pick<Location, "origin" | "pathname">;
/** What names an issue or a page in its address, when that is all of the text and in this workspace. */
export function addressIn(area: "issues" | "brain", text: string, here: Here): string {
  const [workspace = ""] = /^\/w\/[^/]+/u.exec(here.pathname) ?? [];
  const [, address = ""] = /^([^\s?#]+?)\/?(?:[?#]\S*)?$/u.exec(text.trim()) ?? [];
  const start = `${here.origin}${workspace}/${area}/`;
  return address.startsWith(start) ? address.slice(start.length) : "";
}

/** The ID when the whole text is the address of a page in the workspace that is open. */
export const pastedPage = (text: string, here: Here) =>
  linkedPageId(`page:${addressIn("brain", text, here)}`);

/** An address a page may link to. Any other shows as plain words. */
export const isOutside = (address: string) => /^(?:https?:\/\/|mailto:)/iu.test(address);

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
