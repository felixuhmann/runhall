import { ComposerPrimitive, useAuiState } from "@assistant-ui/react";
import type { MentionChoice } from "@company/shared";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { AttachButton } from "@/features/chat/components/composer/attach-button";
import { useMentionMenu } from "@/features/chat/components/composer/mention-menu";
import { SendButtons } from "@/features/chat/components/composer/send-buttons";
import { SlashButton, useSkillMenu } from "@/features/chat/components/composer/skill-menu";
import type { Offer } from "@/features/chat/components/composer/skill-menu";
import { ChosenFiles } from "@/features/chat/components/files";
import { useAddedFiles } from "@/features/chat/hooks/use-added-files";
import type { Uploads } from "@/features/chat/hooks/use-uploads";
import { useWrittenWords } from "@/features/chat/hooks/use-written-words";
import { startedIn } from "@/features/skills/model/typing";
import { SkillNeeds } from "@/features/skills/parts/skill-needs";

/**
 * Enter sends and Shift + Enter starts a line. During the work, Stop stands next to Send. `model`
 * stands on the other side. Typing `/` shows the `offer`. Files come with the button, by pasting them
 * or by dropping them here.
 */
export function Composer({
  agentId,
  shared,
  choice,
  choose,
  placeholder,
  offer,
  model,
  plan,
  audience,
  uploads,
  sendFiles,
  isWorking,
  isLocked,
}: {
  /** Its computer gets the files. */
  agentId: string;
  shared: boolean;
  choice: MentionChoice | undefined;
  choose: (choice: MentionChoice | undefined) => void;
  placeholder: string;
  offer: Offer;
  model?: ReactNode;
  /** Says whose plan pays, where the provider asks for it. */
  plan?: ReactNode;
  /** Who sees the thread, where that is a choice. */
  audience?: ReactNode;
  uploads: Uploads;
  /** Sends the chosen files without words. */
  sendFiles: () => void;
  isWorking: boolean;
  isLocked: boolean;
}) {
  const text = useAuiState(({ composer }) => composer.text);
  const hasText = useAuiState(({ composer }) => !composer.isEmpty);
  const hasFiles = uploads.files.length > 0;
  const input = useRef<HTMLTextAreaElement>(null);
  const mentions = useMentionMenu({ agentId, shared, choice, choose, input });
  const skills = useSkillMenu(offer, input);
  const added = useAddedFiles(agentId, uploads, isLocked);
  useWrittenWords(input);
  const started = startedIn(text, offer.skills, offer.picked);
  useEffect(() => {
    // On a touch screen this would open the keyboard over the conversation.
    if (!isLocked && matchMedia("(pointer: fine)").matches) {
      input.current?.focus({ preventScroll: true });
    }
  }, [isLocked]);
  return (
    <ComposerPrimitive.Root
      // It sends words by itself, and nothing without them.
      onSubmit={() => {
        if (hasFiles && !hasText) {
          sendFiles();
        }
      }}
      onDragOver={added.onDragOver}
      onDrop={added.onDrop}
      className="relative flex cursor-text flex-col rounded-[26px] border bg-background shadow-[0_2px_14px_rgb(0_0_0/0.06)] transition-colors focus-within:border-foreground/25"
    >
      <fieldset disabled={isLocked} className="contents">
        {mentions.menu}
        {skills.menu}
        <SkillNeeds
          agentId={agentId}
          names={offer.skills
            .filter((skill) => started.includes(skill.id))
            .flatMap((skill) => skill.requires)}
        />
        <ChosenFiles uploads={uploads} />
        {mentions.receiver}
        <ComposerPrimitive.Input
          {...skills.inputProps}
          {...mentions.inputProps}
          onChange={(event) => {
            skills.inputProps.onChange(event);
            mentions.inputProps.onChange(event);
          }}
          ref={input}
          aria-label="Message"
          placeholder={placeholder}
          rows={1}
          maxRows={8}
          cancelOnEscape={false}
          onPaste={added.onPaste}
          className="min-h-[52px] w-full resize-none bg-transparent px-5 pt-3.5 pb-1 text-base leading-6 outline-none placeholder:text-muted-foreground md:text-[15px]"
        />
        <div className="flex items-center gap-1.5 px-2 pt-1 pb-2">
          <div className="mr-auto flex min-w-0 items-center gap-0.5">
            <AttachButton whyNot={added.whyNot} onChoose={uploads.add} />
            {model}
            {audience}
            {offer.skills.length > 0 ? <SlashButton onClick={() => skills.begin("/")} /> : null}
          </div>
          <SendButtons isWorking={isWorking} isEmpty={!hasText && !hasFiles} />
        </div>
        {plan}
      </fieldset>
    </ComposerPrimitive.Root>
  );
}
