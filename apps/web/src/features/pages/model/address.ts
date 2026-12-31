/** The home page has the ID of its workspace. */
export const pagePath = (workspaceId: string, pageId: string) =>
  `/w/${workspaceId}/brain/${pageId}`;

/** What a page is called until someone names it. */
export const NEW_PAGE_TITLE = "Untitled";

const pageLink = /^page:([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/iu;

/** The page a Markdown address points to, or undefined for any other address. */
export const linkedPageId = (address: string) => pageLink.exec(address)?.[1]?.toLowerCase();

export type Here = Pick<Location, "origin" | "pathname">;
/** What names something in its address below `area`, when that is all of the text and in this workspace. */
export function addressIn(area: string, text: string, here: Here): string {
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
