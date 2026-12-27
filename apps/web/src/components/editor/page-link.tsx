import { NodeViewWrapper } from "@tiptap/react";
import type { NodeViewProps } from "@tiptap/react";
import { PageTitle } from "@/components/page-title";
import { useShell } from "@/hooks/use-shell";
import { attributesOf } from "./schema.ts";

/** A link to a page in the text, with the title the page has now. */
export function PageLinkView({ node }: NodeViewProps) {
  const { workspace } = useShell();
  const { pageId = "" } = attributesOf(node);
  return (
    <NodeViewWrapper as="span">
      <a data-page={pageId} href={`page:${pageId}`}>
        <PageTitle workspaceId={workspace.id} pageId={pageId} />
      </a>
    </NodeViewWrapper>
  );
}
