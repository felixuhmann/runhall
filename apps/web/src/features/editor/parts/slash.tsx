import { PluginKey } from "@tiptap/pm/state";
import { Suggestion } from "@tiptap/suggestion";
import type { SuggestionProps } from "@tiptap/suggestion";
import { cn } from "cn";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { EditorCommand, TextSession } from "./command.ts";
import { blocksFor } from "./commands.ts";

const key = new PluginKey("slash");
const [WIDTH, HEIGHT, GAP] = [288, 320, 6];

/** The blocks someone can add, listed while they type `/` and part of a name. */
// oxlint-disable-next-line max-lines-per-function -- the keys reach the menu through the editor.
export function SlashMenu<On extends TextSession>({
  session,
  commands,
}: {
  session: On;
  commands: ReadonlyArray<EditorCommand<On>>;
}) {
  const { editor } = session;
  const [menu, setMenu] = useState<SuggestionProps<EditorCommand<On>, EditorCommand<On>> | null>(
    null,
  );
  const [active, setActive] = useState(0);
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const choose = useEffectEvent((command: EditorCommand<On>) => {
    command.run(session);
  });
  const press = useEffectEvent((key: string) => {
    const count = menu?.items.length ?? 0;
    const item = menu?.items[active];
    if (!menu || !item) {
      return false;
    }
    if (key === "ArrowDown" || key === "ArrowUp") {
      setActive((active + (key === "ArrowDown" ? 1 : count - 1)) % count);
      return true;
    }
    if (key === "Enter" || key === "Tab") {
      menu.command(item);
      return true;
    }
    return false;
  });

  useEffect(() => {
    if (editor.isDestroyed) {
      return;
    }
    const show = (props: SuggestionProps<EditorCommand<On>, EditorCommand<On>>) => {
      setMenu(props);
      setActive(0);
    };
    const plugin = Suggestion<EditorCommand<On>, EditorCommand<On>>({
      editor,
      pluginKey: key,
      char: "/",
      allow: ({ state }) => {
        const { parent } = state.selection.$from;
        return !parent.type.spec.code && !editor.isActive("table") && !editor.isActive("code");
      },
      items: ({ query }) => blocksFor(query, commands),
      command: ({ range, props }) => {
        editor.chain().focus().deleteRange(range).run();
        choose(props);
      },
      render: () => ({
        onStart: show,
        onUpdate: show,
        onExit: () => {
          setMenu(null);
        },
        onKeyDown: ({ event }) => press(event.key),
      }),
    });
    // Before the others, so that Enter picks a block instead of starting a line.
    editor.registerPlugin(plugin, (added, others) => [added, ...others]);
    return () => {
      editor.unregisterPlugin(key);
    };
  }, [editor, commands]);

  const option = (index: number) => `${id}-${index}`;
  const isOpen = menu !== null;
  const selected = isOpen && menu.items.length > 0 ? option(active) : null;
  useEffect(() => {
    if (!selected || editor.isDestroyed) {
      return;
    }
    const { dom } = editor.view;
    dom.setAttribute("aria-controls", id);
    dom.setAttribute("aria-activedescendant", selected);
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
    return () => {
      dom.removeAttribute("aria-controls");
      dom.removeAttribute("aria-activedescendant");
    };
  }, [editor, id, selected]);

  const caret = menu?.clientRect?.();
  if (!menu || !caret) {
    return null;
  }
  const isAbove = caret.bottom + GAP + HEIGHT > window.innerHeight && caret.top > HEIGHT;
  return createPortal(
    // oxlint-disable-next-line jsx-a11y/interactive-supports-focus -- the text keeps the focus and handles the keys
    <div
      ref={list}
      id={id}
      role="listbox"
      aria-label="Insert"
      style={{
        left: Math.max(8, Math.min(caret.left, window.innerWidth - WIDTH - 8)),
        top: isAbove ? undefined : caret.bottom + GAP,
        bottom: isAbove ? window.innerHeight - caret.top + GAP : undefined,
      }}
      className="fixed z-50 max-h-80 w-72 overflow-y-auto rounded-lg bg-popover p-1 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10"
      onMouseDown={(event) => {
        event.preventDefault();
      }}
    >
      {menu.items.length === 0 ? (
        <p className="px-2 py-1.5 text-muted-foreground">No matching blocks</p>
      ) : null}
      {menu.items.map((item, index) => (
        <button
          key={item.id}
          type="button"
          id={option(index)}
          role="option"
          tabIndex={-1}
          aria-selected={index === active}
          className={cn(
            "flex w-full cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-left",
            index === active && "bg-accent text-accent-foreground",
          )}
          onMouseMove={() => {
            setActive(index);
          }}
          onClick={() => {
            menu.command(item);
          }}
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-md border text-muted-foreground">
            <item.icon aria-hidden className="size-4" />
          </span>
          <span className="grid min-w-0">
            <span className="truncate font-medium">{item.label}</span>
            <span className="truncate text-xs text-muted-foreground">{item.hint}</span>
          </span>
        </button>
      ))}
    </div>,
    document.body,
  );
}
