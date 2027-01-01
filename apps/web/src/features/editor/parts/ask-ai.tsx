import { useEditorState } from "@tiptap/react";
import { ArrowLeft, Check, Languages, Minimize2, Sparkles, Wand2 } from "lucide-react";
import { useState } from "react";
import type { KeyboardEvent } from "react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { IconButton } from "@/components/common/icon-button";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Textarea } from "@/components/ui/textarea";
import { rangeIn } from "@/features/editor/model/passage";
import { explain } from "@/lib/api/explain";
import { keyText } from "@/lib/keys";
import type { TextSession } from "./command.ts";
import { COMMANDS } from "./commands.ts";
import { AiHeading, Proposal } from "./proposal.tsx";
import { BarSeparator } from "./toolbar.tsx";
import { useAskAi } from "./use-ask-ai.ts";

const TRANSLATE = "Translate to the following language: ";
const presets = [
  {
    label: "Improve writing",
    instruction: "Rewrite for clarity and flow while preserving meaning and voice.",
    icon: Wand2,
  },
  {
    label: "Fix grammar",
    instruction: "Fix grammar, spelling, and punctuation. Do not change the meaning or tone.",
    icon: Check,
  },
  {
    label: "Make shorter",
    instruction: "Rewrite more concisely while preserving the key points.",
    icon: Minimize2,
  },
  { label: "Translate…", instruction: TRANSLATE, icon: Languages },
];

/** Leads to `AskAi` from the menu at the selection, where AI can change what is selected. */
export function AskAiButton({ session }: { session: TextSession }) {
  const canAsk = useEditorState({
    editor: session.editor,
    selector: ({ editor }) => rangeIn(editor.state) !== null,
  });
  return canAsk ? (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="h-7 gap-1.5 px-2"
        title={COMMANDS.askAi.label}
        onClick={() => {
          COMMANDS.askAi.run(session);
        }}
      >
        <Sparkles aria-hidden />
        Ask AI
        <Kbd aria-hidden className="max-sm:hidden">
          {keyText("Mod-.")}
        </Kbd>
      </Button>
      <BarSeparator />
    </>
  ) : null;
}

const Presets = ({
  isDisabled,
  onPick,
}: {
  isDisabled: boolean;
  onPick: (instruction: string) => void;
}) => (
  <div className="flex flex-wrap gap-1">
    {presets.map(({ label, instruction: wanted, icon: Icon }) => (
      <Button
        key={label}
        variant="outline"
        size="xs"
        className="rounded-full"
        disabled={isDisabled}
        onClick={() => {
          onPick(wanted);
        }}
      >
        <Icon data-icon="inline-start" aria-hidden />
        {label}
      </Button>
    ))}
  </div>
);

/** Changes the selected words with the default model. Nothing changes until someone accepts it. */
export function AskAi({
  session: { editor },
  pageId,
  menu,
  onClose,
}: {
  session: TextSession;
  pageId: string;
  /** The key of the menu this stands in. */
  menu: string;
  onClose: () => void;
}) {
  const [instruction, setInstruction] = useState("");
  const ask = useAskAi({ editor, pageId, menu, onClose });
  const { error, isPending, box, run, close } = ask;
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };

  if (ask.proposal) {
    return (
      <Proposal
        {...ask.proposal}
        acceptButton={ask.acceptButton}
        onKeyDown={onKeyDown}
        onRetry={ask.reset}
        onDiscard={ask.close}
        onAccept={ask.accept}
      />
    );
  }

  return (
    <div
      role="group"
      aria-label="Ask AI"
      className="flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2 p-1"
      onKeyDown={onKeyDown}
    >
      <div className="flex items-center gap-1">
        <IconButton label="Back to formatting" onClick={close}>
          <ArrowLeft aria-hidden />
        </IconButton>
        <AiHeading>Ask AI</AiHeading>
      </div>
      <Presets
        isDisabled={isPending}
        onPick={(wanted) => {
          setInstruction(wanted);
          if (wanted === TRANSLATE) {
            box.current?.focus();
          } else {
            run(wanted);
          }
        }}
      />
      <Textarea
        ref={box}
        aria-label="Instruction"
        placeholder="Describe how to change the selection…"
        value={instruction}
        readOnly={isPending}
        maxLength={2000}
        rows={3}
        onChange={({ target }) => {
          setInstruction(target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            run(instruction);
          }
        }}
      />
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {keyText("Mod-Enter")} to preview · Esc to cancel
        </p>
        <PendingButton
          icon={Sparkles}
          size="sm"
          pending={isPending}
          onClick={() => {
            run(instruction);
          }}
        >
          {isPending ? "Thinking…" : "Preview"}
        </PendingButton>
      </div>
      {error ? <ErrorText>{explain(error)}</ErrorText> : null}
    </div>
  );
}
