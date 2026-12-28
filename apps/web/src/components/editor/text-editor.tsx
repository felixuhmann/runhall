import { getSchema } from "@tiptap/core";
import type { AnyExtension } from "@tiptap/core";
import { Placeholder, Selection } from "@tiptap/extensions";
import { ReactNodeViewRenderer, useEditor } from "@tiptap/react";
import { useImperativeHandle, useRef } from "react";
import type { Ref } from "react";
import { useNavigate } from "react-router";
import { isOutside, linkedPageId, pagePath } from "@/lib/pages";
import { useShell } from "@/hooks/use-shell";
import { readMarkdown, writeMarkdown } from "./markdown.ts";
import { PageLinkView } from "./page-link.tsx";
import { Paste } from "./paste.ts";
import { PageLink, schemaExtensions } from "./schema.ts";
import { Tables } from "./tables.ts";
import { elementAt } from "./view.ts";

const shared = [
  ...schemaExtensions.map((extension) =>
    extension === PageLink
      ? PageLink.extend({
          // Its clicks go to the handlers of the text, like those on any other link.
          addNodeView: () =>
            ReactNodeViewRenderer(PageLinkView, { as: "span", stopEvent: () => false }),
        })
      : extension,
  ),
  Tables,
  Paste,
  Selection.configure({ className: "kept-selection" }),
  Placeholder.configure({
    showOnlyCurrent: false,
    placeholder: ({ editor, node, hasAnchor }) => {
      if (node.type.name === "heading") {
        return `Heading ${node.attrs.level}`;
      }
      if (node.type.name !== "paragraph" || !hasAnchor) {
        return "";
      }
      return editor.isEmpty ? "Press / for commands, or just start writing…" : "Press / for blocks";
    },
  }),
];

const schema = getSchema(schemaExtensions);
/** Whether the editor can show this Markdown. Otherwise it is edited as plain text. */
export const canFormat = (body: string) => readMarkdown(schema, body) !== null;

export interface TextHandle {
  read: () => string;
  /** Where the caret is, or null while someone writes elsewhere. */
  caret: () => number | null;
  focus: (caret: number) => void;
}

/** An editor for Markdown, whatever stands around it. `extensions` must stay the same. */
export function useTextEditor({
  ref,
  start,
  extensions,
  onEdit,
}: {
  ref: Ref<TextHandle>;
  /** The Markdown to begin with, which `readMarkdown` accepts. */
  start: string;
  extensions: Array<AnyExtension>;
  onEdit: () => void;
}) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const wasReading = useRef(false);
  const source = useRef<ReturnType<typeof readMarkdown>>(null);

  const openLink = (href: string) => {
    const target = linkedPageId(href);
    if (target) {
      void navigate(pagePath(workspace.id, target));
    } else if (isOutside(href)) {
      window.open(href, "_blank", "noopener,noreferrer");
    }
  };

  const editor = useEditor({
    extensions: [...shared, ...extensions],
    // Its nodes must be the ones the editor shows, so that saving recognizes those nobody touched.
    onBeforeCreate: ({ editor: created }) => {
      source.current = readMarkdown(created.schema, start);
      Object.assign(created.options, { content: source.current?.doc });
    },
    editorProps: {
      attributes: {
        "aria-label": "Text",
        "aria-multiline": "true",
        class: "typeset wrap-anywhere",
      },
      handleDOMEvents: {
        // Someone who reads follows a link with a click. Someone who writes puts the caret there.
        mousedown: (view, event) => {
          const anchor = elementAt(event.target)?.closest("a");
          // Its words cannot be edited, so there is nowhere to put the caret.
          const isWhole = anchor?.dataset.page !== undefined;
          wasReading.current =
            Boolean(anchor) && (isWhole || !view.hasFocus() || event.metaKey || event.ctrlKey);
          if (wasReading.current) {
            event.preventDefault();
          }
          return wasReading.current;
        },
        click: (_, event) => {
          const link = elementAt(event.target)?.closest("a");
          if (link) {
            event.preventDefault();
            if (wasReading.current) {
              openLink(link.getAttribute("href") ?? "");
            }
          }
          return Boolean(link);
        },
      },
    },
    onUpdate: onEdit,
  });
  useImperativeHandle(
    ref,
    () => ({
      read: () => (source.current ? writeMarkdown(source.current, editor.state.doc) : start),
      caret: () => (editor.view.hasFocus() ? editor.state.selection.head : null),
      focus: (caret) => {
        editor.commands.focus(Math.min(caret, editor.state.doc.content.size));
        // The command waits for the next frame, and someone who types on would lose a letter.
        editor.view.focus();
      },
    }),
    [editor, start],
  );

  /** Follows the link or the image where someone writes. Returns whether there is one. */
  const openLinkAtCaret = () => {
    const href: unknown = editor.getAttributes("link").href ?? editor.getAttributes("image").src;
    if (typeof href !== "string" || !editor.view.hasFocus()) {
      return false;
    }
    openLink(href);
    return true;
  };

  return { editor, openLink, openLinkAtCaret };
}
