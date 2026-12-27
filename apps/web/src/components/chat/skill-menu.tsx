import { useAui, useAuiState } from "@assistant-ui/react";
import type { SkillSummary } from "@company/shared";
import { SquareSlash } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, RefObject, SyntheticEvent } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { matching, namesIn, typedAt } from "@/lib/skills";

/** What typing `/` offers. */
export interface Offer {
  skills: Array<SkillSummary>;
  /** The list has not arrived yet. */
  isPending: boolean;
  /** The ID of each that was chosen, by its name, because two can have one name. */
  picked: Map<string, string>;
}

/** Offers skills while someone types `/` and a name. The name stays in the text. */
export function useSkillMenu(
  { skills, isPending, picked }: Offer,
  input: RefObject<HTMLTextAreaElement | null>,
) {
  const id = useId();
  const aui = useAui();
  const text = useAuiState(({ composer }) => composer.text);
  const [caret, setCaret] = useState(0);
  const [index, setIndex] = useState(0);
  /** Where the slash is whose list someone closed with Escape. */
  const [closed, setClosed] = useState<number | null>(null);
  const [isFocused, setIsFocused] = useState(false);
  const typed = isFocused ? typedAt(text, caret) : null;
  const found = typed && typed.start !== closed ? matching(skills, typed.query) : [];
  const current = found[Math.min(index, found.length - 1)];
  const isOpen = current !== undefined;
  const isWaiting = isPending && typed !== null;
  const optionId = (skill: SkillSummary) => `${id}-${skill.id}`;

  /** Writes at the caret and leaves the caret behind it. */
  const write = (start: number, words: string) => {
    const next = text.slice(0, start) + words + text.slice(caret);
    const end = start + words.length;
    // The next key can come at once, so the text and the caret change together.
    flushSync(() => {
      aui.composer.setText(next);
      setCaret(end);
      setIndex(0);
    });
    input.current?.focus();
    input.current?.setSelectionRange(end, end);
  };
  const pick = ({ id: skillId, name }: SkillSummary) => {
    if (typed) {
      picked.set(name, skillId);
      write(typed.start, `/${name}${/^\s/u.test(text.slice(caret)) ? "" : " "}`);
    }
  };
  const follow = ({ currentTarget }: SyntheticEvent<HTMLTextAreaElement>) => {
    setCaret(currentTarget.selectionStart);
  };
  return {
    /** Puts a slash at the caret, for people whose keyboard hides it. */
    begin: () => {
      const isWordStart = /(?:^|\s)$/u.test(text.slice(0, caret));
      setClosed(null);
      setIsFocused(true);
      write(caret, isWordStart ? "/" : " /");
    },
    inputProps: {
      onSelect: follow,
      onChange: (event: SyntheticEvent<HTMLTextAreaElement>) => {
        follow(event);
        setIndex(0);
        // Whoever types a name again means it as a new one.
        const names = namesIn(event.currentTarget.value);
        for (const name of picked.keys()) {
          if (!names.includes(name)) {
            picked.delete(name);
          }
        }
        if (closed !== null && event.currentTarget.value[closed] !== "/") {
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
        const { key } = event;
        if (isWaiting && key === "Enter" && !event.shiftKey) {
          event.preventDefault();
        }
        if (!isOpen || event.nativeEvent.isComposing) {
          return;
        }
        if (key === "ArrowDown" || key === "ArrowUp") {
          const step = key === "ArrowDown" ? 1 : -1;
          setIndex((found.indexOf(current) + step + found.length) % found.length);
        } else if ((key === "Enter" && !event.shiftKey) || key === "Tab") {
          pick(current);
        } else if (key === "Escape") {
          setClosed(typed?.start ?? null);
        } else {
          return;
        }
        // Enter would send the message, and Tab would leave it.
        event.preventDefault();
      },
      ...(isOpen && {
        "aria-controls": id,
        "aria-activedescendant": optionId(current),
      }),
      "aria-autocomplete": "list" as const,
    },
    menu: isOpen ? (
      <SkillMenu id={id} skills={found} current={current} optionId={optionId} onPick={pick} />
    ) : isWaiting ? (
      <p role="status" className={`${panel} px-4 py-3 text-sm text-muted-foreground`}>
        Loading skills
      </p>
    ) : null,
  };
}

const panel =
  "absolute inset-x-0 bottom-full z-10 mb-2 rounded-2xl border bg-popover text-popover-foreground shadow-lg";

function SkillMenu({
  id,
  skills,
  current,
  optionId,
  onPick,
}: {
  id: string;
  skills: Array<SkillSummary>;
  current: SkillSummary;
  optionId: (skill: SkillSummary) => string;
  onPick: (skill: SkillSummary) => void;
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
      aria-label="Skills"
      className={`${panel} max-h-[min(16rem,40svh)] overflow-y-auto p-1.5`}
    >
      {skills.map((skill) => (
        // The text field keeps the focus and handles the keys.
        // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus
        <div
          key={skill.id}
          id={optionId(skill)}
          role="option"
          aria-selected={skill === current}
          className="grid cursor-pointer gap-0.5 rounded-xl px-3 py-2 text-sm leading-snug aria-selected:bg-muted hover:bg-muted/60"
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={() => {
            onPick(skill);
          }}
        >
          <span className="flex justify-between gap-2">
            <span className="truncate font-medium">/{skill.name}</span>
            <span className="text-xs text-muted-foreground">
              {skill.isMine ? "Mine" : skill.owner ? "This agent" : "Team"}
            </span>
          </span>
          <span className="truncate text-muted-foreground">{skill.description}</span>
        </div>
      ))}
    </div>
  );
}

export function SlashButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label="Start a skill"
      title="Start a skill"
      className="rounded-full text-muted-foreground"
      onMouseDown={(event) => {
        // The text field keeps its caret.
        event.preventDefault();
      }}
      onClick={onClick}
    >
      <SquareSlash aria-hidden />
    </Button>
  );
}
