import { useAui, useAuiState } from "@assistant-ui/react";
import type { SkillSummary } from "@company/shared";
import { SquareSlash } from "lucide-react";
import type { RefObject, SyntheticEvent } from "react";
import { IconButton } from "@/components/common/icon-button";
import { useTypedMenu } from "@/components/common/typed-menu";
import { matching, namesIn, typedAt } from "@/features/skills/model/typing";

/** What typing `/` offers. */
export interface Offer {
  skills: Array<SkillSummary>;
  /** The list has not arrived yet. */
  isPending: boolean;
  /** The ID of each that was chosen, by its name, because two can have one name. */
  picked: Map<string, string>;
}

function whoseIs({ isMine, owner }: SkillSummary) {
  if (isMine) {
    return "Mine";
  }
  return owner ? "This agent" : "Team";
}

/** Offers skills while someone types `/` and a name. */
export function useSkillMenu(
  { skills, isPending, picked }: Offer,
  input: RefObject<HTMLTextAreaElement | null>,
) {
  const aui = useAui();
  const { inputProps, ...menu } = useTypedMenu<SkillSummary>({
    input,
    text: useAuiState(({ composer }) => composer.text),
    typedAt,
    label: "Skills",
    isPending,
    find: (query) => matching(skills, query),
    wordsFor: ({ name }) => `/${name}`,
    draw: (skill) => (
      <>
        <span className="flex justify-between gap-2">
          <span className="truncate font-medium">/{skill.name}</span>
          <span className="text-xs text-muted-foreground">{whoseIs(skill)}</span>
        </span>
        <span className="truncate text-muted-foreground">{skill.description}</span>
      </>
    ),
    onWrite: (text, _replaced, _caret, skill) => {
      if (skill) {
        picked.set(skill.name, skill.id);
      }
      aui.composer.setText(text);
    },
  });
  return {
    ...menu,
    inputProps: {
      ...inputProps,
      onChange: (event: SyntheticEvent<HTMLTextAreaElement>) => {
        inputProps.onChange(event);
        // Whoever types a name again means it as a new one.
        const names = namesIn(event.currentTarget.value);
        for (const name of picked.keys()) {
          if (!names.includes(name)) {
            picked.delete(name);
          }
        }
      },
    },
  };
}

export function SlashButton({ onClick }: { onClick: () => void }) {
  return (
    <IconButton
      type="button"
      label="Start a skill"
      className="rounded-full text-muted-foreground"
      onMouseDown={(event) => {
        // The text field keeps its caret.
        event.preventDefault();
      }}
      onClick={onClick}
    >
      <SquareSlash aria-hidden />
    </IconButton>
  );
}
