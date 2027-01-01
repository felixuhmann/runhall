import { keydownHandler } from "@tiptap/pm/keymap";
import { useEffect, useEffectEvent } from "react";
import type { RefObject } from "react";
import { elementAt } from "@/features/editor/model/dom";
import type { Session } from "./command.ts";
import { COMMANDS, allCommands } from "./commands.ts";

/** The keys of a page that someone writes. Those of the text itself belong to the editor. */
export function useEditorKeys({
  session,
  toolbar,
  openLinkAtCaret,
}: {
  session: Session;
  toolbar: RefObject<HTMLElement | null>;
  openLinkAtCaret: () => boolean;
}) {
  const { editor } = session;
  const press = useEffectEvent((event: KeyboardEvent) => {
    const target = elementAt(event.target);
    if (event.defaultPrevented || target?.closest("[role=dialog]")) {
      return;
    }
    const isWriting = target?.closest("input,textarea,select,[contenteditable=true]");
    if (event.key === "?" && !isWriting) {
      event.preventDefault();
      session.open("shortcuts");
      return;
    }
    // A second time, the browser searches the whole window.
    const isFinding = target?.closest("search") !== null;
    const bindings: Parameters<typeof keydownHandler>[0] = {
      "Mod-Shift-p": () => {
        session.open("commands");
        return true;
      },
      ...(editor.view.hasFocus() && {
        "Alt-Shift-ArrowUp": () => {
          COMMANDS.moveUp.run(session);
          return true;
        },
        "Alt-Shift-ArrowDown": () => {
          COMMANDS.moveDown.run(session);
          return true;
        },
      }),
      "Alt-Enter": openLinkAtCaret,
      "Alt-F10": () => {
        toolbar.current?.querySelector<HTMLElement>("button:enabled")?.focus();
        return true;
      },
    };
    for (const { keys, isGlobal, isPossible, run } of allCommands) {
      if (
        keys &&
        isGlobal &&
        (isPossible?.(editor) ?? true) &&
        !(isFinding && keys === COMMANDS.find.keys)
      ) {
        bindings[keys] = () => {
          run(session);
          return true;
        };
      }
    }
    if (keydownHandler(bindings)(editor.view, event)) {
      event.preventDefault();
      event.stopPropagation();
    }
  });
  useEffect(() => {
    // Ahead of the rest of the app, which on a Mac cannot tell ⇧⌘K from its own ⌘K.
    window.addEventListener("keydown", press, true);
    return () => {
      window.removeEventListener("keydown", press, true);
    };
  }, []);
}
