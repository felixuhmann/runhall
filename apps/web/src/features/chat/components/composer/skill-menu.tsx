import { useAui, useAuiState } from "@assistant-ui/react";
import type { SkillSummary } from "@company/shared";
import { SquareSlash } from "lucide-react";
import type { RefObject, SyntheticEvent } from "react";
import { useTypedMenu } from "@/components/common/typed-menu";
import { Button } from "@/components/ui/button";
import { matching, namesIn, typedAt } from "@/features/skills/model/skills";

/** What typing `/` offers. */
export interface Offer {
  skills: Array<SkillSummary>;
  /** The list has not arrived yet. */
  isPending: boolean;
  /** The ID of each that was chosen, by its name, because two can have one name. */
  picked: Map<string, string>;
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
          <span className="text-xs text-muted-foreground">
            {skill.isMine ? "Mine" : skill.owner ? "This agent" : "Team"}
          </span>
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
