import type { AskModel, ModelChoices } from "@company/shared";
import { ChevronDown } from "lucide-react";
import { useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { ModelIcon } from "@/components/model-icon";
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

const keyOf = ({ connectionId, model }: AskModel) => `${connectionId}/${model}`;

/** The model a thread runs on, without a way to change it. */
export function ModelName({ model }: { model: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 px-2 text-sm text-muted-foreground">
      <ModelIcon name={model} />
      <span className="truncate">{model}</span>
    </span>
  );
}

/**
 * Endpoints on the left, the models of the chosen one on the right, and one search over all. Left and
 * Right move between the two lists. With a single model there is nothing to pick.
 */
export function ModelPicker({
  choices,
  value,
  onOpen,
  onChange,
}: {
  choices: ModelChoices;
  value: AskModel | null;
  /** Reads the choices again. The owner may have changed them since. */
  onOpen: () => void;
  onChange: (model: AskModel) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const all = choices.endpoints.flatMap(({ id, models }) =>
    models.map((model) => ({ connectionId: id, model })),
  );
  const [only] = all;
  if (!only) {
    return null;
  }
  if (all.length === 1 && value && keyOf(only) === keyOf(value)) {
    return <ModelName model={only.model} />;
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
            variant="ghost"
            size="sm"
            aria-label={value ? `Model: ${value.model}` : "Pick a model"}
            className="min-w-0 rounded-full text-muted-foreground"
          />
        }
      >
        {value ? <ModelIcon name={value.model} /> : null}
        <span className="truncate">{value?.model ?? "Pick a model"}</span>
        <ChevronDown aria-hidden data-icon="inline-end" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="top"
        className="w-[34rem] max-w-(--available-width) gap-0 p-0"
      >
        <Lists
          choices={choices}
          value={value}
          onPick={(model) => {
            onChange(model);
            setIsOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

function Lists({
  choices,
  value,
  onPick,
}: {
  choices: ModelChoices;
  value: AskModel | null;
  onPick: (model: AskModel) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState(value?.connectionId);
  const [isOnEndpoints, setIsOnEndpoints] = useState(false);
  const [highlighted, setHighlighted] = useState(value ? keyOf(value) : "");
  const words = query.trim().toLowerCase();
  const shown = choices.endpoints.flatMap(({ id, name, models }) => {
    const matches = name.toLowerCase().includes(words)
      ? models
      : models.filter((model) => model.toLowerCase().includes(words));
    return matches.length > 0 ? [{ id, name, models: matches }] : [];
  });
  const endpoint = shown.find(({ id }) => id === chosen) ?? shown[0];
  const hasColumns = choices.endpoints.length > 1;

  const choose = (id: string) => {
    const next = shown.find((each) => each.id === id);
    setChosen(id);
    const current = value?.connectionId === id ? value.model : next?.models[0];
    setHighlighted(current === undefined ? "" : keyOf({ connectionId: id, model: current }));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!hasColumns || !endpoint) {
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (isOnEndpoints && step) {
      const index = shown.indexOf(endpoint) + step;
      choose((shown[(index + shown.length) % shown.length] ?? endpoint).id);
    } else if (isOnEndpoints && (event.key === "ArrowRight" || event.key === "Enter")) {
      setIsOnEndpoints(false);
    } else if (event.key === "ArrowLeft" && input.current?.selectionStart === 0) {
      setIsOnEndpoints(true);
    } else {
      return;
    }
    event.preventDefault();
  };

  return (
    <Command
      shouldFilter={false}
      value={isOnEndpoints ? "" : highlighted}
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
      <div className="flex min-h-0 flex-1 pt-1">
        {hasColumns ? (
          // A list of its own, so that Up and Down stay within the models until Left.
          <Command
            value={endpoint?.id ?? ""}
            disablePointerSelection
            label="Endpoints"
            className="h-auto w-36 shrink-0 rounded-none! border-r p-0 pr-1 sm:w-44"
          >
            <CommandList className="max-h-none">
              {shown.map(({ id, name, models }) => (
                <CommandItem
                  key={id}
                  value={id}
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
        <CommandList className="max-h-none min-w-0 flex-1 pl-1">
          <CommandEmpty>No model matches.</CommandEmpty>
          {endpoint?.models.map((model) => {
            const pick = { connectionId: endpoint.id, model };
            const key = keyOf(pick);
            return (
              <CommandItem
                key={key}
                value={key}
                data-checked={value !== null && keyOf(value) === key}
                onSelect={() => {
                  onPick(pick);
                }}
              >
                <ModelIcon name={model} />
                <span className="truncate">{model}</span>
                {choices.default && keyOf(choices.default) === key ? (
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
