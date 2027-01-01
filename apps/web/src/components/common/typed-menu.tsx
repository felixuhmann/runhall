import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode, RefObject, SyntheticEvent } from "react";
import { flushSync } from "react-dom";

interface TypedMenu<Item extends { id: string }> {
  input: RefObject<HTMLTextAreaElement | null>;
  text: string;
  /** What is being typed at the caret, and where its sign stands. */
  typedAt: (text: string, caret: number) => { start: number; query: string } | null;
  label: string;
  /** The list has not arrived yet. */
  isPending: boolean;
  /** What to offer, or what to say instead. An empty list shows nothing. */
  find: (query: string) => Array<Item> | string;
  wordsFor: (item: Item) => string;
  draw: (item: Item) => ReactNode;
  /**
   * Takes the changed text, the part of the old one that new words replaced, where these end, and the
   * item if someone picked one.
   */
  onWrite: (
    text: string,
    replaced: { start: number; end: number },
    caret: number,
    picked?: Item,
  ) => void;
}

/** Offers a list while someone types a sign and a name. What they pick stays in the text as words. */
// oxlint-disable-next-line max-lines-per-function -- the text, the caret and the keys change each other.
export function useTypedMenu<Item extends { id: string }>({
  input,
  text,
  typedAt,
  label,
  isPending,
  find,
  wordsFor,
  draw,
  onWrite,
}: TypedMenu<Item>) {
  const id = useId();
  const [caret, setCaret] = useState(0);
  const [index, setIndex] = useState(0);
  /** Where the sign is whose list someone closed with Escape. */
  const [closed, setClosed] = useState<number | null>(null);
  const [isFocused, setIsFocused] = useState(false);
  const typed = isFocused ? typedAt(text, caret) : null;
  const isWaiting = isPending && typed !== null;
  const found = !typed || isWaiting || typed.start === closed ? [] : find(typed.query);
  const items = typeof found === "string" ? [] : found;
  const note = isWaiting ? `Loading ${label.toLowerCase()}` : typeof found === "string" && found;
  const current = items[Math.min(index, items.length - 1)];
  const optionId = (item: Item) => `${id}-${item.id}`;

  /** Writes at the caret and leaves the caret behind it. */
  const write = (start: number, words: string, picked?: Item) => {
    const end = start + words.length;
    // The next key can come at once, so the text and the caret change together.
    flushSync(() => {
      onWrite(text.slice(0, start) + words + text.slice(caret), { start, end: caret }, end, picked);
      setCaret(end);
      setIndex(0);
    });
    input.current?.focus();
    input.current?.setSelectionRange(end, end);
  };
  const pick = (item: Item) => {
    if (typed) {
      const isWordNext = !/^\s/u.test(text.slice(caret));
      write(typed.start, wordsFor(item) + (isWordNext ? " " : ""), item);
    }
  };
  const follow = ({ currentTarget }: SyntheticEvent<HTMLTextAreaElement>) => {
    setCaret(currentTarget.selectionStart);
  };
  const options = current ? (
    <Options
      id={id}
      label={label}
      items={items}
      current={current}
      optionId={optionId}
      draw={draw}
      onPick={pick}
    />
  ) : null;
  return {
    /** Puts the sign at the caret, for people whose keyboard hides it. */
    begin: (sign: string) => {
      const isWordStart = /(?:^|\s)$/u.test(text.slice(0, caret));
      setClosed(null);
      setIsFocused(true);
      write(caret, isWordStart ? sign : ` ${sign}`);
    },
    inputProps: {
      onSelect: follow,
      onChange: (event: SyntheticEvent<HTMLTextAreaElement>) => {
        follow(event);
        setIndex(0);
        if (closed !== null && event.currentTarget.value[closed] !== text[closed]) {
          setClosed(null);
        }
      },
      onFocus: () => {
        setIsFocused(true);
      },
      onBlur: () => {
        setIsFocused(false);
      },
      onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => {
        const { key, shiftKey } = event;
        if (isWaiting && key === "Enter" && !shiftKey) {
          event.preventDefault();
        }
        if ((!current && !note) || isWaiting || event.nativeEvent.isComposing) {
          return;
        }
        if (key === "Escape") {
          setClosed(typed?.start ?? null);
        } else if (current && (key === "ArrowDown" || key === "ArrowUp")) {
          const step = key === "ArrowDown" ? 1 : -1;
          setIndex((items.indexOf(current) + step + items.length) % items.length);
        } else if (current && !shiftKey && (key === "Enter" || key === "Tab")) {
          pick(current);
        } else {
          return;
        }
        // Enter would send the message, and Tab would leave it.
        event.preventDefault();
      },
      ...(current && {
        "aria-controls": id,
        "aria-activedescendant": optionId(current),
      }),
      "aria-autocomplete": "list" as const,
    },
    menu: note ? (
      <p role="status" className={`${panel} px-4 py-3 text-sm text-muted-foreground`}>
        {note}
      </p>
    ) : (
      options
    ),
  };
}

const panel =
  "absolute inset-x-0 bottom-full z-10 mb-2 rounded-2xl border bg-popover text-popover-foreground shadow-lg";

function Options<Item extends { id: string }>({
  id,
  label,
  items,
  current,
  optionId,
  draw,
  onPick,
}: {
  id: string;
  label: string;
  items: Array<Item>;
  current: Item;
  optionId: (item: Item) => string;
  draw: (item: Item) => ReactNode;
  onPick: (item: Item) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [current]);
  return (
    <div
      ref={list}
      id={id}
      role="listbox"
      aria-label={label}
      className={`${panel} max-h-[min(16rem,40svh)] overflow-y-auto p-1.5`}
    >
      {items.map((item) => (
        // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus -- the text field keeps the focus and handles the keys
        <div
          key={item.id}
          id={optionId(item)}
          role="option"
          aria-selected={item === current}
          className="grid cursor-pointer gap-0.5 rounded-xl px-3 py-2 text-sm leading-snug hover:bg-muted/60 aria-selected:bg-muted"
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={() => {
            onPick(item);
          }}
        >
          {draw(item)}
        </div>
      ))}
    </div>
  );
}
