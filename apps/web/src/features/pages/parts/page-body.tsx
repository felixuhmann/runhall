import { Markdown } from "@/features/editor/parts/markdown";
import { useShell } from "@/hooks/use-shell";

export function PageBody({ text }: { text: string }) {
  const { workspace } = useShell();
  return text.trim() ? (
    <div className="page-text">
      <Markdown workspaceId={workspace.id} text={text} />
    </div>
  ) : (
    <p className="text-sm text-muted-foreground">This page is empty.</p>
  );
}
