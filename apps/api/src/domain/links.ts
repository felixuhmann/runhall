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

const REST = String.raw`[^\s<>"'\x60)\]|]`;
/** What can lead somewhere here, whatever stands around it, also the name of a host. */
const addresses = new RegExp(`page:${UUID}|/(?:w|join|api/workspaces)/${UUID}${REST}*`, "giu");
const ids = new RegExp(UUID, "giu");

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

/** What goes as a whole when a closed address is left in it, because its title may stand beside it. */
const BLOCKS = new Set(["paragraph", "heading", "tableRow", "code", "inlineCode"]);

const REMOVED = "(link removed)";
const TOO_COMPLEX = "(This message was left out, because its links could not be checked.)";

/** The parser does not say where it found some addresses. They are left in the text, so a block goes. */
const rangeOf = ({ type, position }: Nodes) =>
  position?.start.offset !== undefined && position.end.offset !== undefined
    ? [
        {
          start: position.start.offset,
          end: position.end.offset,
          isShown: type !== "definition",
        },
      ]
    : [];
const isAt = (index: number, { start, end }: { start: number; end: number }) =>
  start <= index && index < end;

/**
 * Takes every link into this installation out of a text, with its words, unless it leads to an
 * issue or to a page that `isOpen` lets through. The words are often the title of the page. An
 * address that is no link, or the ID alone of something that `isHere`, takes the block around it
 * along.
 */
export function withoutClosedLinks(
  written: string,
  here: Here,
  isOpen: (id: string) => boolean,
  isHere: (id: string) => boolean,
): { text: string; removed: number } {
  // The parser counts without it.
  const text = written.replace(/^\u{FEFF}/u, "");
  const isClosed = (address: string) => {
    const page = pageAt(address, here);
    return page === null || (page !== undefined && !isOpen(page));
  };
  const closed = [
    ...Array.from(text.matchAll(addresses)).filter(([address]) =>
      isClosed(address.replace(/[.,;:!?*_~]+$/u, "")),
    ),
    ...Array.from(text.matchAll(ids)).filter(([found]) => {
      const id = found.toLowerCase();
      return isHere(id) && !isOpen(id);
    }),
  ];
  if (!isQuickToRender(text)) {
    return closed.length > 0 ? { text: TOO_COMPLEX, removed: 1 } : { text, removed: 0 };
  }
  const nodes = nodesOf(text);
  const definitions = new Set(
    nodes.flatMap((node) =>
      node.type === "definition" && isClosed(node.url) ? [node.identifier] : [],
    ),
  );
  const cuts = nodes
    .filter((node) =>
      node.type === "link" || node.type === "image" || node.type === "definition"
        ? isClosed(node.url)
        : (node.type === "linkReference" || node.type === "imageReference") &&
          definitions.has(node.identifier),
    )
    .flatMap(rangeOf);
  // Each level of the text comes after the one around it. The first is the text and what is right in it.
  const [root] = nodes;
  const outer = root && "children" in root ? root.children.length : 0;
  const blocks = nodes
    .filter(({ type }, index) => index <= outer || BLOCKS.has(type))
    .flatMap(rangeOf);
  for (const { index } of closed) {
    if (!cuts.some((cut) => isAt(index, cut))) {
      cuts.push(...blocks.filter((block) => isAt(index, block)).slice(-1));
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

/** The IDs in a text, of pages, threads and anything else. */
export const idsIn = (text: string): Array<string> =>
  Array.from(text.matchAll(ids), ([id]) => id.toLowerCase());
