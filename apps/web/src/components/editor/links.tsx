import type { Editor } from "@tiptap/core";
import { getMarkRange } from "@tiptap/core";
import { useQuery } from "@tanstack/react-query";
import { Copy, ExternalLink, FileText, Globe, Link2Off, Pencil } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { IssueName } from "@/components/issues/issue-name";
import { useShell } from "@/hooks/use-shell";
import { issuePath, linkedIssue } from "@/lib/issues";
import { addressFrom, isOutside, linkedPageId, pagePath } from "@/lib/pages";
import { pagesQuery } from "@/lib/queries";
import type { TextSession } from "./commands.ts";
import { attributesOf, pageLink } from "./schema.ts";
import { elementAt } from "./view.ts";

/** Links the selection, or the whole link at the caret. Without either it adds the words itself. */
function setLink(editor: Editor, href: string) {
  const chain = editor.chain().focus().extendMarkRange("link");
  if (editor.state.selection.empty && !editor.isActive("link")) {
    const pageId = linkedPageId(href);
    const address = [
      { type: "text", text: href, marks: [{ type: "link", attrs: { href } }] },
      { type: "text", text: " " },
    ];
    chain.insertContent(pageId ? pageLink(pageId) : address).run();
  } else {
    chain.setLink({ href }).run();
  }
}

export function LinkDialog({
  session: { editor },
  except,
  onClose,
}: {
  session: TextSession;
  /** The page being written, which needs no link to itself. */
  except?: string;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const { data: pages = [] } = useQuery(pagesQuery(workspace.id));
  const current: unknown = editor.getAttributes("link").href;
  const [text, setText] = useState(() =>
    typeof current === "string" && isOutside(current) ? current : "",
  );
  const address = addressFrom(text);
  const matches = pages.filter(
    ({ id, title }) => id !== except && title.toLowerCase().includes(text.trim().toLowerCase()),
  );
  const link = (href: string) => {
    onClose();
    setLink(editor, href);
  };
  return (
    <CommandDialog
      open
      onOpenChange={onClose}
      title="Link"
      description="Find a page, or enter a web address."
    >
      <Command shouldFilter={false} label="Link">
        <CommandInput
          value={text}
          onValueChange={setText}
          placeholder="Find a page, or enter a web address…"
        />
        <CommandList>
          <CommandEmpty>No page has this title.</CommandEmpty>
          {address ? (
            <CommandGroup heading="Web address">
              <CommandItem
                value="address"
                onSelect={() => {
                  link(address);
                }}
              >
                <Globe aria-hidden />
                <span className="truncate">{address}</span>
              </CommandItem>
            </CommandGroup>
          ) : null}
          {matches.length > 0 ? (
            <CommandGroup heading="Pages">
              {matches.map(({ id, title }) => (
                <CommandItem
                  key={id}
                  value={id}
                  onSelect={() => {
                    link(`page:${id}`);
                  }}
                >
                  <FileText aria-hidden />
                  <span className="truncate">{title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {current ? (
            <CommandGroup heading="This link">
              <CommandItem
                value="remove"
                onSelect={() => {
                  onClose();
                  editor.chain().focus().extendMarkRange("link").unsetLink().run();
                }}
              >
                <Link2Off aria-hidden />
                Remove link
              </CommandItem>
            </CommandGroup>
          ) : null}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}

interface Place {
  href: string;
  from: number;
  to: number;
  box: DOMRect;
}

function linkAt({ state, schema, view }: Editor, position: number): Place | null {
  const $position = state.doc.resolve(position);
  const range = getMarkRange($position, schema.mark("link").type);
  const mark =
    range && state.doc.nodeAt(range.from)?.marks.find(({ type }) => type.name === "link");
  if (!mark) {
    return null;
  }
  const { node } = view.domAtPos(range.from + 1);
  const anchor = elementAt(node)?.closest("a");
  const { href = "" } = attributesOf(mark);
  return anchor ? { ...range, href, box: anchor.getBoundingClientRect() } : null;
}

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
  const { data: pages = [] } = useQuery(pagesQuery(workspace.id));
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
  const pageId = linkedPageId(href);
  const number = linkedIssue(href);
  const path = pageId
    ? pagePath(workspace.id, pageId)
    : number === undefined
      ? null
      : issuePath(workspace.id, number, { view: "all" });
  const name = pageId
    ? (pages.find(({ id }) => id === pageId)?.title ?? "A page you cannot open")
    : href.replace(/^(?:https?:\/\/|mailto:)/iu, "");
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
      <span className="mr-1 truncate" title={number === undefined ? name : undefined}>
        {number === undefined ? name : <IssueName number={number} />}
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
          const address = path ? location.origin + path : href;
          void navigator.clipboard.writeText(address).then(() => toast.success("Address copied."));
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
