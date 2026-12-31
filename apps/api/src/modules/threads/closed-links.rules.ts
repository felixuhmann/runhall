import { isQuickToRender } from "@company/shared";
import type { Nodes } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

/** Where this installation is, the workspace that the text is in, and what leads where. */
interface Here {
  baseUrl: string;
  workspaceId: string;
  /** Whether everyone who will read the text can open this page or routine. */
  isOpen: (id: string) => boolean;
  /** Whether this is the ID of a page, a thread or a routine here. */
  isHere: (id: string) => boolean;
}

const UUID = String.raw`[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}`;
const ids = new RegExp(UUID, "giu");

/**
 * Says of an address or a text whether anything in it leads into this installation, other than to
 * an issue, a project, a company, a contact, a deal, their lists, or an open page or routine. It looks
 * for the ID of a page, thread or routine, for the host, and for paths that only exist here.
 */
function closedBy({ baseUrl, workspaceId, isOpen, isHere }: Here) {
  const { hostname, port } = new URL(baseUrl);
  const host =
    hostname.replaceAll(/[.[\]]/gu, String.raw`\$&`) + (port ? `:${port}` : "(?::(?:80|443))?");
  const addresses = new RegExp(
    [
      `(?:page|routine):(?<named>${UUID})`,
      `(?:${[
        String.raw`//${host}(?![\w-]|\.\w|:\d)`,
        String.raw`(?<![\w.-])${host}(?=[/?#])`,
        String.raw`(?<![\w-])(?=/?(?:w|join|api/workspaces)/${UUID})`,
      ].join(
        "|",
      )})(?:/?w/(?<workspace>${UUID})/(?:issues/\\d+|projects(?:/objectives)?(?:/${UUID}(?:/(?:issues|updates))?)?|sales(?:/follow-ups|/(?:companies|contacts|deals)(?:/${UUID})?)?|(?:brain|agents/routines)/(?<opened>${UUID}))(?!/?[\\da-z%-]))?`,
    ].join("|"),
    "giu",
  );
  return (value: string) =>
    Array.from(value.matchAll(ids)).some(([found]) => {
      const id = found.toLowerCase();
      return isHere(id) && !isOpen(id);
    }) ||
    Array.from(value.matchAll(addresses)).some(({ groups: { named, workspace, opened } = {} }) => {
      const id = named ?? opened;
      return (
        (!named && workspace?.toLowerCase() !== workspaceId) ||
        (id !== undefined && !isOpen(id.toLowerCase()))
      );
    });
}

const parser = unified().use(remarkParse).use(remarkGfm).freeze();

const GAP: Nodes = { type: "break" };
/** The words of a link do not run into the text around it. */
function childrenOf(node: Nodes): Array<Nodes> {
  if (!("children" in node)) {
    return [];
  }
  return node.type === "link" || node.type === "linkReference"
    ? [GAP, ...node.children, GAP]
    : node.children;
}
const within = (node: Nodes): Array<Nodes> => [node, ...childrenOf(node).flatMap(within)];

const LEAVES = new Set(["paragraph", "heading", "tableRow", "footnoteDefinition"]);
/** The smallest blocks of a text, in its order. */
const leavesOf = (node: Nodes): Array<Nodes> =>
  "children" in node && !LEAVES.has(node.type) ? node.children.flatMap(leavesOf) : [node];

/** Where a link leads from a page here. What does not begin with a slash is a file somewhere. */
function targetOf(url: string, baseUrl: string) {
  const base = /^[/\\]/u.test(url) ? baseUrl : undefined;
  return URL.canParse(url, base) ? new URL(url, base).href : url;
}

/** Everything that is written in some nodes: their text in one piece, and each value alone. */
function valuesOf(nodes: Array<Nodes>, baseUrl: string): Array<string> {
  const read = nodes.map((node) => {
    if ("value" in node) {
      return node.value;
    }
    return node.type === "tableCell" || node.type === "break" ? " " : "";
  });
  const values = nodes.flatMap(({ type: _, ...node }) =>
    Object.entries(node).flatMap(([key, value]: [string, unknown]) =>
      typeof value === "string" ? [key === "url" ? targetOf(value, baseUrl) : value] : [],
    ),
  );
  return [read.join(""), ...values].map((value) =>
    value.replaceAll(/%[0-7][\da-f]/giu, decodeURIComponent),
  );
}

const REMOVED = "(link removed)";
const TOO_COMPLEX = "(This message was left out, because its links could not be checked.)";

/**
 * Takes every closed link out of a text, with its words, which are often the title of the page. If
 * something closed is left in a block, the whole block goes, because a title may stand beside it.
 */
export function withoutClosedLinks(written: string, here: Here): { text: string; removed: number } {
  // The parser counts without it.
  const text = written.replace(/^\u{FEFF}/u, "");
  const isClosed = closedBy(here);
  if (!isQuickToRender(text)) {
    return isClosed(text) ? { text: TOO_COMPLEX, removed: 1 } : { text, removed: 0 };
  }
  const holdsClosed = (nodes: Array<Nodes>) => valuesOf(nodes, here.baseUrl).some(isClosed);
  const root = parser.parse(text);
  const labels = new Set(
    within(root).flatMap((node) =>
      node.type === "definition" && holdsClosed([node]) ? [node.identifier] : [],
    ),
  );
  /** The parser keeps only the words of a link in the description of an image. */
  const isClosedInside = ({ type, position }: Nodes) => {
    const source = text.slice(position?.start.offset, position?.end.offset);
    return (
      (type === "image" || type === "imageReference") &&
      (isClosed(source) ||
        (labels.size > 0 && source.replace(/\]\[[^[\]]*\]$/u, "").includes("[", 2)))
    );
  };
  const isClosedLink = (node: Nodes) =>
    ("url" in node && isClosed(targetOf(node.url, here.baseUrl))) ||
    ("referenceType" in node && labels.has(node.identifier)) ||
    isClosedInside(node);
  const cuts = leavesOf(root).flatMap((leaf) => {
    const links: Array<Nodes> = [];
    const left = (node: Nodes): Array<Nodes> => {
      // The parser does not say where it found some addresses.
      if (node.position && isClosedLink(node)) {
        links.push(node);
        return [];
      }
      return [node, ...childrenOf(node).flatMap(left)];
    };
    return holdsClosed(left(leaf)) ? [leaf] : links;
  });
  let result = "";
  let at = 0;
  let removed = 0;
  for (const { type, position } of cuts) {
    const isShown = type !== "definition";
    result += text.slice(at, position?.start.offset) + (isShown ? REMOVED : "");
    at = position?.end.offset ?? text.length;
    removed += isShown ? 1 : 0;
  }
  return { text: result + text.slice(at), removed };
}

/** The IDs in a text, of pages, threads, routines and anything else. */
export function idsIn(text: string, baseUrl: string): Array<string> {
  const values = isQuickToRender(text)
    ? leavesOf(parser.parse(text)).flatMap((leaf) => valuesOf(within(leaf), baseUrl))
    : [];
  return [text, ...values].flatMap((value) =>
    Array.from(value.matchAll(ids), ([id]) => id.toLowerCase()),
  );
}
