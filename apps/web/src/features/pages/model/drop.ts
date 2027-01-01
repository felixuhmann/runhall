import type { Side } from "./tree.ts";

/**
 * Where a page goes that is dropped on a row. `at` is how far down the row, from 0 to 1. The edges put
 * it beside that page, and the middle puts it inside.
 */
export function sideAt(at: number, isOpen: boolean): Side {
  if (at < 0.25) {
    return "before";
  }
  if (at <= 0.75) {
    return "inside";
  }
  // Straight below an open row are the pages in it.
  return isOpen ? "first" : "after";
}
