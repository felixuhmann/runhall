import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Textarea } from "@/components/ui/textarea";

/** What the agent offers. Keys 1 to 4 choose too. */
export const Choices = ({
  choices,
  chosen,
  canStay,
  isSending,
  choose,
}: {
  choices: Array<string>;
  chosen: string | null;
  /** Whether the chosen one stays pressed. A single question is sent with the choice. */
  canStay: boolean;
  isSending: boolean;
  choose: (choice: string) => void;
}) => (
  <ul className="grid gap-1.5">
    {choices.map((choice, index) => (
      <li key={index}>
        <Button
          variant="outline"
          aria-pressed={canStay ? chosen === choice : undefined}
          className="h-auto w-full justify-start gap-3 py-2 text-left wrap-anywhere whitespace-normal aria-pressed:border-foreground/40 aria-pressed:bg-muted"
          disabled={isSending}
          focusableWhenDisabled
          onClick={() => {
            choose(choice);
          }}
        >
          <Kbd aria-hidden className="pointer-coarse:hidden">
            {index + 1}
          </Kbd>
          <span className="min-w-0">{choice}</span>
          {/* Agents are told to put the choice they recommend first. */}
          {index === 0 ? (
            <span className="ml-auto shrink-0 text-xs font-normal text-muted-foreground">
              Recommended
            </span>
          ) : null}
        </Button>
      </li>
    ))}
  </ul>
);

export const OwnAnswer = ({
  hasChoices,
  text,
  setText,
  isSending,
  onEnter,
}: {
  hasChoices: boolean;
  text: string;
  setText: (text: string) => void;
  isSending: boolean;
  onEnter: () => void;
}) => (
  <Textarea
    aria-label={hasChoices ? "Your own answer" : "Your answer"}
    placeholder={hasChoices ? "Or write your own answer" : "Write your answer"}
    rows={1}
    className="max-h-60 min-h-9 resize-none"
    value={text}
    readOnly={isSending}
    onChange={({ target }) => {
      setText(target.value);
    }}
    onKeyDown={(event) => {
      // A digit in here is text, not a choice.
      event.stopPropagation();
      if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
        event.preventDefault();
        if (!event.repeat) {
          onEnter();
        }
      }
    }}
  />
);
