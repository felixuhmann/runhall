import type { ModelChoices, PickedModel } from "@company/shared";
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

const keyOf = ({ connectionId, model }: PickedModel) => `${connectionId}/${model}`;

export const offeredBy = (choices: ModelChoices | undefined): Array<PickedModel> =>
  (choices?.endpoints ?? []).flatMap(({ id, models }) =>
    models.map((model) => ({ connectionId: id, model })),
  );

/** What a new agent starts with: the owner's default, or the only one there is. */
export function startingModel(choices: ModelChoices | undefined): PickedModel | null {
  const offered = offeredBy(choices);
  return choices?.default ?? (offered.length === 1 ? offered[0] : undefined) ?? null;
}

/** The model, with its endpoint when there are several, because two can offer the same one. */
function nameOf({ endpoints }: ModelChoices, { connectionId, model }: PickedModel) {
  const endpoint = endpoints.length > 1 && endpoints.find(({ id }) => id === connectionId);
  return endpoint ? `${model} · ${endpoint.name}` : model;
}

/** The model a thread runs on, without a way to change it. */
export function ModelName({ choices, value }: { choices: ModelChoices; value: PickedModel }) {
  const name = nameOf(choices, value);
  return (
    <span
      title={name}
      className="flex min-w-0 items-center gap-1.5 px-2 text-sm text-muted-foreground"
    >
      <ModelIcon name={value.model} />
      <span className="truncate">{name}</span>
    </span>
  );
}

/**
 * Endpoints on the left, or above on a phone, the models of the chosen one on the right, and one search over all. Left and
 * Right move between the two lists. With a single model there is nothing to pick.
 */
export function ModelPicker({
  choices,
  value,
  isField = false,
  onOpen,
  onChange,
}: {
  choices: ModelChoices;
  value: PickedModel | null;
  /** Looks like the other controls of a form. */
  isField?: boolean;
  /** Reads the choices again. The owner may have changed them since. */
  onOpen: () => void;
  onChange: (model: PickedModel) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const all = offeredBy(choices);
  const [only] = all;
  if (!only) {
    return null;
  }
  const name = value ? nameOf(choices, value) : "Pick a model";
  if (all.length === 1 && value && keyOf(only) === keyOf(value)) {
    return <ModelName choices={choices} value={only} />;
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
        {value ? <ModelIcon name={value.model} /> : null}
        <span className="truncate">{name}</span>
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
  value: PickedModel | null;
  onPick: (model: PickedModel) => void;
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
      <div className="flex min-h-0 flex-1 flex-col pt-1 sm:flex-row">
        {hasColumns ? (
          // A list of its own, so that Up and Down stay within the models until Left.
          <Command
            value={endpoint?.id ?? ""}
            disablePointerSelection
            label="Endpoints"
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
