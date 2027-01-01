import type { Editor } from "@tiptap/core";
import { Copy, ExternalLink, Link2Off, Pencil } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { IconButton } from "@/components/common/icon-button";
import { elementAt } from "@/features/editor/model/dom";
import type { Place } from "@/features/editor/model/links";
import { linkAt } from "@/features/editor/model/links";
import { pathOf, targetOf } from "@/features/editor/model/live-links";
import { useShell } from "@/hooks/use-shell";
import type { TextSession } from "./command.ts";
import { LiveName } from "./live-name.tsx";

const CLOSE_MS = 200;

/** The link that the pointer or the caret is on. It goes a moment after the pointer has left it. */
function useLinkPlace(editor: Editor) {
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

  return {
    place,
    /** For a pointer that went on to the card. */
    stay: () => {
      clearTimeout(timer.current);
    },
    close: () => {
      setPlace(null);
    },
  };
}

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
  const { place, stay, close } = useLinkPlace(editor);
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
      onMouseEnter={stay}
      onMouseLeave={close}
    >
      <span className="mr-1 truncate" title={target ? undefined : address}>
        {target ? <LiveName target={target} /> : address}
      </span>
      <IconButton
        label="Open link"
        onClick={() => {
          onOpen(href);
        }}
      >
        <ExternalLink aria-hidden />
      </IconButton>
      <IconButton
        label="Copy address"
        onClick={() => {
          const copied = target ? location.origin + pathOf(workspace.id, target) : href;
          void navigator.clipboard.writeText(copied).then(() => toast.success("Address copied."));
        }}
      >
        <Copy aria-hidden />
      </IconButton>
      <IconButton
        label="Change link"
        onClick={() => {
          select().run();
          close();
          open("link");
        }}
      >
        <Pencil aria-hidden />
      </IconButton>
      <IconButton
        label="Remove link"
        onClick={() => {
          select().unsetLink().run();
          close();
        }}
      >
        <Link2Off aria-hidden />
      </IconButton>
    </div>,
    document.body,
  );
}
