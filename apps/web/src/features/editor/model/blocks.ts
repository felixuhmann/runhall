import type { EditorState, Transaction } from "@tiptap/pm/state";

/**
 * Moves the block at the caret past its neighbour. A list item moves within its list. Null at the end
 * of the way.
 */
export function withMovedBlock(state: EditorState, step: 1 | -1): Transaction | null {
  const { $from } = state.selection;
  let depth = Math.min(1, $from.depth);
  for (let inner = $from.depth; inner > 1; inner -= 1) {
    if ($from.node(inner).type.name.endsWith("Item")) {
      depth = inner;
      break;
    }
  }
  const parent = $from.node(Math.max(0, depth - 1));
  const index = $from.index(Math.max(0, depth - 1));
  const [node, neighbour] = [parent.maybeChild(index), parent.maybeChild(index + step)];
  if (!node || !neighbour) {
    return null;
  }
  const start = depth === 0 ? $from.pos : $from.before(depth);
  const end = start + node.nodeSize;
  // The neighbour changes sides, so the caret stays where it is in its block.
  return step === 1
    ? state.tr.delete(end, end + neighbour.nodeSize).insert(start, neighbour)
    : state.tr.insert(end, neighbour).delete(start - neighbour.nodeSize, start);
}
