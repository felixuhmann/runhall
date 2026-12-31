import { Markdown } from "@/features/editor/parts/markdown";
import { useShell } from "@/hooks/use-shell";

export function PageBody({ text }: { text: string }) {
  const { workspace } = useShell();
  return text.trim() ? (
    <Markdown isPage workspaceId={workspace.id} text={text} />
  ) : (
    <p className="text-sm text-muted-foreground">This page is empty.</p>
  );
}
