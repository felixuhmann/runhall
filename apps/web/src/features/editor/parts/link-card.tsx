import { Copy, ExternalLink, Link2Off, Pencil } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { elementAt } from "@/features/editor/model/dom";
import type { Place } from "@/features/editor/model/links";
import { linkAt } from "@/features/editor/model/links";
import { pathOf, targetOf } from "@/features/editor/model/live-links";
import { useShell } from "@/hooks/use-shell";
import type { TextSession } from "./commands.ts";
import { LiveName } from "./live-name.tsx";

const CLOSE_MS = 200;

/** Says where a link goes while the pointer or the caret is on it. */
export function LinkCard({
  session,
  onOpen,
}: {
  session: TextSession;
  onOpen: (href: string) => void;
}) {
  const { editor, open } = session;
  const { workspace } = useShell();
  const [place, setPlace] = useState<Place | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (editor.isDestroyed) {
      return;
    }
    const { dom } = editor.view;
    const closeSoon = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        setPlace(null);
      }, CLOSE_MS);
    };
    const hover = ({ target }: MouseEvent) => {
      const anchor = elementAt(target)?.closest("a");
      if (anchor && dom.contains(anchor)) {
        clearTimeout(timer.current);
        setPlace(linkAt(editor, editor.view.posAtDOM(anchor, 0)));
      }
    };
    const leave = ({ target }: MouseEvent) => {
      if (elementAt(target)?.closest("a")) {
        closeSoon();
      }
    };
    const follow = () => {
      const { empty, from } = editor.state.selection;
      clearTimeout(timer.current);
      setPlace(empty && editor.view.hasFocus() ? linkAt(editor, from) : null);
    };
    const close = () => {
      setPlace(null);
    };
    dom.addEventListener("mouseover", hover);
    dom.addEventListener("mouseout", leave);
    window.addEventListener("scroll", close, true);
    editor.on("selectionUpdate", follow);
    editor.on("blur", closeSoon);
    return () => {
      clearTimeout(timer.current);
      dom.removeEventListener("mouseover", hover);
      dom.removeEventListener("mouseout", leave);
      window.removeEventListener("scroll", close, true);
      editor.off("selectionUpdate", follow);
      editor.off("blur", closeSoon);
    };
  }, [editor]);

  if (!place) {
    return null;
  }
  const { href, from, to, box } = place;
  const target = targetOf(href);
  const address = href.replace(/^(?:https?:\/\/|mailto:)/iu, "");
  const select = () => editor.chain().focus().setTextSelection({ from, to });
  return createPortal(
    <div
      role="group"
      aria-label="Link"
      style={{
        left: Math.max(8, Math.min(box.left, window.innerWidth - 328)),
        top: Math.min(box.bottom + 6, window.innerHeight - 56),
      }}
      className="fixed z-40 flex max-w-80 items-center gap-0.5 rounded-lg bg-popover p-1 pl-2.5 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10"
      onMouseEnter={() => {
        clearTimeout(timer.current);
      }}
      onMouseLeave={() => {
        setPlace(null);
      }}
    >
      <span className="mr-1 truncate" title={target ? undefined : address}>
        {target ? <LiveName target={target} /> : address}
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Open link"
        title="Open link"
        onClick={() => {
          onOpen(href);
        }}
      >
        <ExternalLink aria-hidden />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Copy address"
        title="Copy address"
        onClick={() => {
          const copied = target ? location.origin + pathOf(workspace.id, target) : href;
          void navigator.clipboard.writeText(copied).then(() => toast.success("Address copied."));
        }}
      >
        <Copy aria-hidden />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Change link"
        title="Change link"
        onClick={() => {
          select().run();
          setPlace(null);
          open("link");
        }}
      >
        <Pencil aria-hidden />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Remove link"
        title="Remove link"
        onClick={() => {
          select().unsetLink().run();
          setPlace(null);
        }}
      >
        <Link2Off aria-hidden />
      </Button>
    </div>,
    document.body,
  );
}
