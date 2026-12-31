import { modelKey } from "@company/shared";
import type { PickedModel, ThreadModel } from "@company/shared";
import { ChevronDown } from "lucide-react";
import { useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { ModelSource } from "@/features/models/model/sources";
import { nameOfSource, has, titleIn } from "@/features/models/model/sources";
import { ModelIcon } from "@/features/models/parts/model-icon";

/** The names of a coding tool do not always say who made them. */
const iconOf = (value: ThreadModel) =>
  "deviceId" in value ? `${value.harness} ${value.model}` : value.model;

/** The model a thread runs on, without a way to change it. */
export function ModelName({ sources, value }: { sources: Array<ModelSource>; value: ThreadModel }) {
  const name = nameOfSource(sources, value);
  return (
    <span
      title={name}
      className="flex min-w-0 items-center gap-1.5 px-2 text-sm text-muted-foreground"
    >
      <ModelIcon name={iconOf(value)} />
      <span className="truncate">{name}</span>
    </span>
  );
}

/**
 * Endpoints and devices on the left, or above on a phone, the models of the chosen one on the right,
 * and one search over all. Left and Right move between the two lists. With a single model there is
 * nothing to pick, but the lists still say who pays for one on a device and whether it is offline.
 */
export function ModelPicker<Picked extends ThreadModel>({
  sources,
  preferred,
  value,
  hint,
  isField = false,
  onOpen,
  onChange,
}: {
  sources: Array<ModelSource<Picked>>;
  /** The default of the workspace. */
  preferred: PickedModel | null;
  value: Picked | null;
  /** Stands below the models. */
  hint?: string | undefined;
  /** Looks like the other controls of a form. */
  isField?: boolean;
  /** Reads the choices again. The owner may have changed them since. */
  onOpen: () => void;
  onChange: (model: Picked) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const all = sources.flatMap(({ models }) => models);
  const [only] = all;
  if (sources.length === 0 && !hint) {
    return null;
  }
  const name = value ? nameOfSource(sources, value) : "Pick a model";
  if (
    only &&
    !hint &&
    all.length === 1 &&
    value &&
    modelKey(only) === modelKey(value) &&
    sources.every(({ note }) => note === null)
  ) {
    return <ModelName sources={sources} value={only} />;
  }
  return (
    <Popover
      open={isOpen}
      onOpenChange={(next) => {
        setIsOpen(next);
        if (next) {
          onOpen();
        }
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant={isField ? "outline" : "ghost"}
            size={isField ? "default" : "sm"}
            aria-label={value ? `Model: ${name}` : name}
            className={
              isField
                ? "w-fit max-w-full min-w-0"
                : "min-w-0 shrink rounded-full text-muted-foreground"
            }
          />
        }
      >
        {value ? <ModelIcon name={iconOf(value)} /> : null}
        <span className="truncate">{name}</span>
        <ChevronDown aria-hidden data-icon="inline-end" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="top"
        className="w-[34rem] max-w-(--available-width) gap-0 p-0"
      >
        <Lists
          sources={sources}
          preferred={preferred}
          value={value}
          onPick={(model) => {
            onChange(model);
            setIsOpen(false);
          }}
        />
        {hint ? <p className="border-t px-3 py-2 text-xs text-muted-foreground">{hint}</p> : null}
      </PopoverContent>
    </Popover>
  );
}

function Lists<Picked extends ThreadModel>({
  sources,
  preferred,
  value,
  onPick,
}: {
  sources: Array<ModelSource<Picked>>;
  preferred: PickedModel | null;
  value: Picked | null;
  onPick: (model: Picked) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState(
    value ? sources.find((source) => has(source, value))?.id : undefined,
  );
  const [isOnSources, setIsOnSources] = useState(false);
  const [highlighted, setHighlighted] = useState(value ? modelKey(value) : "");
  const words = query.trim().toLowerCase();
  const shown = sources.flatMap((source) => {
    const matches = source.name.toLowerCase().includes(words)
      ? source.models
      : source.models.filter((it) =>
          `${it.model} ${titleIn(source, it)}`.toLowerCase().includes(words),
        );
    // One without models stays, because its note says why.
    return matches.length > 0 || (!words && source.models.length === 0)
      ? [{ ...source, models: matches }]
      : [];
  });
  const source = shown.find(({ id }) => id === chosen) ?? shown[0];
  const hasColumns = sources.length > 1;

  const choose = (id: string) => {
    const next = shown.find((each) => each.id === id);
    setChosen(id);
    const current = value && next && has(next, value) ? value : next?.models[0];
    setHighlighted(current ? modelKey(current) : "");
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!hasColumns || !source) {
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (isOnSources && step) {
      const index = shown.indexOf(source) + step;
      choose((shown[(index + shown.length) % shown.length] ?? source).id);
    } else if (isOnSources && (event.key === "ArrowRight" || event.key === "Enter")) {
      setIsOnSources(false);
    } else if (event.key === "ArrowLeft" && input.current?.selectionStart === 0) {
      setIsOnSources(true);
    } else {
      return;
    }
    event.preventDefault();
  };

  return (
    <Command
      shouldFilter={false}
      value={isOnSources ? "" : highlighted}
      onValueChange={setHighlighted}
      onKeyDown={onKeyDown}
      label="Models"
      className="max-h-[min(24rem,60vh)]"
    >
      <CommandInput
        ref={input}
        value={query}
        onValueChange={setQuery}
        placeholder="Search models"
        aria-label="Search models"
      />
      <div className="flex min-h-0 flex-1 flex-col pt-1 sm:flex-row">
        {hasColumns ? (
          // A list of its own, so that Up and Down stay within the models until Left.
          <Command
            value={source?.id ?? ""}
            disablePointerSelection
            label="Endpoints and devices"
            className="h-auto shrink-0 rounded-none! border-b p-0 pb-1 sm:w-44 sm:border-r sm:border-b-0 sm:pr-1 sm:pb-0"
          >
            <CommandList className="max-h-none max-sm:**:[[cmdk-list-sizer]]:flex">
              {shown.map(({ id, name, models }) => (
                <CommandItem
                  key={id}
                  value={id}
                  title={name}
                  className="max-sm:max-w-44"
                  onSelect={() => {
                    choose(id);
                    input.current?.focus();
                  }}
                >
                  <span className="truncate">{name}</span>
                  <span className="ml-auto text-xs text-muted-foreground">{models.length}</span>
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        ) : null}
        <CommandList className="max-h-none min-w-0 flex-1 max-sm:pt-1 sm:pl-1">
          {source || sources.length === 0 ? null : <CommandEmpty>No model matches.</CommandEmpty>}
          {source?.note ? (
            <p className="px-2 py-1.5 text-xs text-muted-foreground">{source.note}</p>
          ) : null}
          {source?.models.map((pick) => {
            const key = modelKey(pick);
            return (
              <CommandItem
                key={key}
                value={key}
                data-checked={value !== null && modelKey(value) === key}
                onSelect={() => {
                  onPick(pick);
                }}
              >
                <ModelIcon name={iconOf(pick)} />
                <span className="truncate">{titleIn(source, pick)}</span>
                {preferred && modelKey(preferred) === key ? (
                  <Badge variant="secondary">Default</Badge>
                ) : null}
              </CommandItem>
            );
          })}
        </CommandList>
      </div>
    </Command>
  );
}
