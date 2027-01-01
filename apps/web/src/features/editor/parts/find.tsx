import { useEditorState } from "@tiptap/react";
import { CaseSensitive, ChevronDown, ChevronUp, Replace, ReplaceAll, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { Hint } from "@/components/common/hint";
import { IconButton } from "@/components/common/icon-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Toggle } from "@/components/ui/toggle";
import { foundIn } from "@/features/editor/model/search";
import type { Session } from "./command.ts";

/** Finds and replaces words in this page. */
// oxlint-disable-next-line max-lines-per-function -- the keys, the focus and the matches change each other.
export function FindBar({
  session: { editor },
  onClose,
}: {
  session: Session;
  onClose: () => void;
}) {
  const [words, setWords] = useState(() => {
    const { selection, doc } = editor.state;
    const chosen = doc.textBetween(selection.from, selection.to, "\n");
    return chosen.includes("\n") || chosen.length > 200 ? "" : chosen;
  });
  const [isExact, setIsExact] = useState(false);
  const [replacement, setReplacement] = useState("");
  const [isReplacing, setIsReplacing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const { count, current } = useEditorState({
    editor,
    selector: ({ editor: now }) => {
      const found = foundIn(now.state);
      return { count: found.matches.length, current: found.current };
    },
  });

  useEffect(() => {
    input.current?.select();
  }, []);
  useEffect(() => {
    editor.commands.find({ words, isExact });
  }, [editor, words, isExact]);
  useEffect(
    () => () => {
      if (!editor.isDestroyed) {
        editor.commands.find({ words: "", isExact: false });
      }
    },
    [editor],
  );
  useEffect(() => {
    if (current >= 0) {
      editor.view.dom.querySelector("[data-current]")?.scrollIntoView({ block: "center" });
    }
  }, [editor, current, words]);

  const go = (step: 1 | -1) => {
    editor.commands.goToMatch(step);
  };
  const close = () => {
    onClose();
    editor.commands.focus();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
    if (event.key === "Enter" && event.target === input.current) {
      event.preventDefault();
      go(event.shiftKey ? -1 : 1);
    }
  };
  const isMissing = words !== "" && count === 0;
  const place = words ? `${current + 1} of ${count}` : null;
  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- it hears the keys of the fields in it
    <search
      aria-label="Find in this page"
      className="grid gap-2 border-b px-4 py-2"
      onKeyDown={onKeyDown}
    >
      <div className="flex items-center gap-1">
        <Input
          ref={input}
          autoFocus
          value={words}
          onChange={({ target }) => {
            setWords(target.value);
          }}
          placeholder="Find in this page"
          aria-label="Find"
          aria-invalid={isMissing}
          autoComplete="off"
          spellCheck={false}
          className="h-7 min-w-0 flex-1"
        />
        <span
          role="status"
          className="min-w-14 text-right text-xs text-muted-foreground tabular-nums"
        >
          {isMissing ? "No results" : place}
        </span>
        <Hint label="Match case">
          <Toggle
            size="sm"
            pressed={isExact}
            onPressedChange={setIsExact}
            aria-label="Match case"
            className="p-0"
          >
            <CaseSensitive aria-hidden />
          </Toggle>
        </Hint>
        <Hint label="Replace">
          <Toggle
            size="sm"
            pressed={isReplacing}
            onPressedChange={setIsReplacing}
            aria-label="Replace"
            className="p-0"
          >
            <Replace aria-hidden />
          </Toggle>
        </Hint>
        <IconButton
          disabled={count === 0}
          label="Previous match"
          onClick={() => {
            go(-1);
          }}
        >
          <ChevronUp aria-hidden />
        </IconButton>
        <IconButton
          disabled={count === 0}
          label="Next match"
          onClick={() => {
            go(1);
          }}
        >
          <ChevronDown aria-hidden />
        </IconButton>
        <IconButton label="Close find" onClick={close}>
          <X aria-hidden />
        </IconButton>
      </div>
      {isReplacing ? (
        <div className="flex items-center gap-1">
          <Input
            value={replacement}
            onChange={({ target }) => {
              setReplacement(target.value);
            }}
            placeholder="Replace with"
            aria-label="Replace with"
            autoComplete="off"
            className="h-7 min-w-0 flex-1"
          />
          <Button
            variant="outline"
            size="sm"
            disabled={count === 0}
            onClick={() => {
              editor.commands.replaceMatch(replacement);
            }}
          >
            <Replace aria-hidden data-icon="inline-start" />
            Replace
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={count === 0}
            onClick={() => {
              editor.commands.replaceMatches(replacement);
            }}
          >
            <ReplaceAll aria-hidden data-icon="inline-start" />
            Replace all
          </Button>
        </div>
      ) : null}
    </search>
  );
}
