const isElement = (part: EventTarget): part is Element => "closest" in part;
const isNode = (part: EventTarget): part is Node => "parentElement" in part;

/** The element around an event or a place in the text. */
export function elementAt(part: EventTarget | null): Element | null {
  if (!part || isElement(part)) {
    return part;
  }
  return isNode(part) ? part.parentElement : null;
}

/** The part of the screen that scrolls the page. */
export function scrollerOf(element: HTMLElement | null): HTMLElement | null {
  let next = element?.parentElement ?? null;
  while (next && getComputedStyle(next).overflowY !== "auto") {
    next = next.parentElement;
  }
  return next;
}
