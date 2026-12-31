import { endpoints } from "@company/shared";
import { useMutation } from "@tanstack/react-query";
import type { EditorEvents } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { cn } from "cn";
import {
  ArrowLeft,
  Check,
  Languages,
  Minimize2,
  RotateCcw,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Textarea } from "@/components/ui/textarea";
import { diffLines, passageIn, rangeIn, replacePassage } from "@/features/editor/model/passage";
import { useShell } from "@/hooks/use-shell";
import { Refusal, call } from "@/lib/api/call";
import { explain } from "@/lib/messages";
import { COMMANDS } from "./commands.ts";
import type { TextSession } from "./commands.ts";
import { keyText } from "./keys.tsx";
import { BarSeparator } from "./toolbar.tsx";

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

const signs = { same: "", added: "+", removed: "−" };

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
  const { workspace } = useShell();
  const [passage] = useState(() => passageIn(editor.state));
  const [instruction, setInstruction] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const accept = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController>(null);

  const { mutate, data, error, isPending, reset } = useMutation({
    mutationFn: async (wanted: string) => {
      if (!passage) {
        return null;
      }
      request.current = new AbortController();
      const { text } = await call(
        endpoints.rewriteText,
        { workspaceId: workspace.id, pageId },
        { text: passage.text, instruction: wanted },
        request.current.signal,
      );
      if (!replacePassage(editor.state, passage, text)) {
        throw new Refusal("model_failed");
      }
      return { before: passage.text, after: text.trim() };
    },
  });

  const close = () => {
    onClose();
    editor.view.focus();
  };
  const run = (wanted: string) => {
    if (wanted.trim() && !isPending) {
      mutate(wanted.trim());
    }
  };
  const tellMenu = (what: "show" | "updatePosition") => {
    editor.view.dispatch(editor.state.tr.setMeta(menu, what));
  };

  const appear = useEffectEvent(() => {
    tellMenu("show");
    // Once the palette, if this was chosen there, gave the focus back to the text.
    requestAnimationFrame(() => box.current?.focus({ preventScroll: true }));
  });
  // The passage is only right for the text and the selection it was taken from.
  const follow = useEffectEvent(({ transaction }: EditorEvents["transaction"]) => {
    if (transaction.docChanged || transaction.selectionSet) {
      onClose();
    }
  });
  useEffect(() => {
    appear();
    editor.on("transaction", follow);
    return () => {
      editor.off("transaction", follow);
      request.current?.abort();
    };
  }, [editor]);

  const resize = useEffectEvent(() => {
    tellMenu("updatePosition");
    (data ? accept : box).current?.focus({ preventScroll: true });
  });
  useEffect(() => {
    resize();
  }, [data, error]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };

  if (data && passage) {
    return (
      <div
        role="group"
        aria-label="AI proposal"
        className="flex w-[min(26rem,calc(100vw-2rem))] flex-col gap-2 p-1"
        onKeyDown={onKeyDown}
      >
        <div className="flex items-center justify-between gap-2">
          <Heading>AI proposal</Heading>
          <Button variant="link" size="sm" className="h-7 text-muted-foreground" onClick={reset}>
            <RotateCcw aria-hidden data-icon="inline-start" />
            Try again
          </Button>
        </div>
        <div className="max-h-60 overflow-y-auto rounded-md border p-2 text-xs leading-relaxed">
          {diffLines(data.before, data.after).map(({ kind, text }, index) => (
            <div
              // Lines can repeat, and the list never changes.
              // oxlint-disable-next-line react/no-array-index-key
              key={index}
              className={cn(
                "flex gap-2 px-1 py-0.5 wrap-anywhere whitespace-pre-wrap",
                kind === "added" &&
                  "bg-emerald-500/10 text-emerald-900 dark:bg-emerald-400/10 dark:text-emerald-100",
                kind === "removed" && "bg-destructive/10 text-destructive",
              )}
            >
              <span aria-hidden className="w-3 shrink-0 text-center font-mono opacity-60">
                {signs[kind]}
              </span>
              <LineText kind={kind}>{text || "\u00A0"}</LineText>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={close}>
            <X data-icon="inline-start" aria-hidden />
            Discard
          </Button>
          <Button
            ref={accept}
            size="sm"
            onClick={() => {
              const tr = replacePassage(editor.state, passage, data.after);
              if (tr) {
                editor.view.dispatch(tr.scrollIntoView());
              }
              close();
            }}
          >
            <Check data-icon="inline-start" aria-hidden />
            Accept
          </Button>
        </div>
      </div>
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
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Back to formatting"
          title="Back to formatting"
          onClick={close}
        >
          <ArrowLeft aria-hidden />
        </Button>
        <Heading>Ask AI</Heading>
      </div>
      <div className="flex flex-wrap gap-1">
        {presets.map(({ label, instruction: wanted, icon: Icon }) => (
          <Button
            key={label}
            variant="outline"
            size="xs"
            className="rounded-full"
            disabled={isPending}
            onClick={() => {
              setInstruction(wanted);
              if (wanted === TRANSLATE) {
                box.current?.focus();
              } else {
                run(wanted);
              }
            }}
          >
            <Icon data-icon="inline-start" aria-hidden />
            {label}
          </Button>
        ))}
      </div>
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

const Heading = ({ children }: { children: string }) => (
  <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
    <Sparkles aria-hidden className="size-3.5" />
    {children}
  </span>
);

/** Says to a screen reader what the colors show. */
function LineText({ kind, children }: { kind: keyof typeof signs; children: string }) {
  switch (kind) {
    case "added":
      return <ins className="flex-1 no-underline">{children}</ins>;
    case "removed":
      return <del className="flex-1">{children}</del>;
    case "same":
      return <span className="flex-1">{children}</span>;
  }
}
