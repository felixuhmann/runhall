import { PluginKey } from "@tiptap/pm/state";
import { Suggestion } from "@tiptap/suggestion";
import type { SuggestionProps } from "@tiptap/suggestion";
import { cn } from "cn";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { blockCommands, fitOf } from "./commands.ts";
import type { EditorCommand, Session } from "./commands.ts";

const key = new PluginKey("slash");
const [WIDTH, HEIGHT, GAP] = [288, 320, 6];

const matching = (query: string) =>
  blockCommands
    .filter((command) => fitOf(query, command) > 0)
    .toSorted((one, other) => fitOf(query, other) - fitOf(query, one));

/** The blocks someone can add, listed while they type `/` and part of a name. */
export function SlashMenu({ session }: { session: Session }) {
  const { editor } = session;
  const [menu, setMenu] = useState<SuggestionProps<EditorCommand, EditorCommand> | null>(null);
  const [active, setActive] = useState(0);
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const choose = useEffectEvent((command: EditorCommand) => {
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
    const show = (props: SuggestionProps<EditorCommand, EditorCommand>) => {
      setMenu(props);
      setActive(0);
    };
    const plugin = Suggestion<EditorCommand, EditorCommand>({
      editor,
      pluginKey: key,
      char: "/",
      allow: ({ state }) => {
        const { parent } = state.selection.$from;
        return !parent.type.spec.code && !editor.isActive("table") && !editor.isActive("code");
      },
      items: ({ query }) => matching(query),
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
  }, [editor]);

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
    <div
      ref={list}
      id={id}
      role="listbox"
      aria-label="Insert"
      style={{
        left: Math.max(8, Math.min(caret.left, window.innerWidth - WIDTH - 8)),
        ...(isAbove
          ? { bottom: window.innerHeight - caret.top + GAP }
          : { top: caret.bottom + GAP }),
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
