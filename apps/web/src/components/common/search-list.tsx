import type { UseQueryResult } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, Loading } from "@/components/common/feedback";
import { FirstOptions } from "@/components/common/first-options";
import { pickerTrigger } from "@/components/common/picker";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/** One line to choose. `note` stands paler behind its name. */
export const SearchOption = ({
  value,
  icon,
  note,
  isChosen,
  onChoose,
  children,
}: {
  value: string;
  icon: ReactNode;
  note?: string | undefined;
  isChosen?: boolean;
  onChoose: () => void;
  children: ReactNode;
}) => (
  <CommandItem value={value} data-checked={isChosen} onSelect={onChoose}>
    {icon}
    <span className="truncate">{children}</span>
    {note === undefined ? null : <span className="truncate text-muted-foreground">{note}</span>}
  </CommandItem>
);

/** A box to type in, and below it whatever the feature found for that. */
export const SearchBox = ({
  label,
  placeholder,
  text,
  onText,
  empty,
  footer,
  children,
}: {
  label: string;
  placeholder: string;
  text: string;
  onText: (text: string) => void;
  /** Stands there while nothing is found. */
  empty: string;
  footer?: ReactNode;
  children: ReactNode;
}) => (
  <Command shouldFilter={false} label={label}>
    <CommandInput value={text} onValueChange={onText} placeholder={placeholder} />
    <CommandList>
      <CommandEmpty>{empty}</CommandEmpty>
      {children}
    </CommandList>
    {footer}
  </Command>
);

/** Finds one of many. It draws the first of them and says how many more there are. */
export function SearchList<Option>({
  label,
  placeholder,
  empty,
  find,
  first,
  last,
  more,
  children,
}: {
  label: string;
  placeholder: string;
  empty: (typed: string) => string;
  /** Gets what someone typed in small letters. */
  find: (wanted: string) => Array<Option>;
  /** Stands above them until someone types, such as the way to choose none. */
  first?: ReactNode;
  /** Stands below them, such as the way to create what someone typed. */
  last?: (typed: string) => ReactNode;
  /** Groups below this one. */
  more?: ReactNode;
  children: (option: Option) => ReactNode;
}) {
  const [text, setText] = useState("");
  const typed = text.trim();
  return (
    <SearchBox
      label={label}
      placeholder={placeholder}
      text={text}
      onText={setText}
      empty={empty(typed)}
    >
      <CommandGroup>
        {typed === "" ? first : null}
        <FirstOptions options={find(typed.toLowerCase())}>{children}</FirstOptions>
        {last?.(typed)}
      </CommandGroup>
      {more}
    </SearchBox>
  );
}

/** A button that opens such a list. `pick` comes from `usePick`. */
export const SearchPicker = ({
  label,
  name,
  icon,
  isPlain,
  pick: { isOpen, onOpenChange },
  children,
}: {
  label: string;
  /** What is chosen now. */
  name: string;
  icon: ReactNode;
  isPlain: boolean;
  pick: { isOpen: boolean; onOpenChange: (isOpen: boolean) => void };
  children: ReactNode;
}) => (
  <Popover open={isOpen} onOpenChange={onOpenChange}>
    <PopoverTrigger render={<Button {...pickerTrigger(label, name, isPlain)} />}>
      {icon}
      <span className="truncate">{name}</span>
    </PopoverTrigger>
    <PopoverContent align="start" aria-label={label}>
      {children}
    </PopoverContent>
  </Popover>
);

/** A dialog around such a list, which says when what it chooses from did not load. */
export const SearchDialog = <Data,>({
  title,
  description,
  query: { data, error, isFetching, refetch },
  failed,
  onClose,
  children,
}: {
  title: string;
  description: string;
  query: Pick<UseQueryResult<Data>, "data" | "error" | "isFetching" | "refetch">;
  failed: string;
  onClose: () => void;
  children: (data: Data) => ReactNode;
}) => (
  <CommandDialog open onOpenChange={onClose} title={title} description={description}>
    {data ? (
      children(data)
    ) : error ? (
      <div className="grid justify-items-start gap-3 p-4">
        <ErrorText>{failed}</ErrorText>
        <PendingButton icon={RotateCcw} pending={isFetching} onClick={() => void refetch()}>
          Try again
        </PendingButton>
      </div>
    ) : (
      <Loading />
    )}
  </CommandDialog>
);
