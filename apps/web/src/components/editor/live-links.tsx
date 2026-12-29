import { NodeViewWrapper } from "@tiptap/react";
import type { NodeViewProps } from "@tiptap/react";
import { LiveName } from "@/components/live-name";
import { addressOf } from "@/lib/live-links";
import { targetIn } from "./schema.ts";

/** A link in the text that shows what its target is called now. */
export function LiveLinkView({ node }: NodeViewProps) {
  const target = targetIn(node);
  return (
    <NodeViewWrapper as="span">
      {target ? (
        <a data-live="" href={addressOf(target)}>
          <LiveName target={target} />
        </a>
      ) : null}
    </NodeViewWrapper>
  );
}
