import { ComposerPrimitive, useAui, useAuiState } from "@assistant-ui/react";
import type { MentionChoice } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { ArrowUp, Paperclip, Square, UserRound } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { mentionsQuery } from "@/features/chat/api/queries";
import { SlashButton, useSkillMenu } from "@/features/chat/components/composer/skill-menu";
import type { Offer } from "@/features/chat/components/composer/skill-menu";
import { ChosenFiles } from "@/features/chat/components/files";
import type { Uploads } from "@/features/chat/hooks/use-uploads";
import { addressedTo, isFor, offeredFor } from "@/features/chat/model/mentions";
import { computerQuery } from "@/features/computers/api/queries";
import { writtenIn } from "@/features/routines/model/routines";
import { startedIn } from "@/features/skills/model/typing";
import { SkillNeeds } from "@/features/skills/parts/skill-needs";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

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
  const {
    workspace: { id: workspaceId },
  } = useShell();
  const aui = useAui();
  const text = useAuiState(({ composer }) => composer.text);
  const [isDismissed, dismiss] = useState(false);
  const [index, highlight] = useState(0);
  const menu = useId();
  const picked = choice && isFor(text, choice, shared) ? choice : undefined;
  const show = !picked && !isDismissed && text.startsWith("@");
  const { data, error } = useQuery({
    ...mentionsQuery(workspaceId, agentId, shared),
    enabled: show,
  });
  const matches = offeredFor(text, data ?? [], agentId);
  const active = index < matches.length ? index : 0;
  const isLoading = !data && !error;
  const isOpen = show && (matches.length > 0 || isLoading || !/\s/u.test(text));
  const select = (item: MentionChoice) => {
    choose(item);
    aui.composer.setText(addressedTo(item, text));
    input.current?.focus();
  };
  useEffect(() => {
    if (isOpen) {
      document.getElementById(menu + active)?.scrollIntoView({ block: "nearest" });
    }
  }, [active, isOpen, menu]);
  const whyNoFiles = useWhyNoFiles(agentId);
  const add = ({ files }: DataTransfer) => {
    if (isLocked) {
      uploads.refuse("Your message is on its way. Add files to the next one.");
    } else if (whyNoFiles) {
      uploads.refuse(whyNoFiles);
    } else {
      uploads.add([...files]);
    }
  };
  const hasText = useAuiState(({ composer }) => !composer.isEmpty);
  const hasFiles = uploads.files.length > 0;
  const input = useRef<HTMLTextAreaElement>(null);
  const skills = useSkillMenu(offer, input);
  const { pathname, search, ...location } = useLocation();
  const navigate = useNavigate();
  const written = writtenIn(location);
  useEffect(() => {
    if (written === null) {
      return;
    }
    const { text: before } = aui.composer.getState();
    // Someone can ask for the same words twice, and React runs this twice in development.
    if (!before.startsWith(written)) {
      aui.composer.setText(written + before);
    }
    input.current?.focus();
    // Once, and not again when someone loads the page later.
    void navigate({ pathname, search }, { replace: true, state: null });
  }, [aui, navigate, written, pathname, search]);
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
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) {
          // Without this, nothing can be dropped here and the browser opens the file.
          event.preventDefault();
        }
      }}
      onDrop={(event) => {
        if (event.dataTransfer.files.length > 0) {
          event.preventDefault();
          add(event.dataTransfer);
        }
      }}
      className="relative flex cursor-text flex-col rounded-[26px] border bg-background shadow-[0_2px_14px_rgb(0_0_0/0.06)] transition-colors focus-within:border-foreground/25"
    >
      <fieldset disabled={isLocked} className="contents">
        {isOpen ? (
          <div className="absolute inset-x-0 bottom-full z-10 mb-2 max-h-[35vh] overflow-y-auto rounded-xl border bg-popover p-1 text-sm text-popover-foreground shadow-md">
            {matches.length === 0 ? (
              <p className="p-3 text-muted-foreground" role="status">
                {error
                  ? explain(error)
                  : isLoading
                    ? "Looking up names…"
                    : shared
                      ? "No matching agent or teammate."
                      : "No matching agent."}
              </p>
            ) : null}
            <div id={menu} role="listbox" aria-label="Address a message">
              {matches.map((item, i) => (
                <button
                  type="button"
                  role="option"
                  aria-selected={active === i}
                  id={menu + i}
                  key={item.id}
                  tabIndex={-1}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-accent aria-selected:bg-accent"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => select(item)}
                >
                  {item.kind === "agent" ? (
                    <span aria-hidden>{item.face}</span>
                  ) : (
                    <UserRound className="size-4 shrink-0" aria-hidden />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{item.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {item.kind === "agent" ? item.job : item.email}
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {item.kind === "agent" ? "Hand over" : "Note"}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {skills.menu}
        <SkillNeeds
          agentId={agentId}
          names={offer.skills
            .filter((skill) => started.includes(skill.id))
            .flatMap((skill) => skill.requires)}
        />
        <ChosenFiles uploads={uploads} />
        {picked ? (
          <p role="status" className="px-5 pt-3 text-xs text-muted-foreground">
            {picked.kind === "agent"
              ? `A request to hand this over to ${picked.name}.`
              : `A note to ${picked.name}. It starts no work.`}
          </p>
        ) : null}
        <ComposerPrimitive.Input
          {...skills.inputProps}
          {...(isOpen && {
            "aria-controls": menu,
            "aria-activedescendant": matches.length ? menu + active : undefined,
          })}
          onChange={(event) => {
            skills.inputProps.onChange(event);
            highlight(0);
            // Closing the list means that this is no name, until another @ begins the text.
            if (!event.target.value.startsWith("@")) {
              dismiss(false);
            }
            if (choice && !event.target.value.startsWith("@" + choice.name + " ")) {
              choose(undefined);
            }
          }}
          onKeyDownCapture={(event) => {
            if (!isOpen || event.nativeEvent.isComposing) {
              return;
            }
            if (event.key === "Escape") {
              dismiss(true);
            } else if (matches.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
              highlight(
                (active + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length,
              );
            } else if (
              matches[active] &&
              !event.shiftKey &&
              (event.key === "Enter" || event.key === "Tab")
            ) {
              select(matches[active]);
            } else if (!(isLoading && event.key === "Enter" && !event.shiftKey)) {
              // Nothing is sent before it is known whether it begins with a name.
              return;
            }
            event.stopPropagation();
            event.preventDefault();
          }}
          ref={input}
          aria-label="Message"
          placeholder={placeholder}
          rows={1}
          maxRows={8}
          cancelOnEscape={false}
          onPaste={(event) => {
            // A table from a spreadsheet comes as text and as a picture of it.
            if (
              event.clipboardData.files.length > 0 &&
              !event.clipboardData.getData("text/plain")
            ) {
              event.preventDefault();
              add(event.clipboardData);
            }
          }}
          className="min-h-[52px] w-full resize-none bg-transparent px-5 pt-3.5 pb-1 text-base leading-6 outline-none placeholder:text-muted-foreground md:text-[15px]"
        />
        <div className="flex items-center gap-1.5 px-2 pt-1 pb-2">
          <div className="mr-auto flex min-w-0 items-center gap-0.5">
            <AttachButton whyNot={whyNoFiles} onChoose={uploads.add} />
            {model}
            {audience}
            {offer.skills.length > 0 ? <SlashButton onClick={() => skills.begin("/")} /> : null}
          </div>
          {isWorking ? (
            <ComposerPrimitive.Cancel asChild>
              <Button variant="secondary" size="icon-lg" aria-label="Stop" className="rounded-full">
                <Square aria-hidden className="size-3 fill-current" />
              </Button>
            </ComposerPrimitive.Cancel>
          ) : null}
          {!isWorking || hasText || hasFiles ? (
            <Button
              type="submit"
              size="icon-lg"
              aria-label="Send"
              disabled={!hasText && !hasFiles}
              className="rounded-full disabled:bg-muted-foreground/40 disabled:opacity-100"
            >
              <ArrowUp aria-hidden />
            </Button>
          ) : null}
        </div>
        {plan}
      </fieldset>
    </ComposerPrimitive.Root>
  );
}

/** Null when files can be added. */
function useWhyNoFiles(agentId: string): string | null {
  const { workspace } = useShell();
  const { data } = useQuery(computerQuery(workspace.id, agentId));
  if (!data) {
    return "It is not known yet whether this agent can open files. Try again in a moment.";
  }
  return data.state === "unavailable"
    ? "Agents cannot open files here, because this server has no computers for them."
    : null;
}

function AttachButton({
  whyNot,
  onChoose,
}: {
  whyNot: string | null;
  onChoose: (files: Array<File>) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const label = whyNot ? `Add files. ${whyNot}` : "Add files";
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        aria-label="Files to add"
        onChange={({ target }) => {
          onChoose([...(target.files ?? [])]);
          // Choosing the same file again is a change too.
          target.value = "";
        }}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        title={label}
        disabled={whyNot !== null}
        focusableWhenDisabled
        className="rounded-full text-muted-foreground"
        onClick={() => {
          input.current?.click();
        }}
      >
        <Paperclip aria-hidden />
      </Button>
    </>
  );
}
