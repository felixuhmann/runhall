import { isQuickToRender } from "@company/shared";
import type { Nodes } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

/** Where this installation is, and the workspace that the text is in. */
interface Here {
  baseUrl: string;
  workspaceId: string;
}

const UUID = String.raw`[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}`;
const pageAddress = new RegExp(`^page:(${UUID})$`, "iu");
const issuePath = new RegExp(String.raw`^/w/(${UUID})/issues/\d+/?$`, "iu");
const brainPath = new RegExp(`^/w/(${UUID})/brain/(${UUID})/?$`, "iu");

const decoded = (path: string) => {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};

/**
 * The page behind an address, or null when it leads anywhere else in this installation. Undefined
 * for an address outside, and for an issue, which everyone here can read.
 */
function pageAt(address: string, { baseUrl, workspaceId }: Here): string | null | undefined {
  if (/^page:/iu.test(address)) {
    return pageAddress.exec(address)?.[1]?.toLowerCase() ?? null;
  }
  if (!URL.canParse(address, baseUrl)) {
    return undefined;
  }
  const { host, pathname } = new URL(address, baseUrl);
  if (host !== new URL(baseUrl).host) {
    return undefined;
  }
  const path = decoded(pathname);
  const [, workspace, page] = brainPath.exec(path) ?? [];
  if (page) {
    return workspace?.toLowerCase() === workspaceId ? page.toLowerCase() : null;
  }
  if (issuePath.exec(path)?.[1]?.toLowerCase() === workspaceId) {
    return undefined;
  }
  // `report.csv` is a file somewhere, although it reads like an address here.
  const isHere = URL.canParse(address) || /^[/\\]/u.test(address);
  return isHere || /^\/(?:w|join|api)\//u.test(path) ? null : undefined;
}

/** Addresses of this installation that stand in a text without being a link. */
function bareAddresses(baseUrl: string) {
  const host = new URL(baseUrl).host.replaceAll(/[.[\]]/gu, String.raw`\$&`);
  const rest = String.raw`[^\s<>"'\x60)\]|]*`;
  return new RegExp(
    [
      String.raw`\bpage:${UUID}\b`,
      String.raw`(?:https?:)?//${host}(?![\w-]|\.\w)${rest}`,
      String.raw`(?<![\w.-])${host}/${rest}`,
      String.raw`(?<![\w.~%/-])/(?:w|join|api/workspaces)/${UUID}${rest}`,
    ].join("|"),
    "giu",
  );
}

const parser = unified().use(remarkParse).use(remarkGfm).freeze();

function nodesOf(text: string): Array<Nodes> {
  const nodes: Array<Nodes> = [parser.parse(text)];
  for (const node of nodes) {
    if ("children" in node) {
      nodes.push(...node.children);
    }
  }
  return nodes;
}

/**
 * Where a link begins that has its address at `address`, also inside code, where the parser sees
 * none. Returns `address` when it stands alone.
 */
function linkStart(text: string, address: number): number {
  const opened = text[address - 1] === "<" ? address - 1 : address;
  if (text.slice(opened - 2, opened) !== "](") {
    return address;
  }
  let depth = 0;
  for (let at = opened - 2; at >= 0 && text[at] !== "\n"; at -= 1) {
    depth += text[at] === "]" ? 1 : text[at] === "[" ? -1 : 0;
    if (depth === 0) {
      return at;
    }
  }
  return address;
}

const REMOVED = "(link removed)";
const TOO_COMPLEX = "(This message was left out, because its links could not be checked.)";

/**
 * Takes every link into this installation out of a text, with its words, unless it leads to an
 * issue or to a page that `isOpen` lets through. The words are often the title of the page.
 */
export function withoutClosedLinks(
  written: string,
  here: Here,
  isOpen: (pageId: string) => boolean,
): { text: string; removed: number } {
  // The parser counts without it.
  const text = written.replace(/^\u{FEFF}/u, "");
  const isClosed = (address: string) => {
    const page = pageAt(address, here);
    return page === null || (page !== undefined && !isOpen(page));
  };
  const cuts: Array<{ start: number; end: number; isShown: boolean }> = [];
  for (const { 0: found, index } of text.matchAll(bareAddresses(here.baseUrl))) {
    const address = found.replace(/[.,;:!?*_]+$/u, "");
    if (isClosed(address)) {
      const start = linkStart(text, index);
      const after = index + address.length;
      const closing = start < index ? text.slice(after, after + 300).search(/[)\n]/u) : -1;
      const end = text[after + closing] === ")" ? after + closing + 1 : after;
      cuts.push({ start, end, isShown: true });
    }
  }
  if (!isQuickToRender(text)) {
    return cuts.length > 0 ? { text: TOO_COMPLEX, removed: cuts.length } : { text, removed: 0 };
  }
  const nodes = nodesOf(text);
  const closed = new Map<string, boolean>();
  for (const node of nodes) {
    // The first definition of a name counts.
    if (node.type === "definition" && !closed.has(node.identifier)) {
      closed.set(node.identifier, isClosed(node.url));
    }
  }
  for (const node of nodes) {
    const isCut =
      node.type === "link" || node.type === "image" || node.type === "definition"
        ? isClosed(node.url)
        : (node.type === "linkReference" || node.type === "imageReference") &&
          closed.get(node.identifier);
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (isCut && start !== undefined && end !== undefined) {
      cuts.push({ start, end, isShown: node.type !== "definition" });
    }
  }
  let result = "";
  let at = 0;
  let removed = 0;
  // Of two that overlap, the wider one is first and covers the other.
  for (const { start, end, isShown } of cuts.toSorted(
    (a, b) => a.start - b.start || b.end - a.end,
  )) {
    if (start >= at) {
      result += text.slice(at, start) + (isShown ? REMOVED : "");
      removed += isShown ? 1 : 0;
    }
    at = Math.max(at, end);
  }
  return { text: result + text.slice(at), removed };
}

/** The pages that a text may link to, in any form. */
export const pagesNamedIn = (text: string): Array<string> =>
  Array.from(text.matchAll(new RegExp(UUID, "giu")), ([id]) => id.toLowerCase());
