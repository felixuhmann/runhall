import type { RequestContent, Workspace } from "@company/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { reachOf } from "@/features/chat/model/work-text";
import { Markdown } from "@/features/editor/parts/markdown";
import { Whole } from "@/features/requests/parts/whole";

/** It opens as people will read it. As text, it also shows what formatting hides, such as addresses. */
export function NewPage({
  content: { title, body, parent, readers },
  workspace,
}: {
  content: Extract<RequestContent, { kind: "page" }>;
  workspace: Pick<Workspace, "id" | "name">;
}) {
  const [isText, setIsText] = useState(false);
  return (
    <div className="grid gap-3">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 wrap-anywhere">
        <dt className="text-muted-foreground">New page</dt>
        <dd className="font-medium">{title}</dd>
        <dt className="text-muted-foreground">Place</dt>
        <dd>{parent === null ? "At the top" : `Below ${parent}`}</dd>
        <dt className="text-muted-foreground">Readers</dt>
        <dd>{reachOf(readers, workspace.name)}</dd>
      </dl>
      {body ? (
        <div className="grid gap-2 rounded-lg border px-3 py-2">
          <Button
            variant="ghost"
            size="xs"
            className="justify-self-end"
            aria-pressed={isText}
            onClick={() => {
              setIsText(!isText);
            }}
          >
            Show as text
          </Button>
          <Whole label="Text of the page" text={body}>
            {isText ? undefined : <Markdown workspaceId={workspace.id} text={body} />}
          </Whole>
        </div>
      ) : (
        <p className="text-muted-foreground">The page is empty.</p>
      )}
    </div>
  );
}
