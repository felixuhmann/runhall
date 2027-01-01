import type { UseQueryResult } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { Fragment, useState } from "react";
import type { ReactNode } from "react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, Loading } from "@/components/common/feedback";
import { pickerTrigger } from "@/components/common/picker";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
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

/** Such a box that keeps what someone typed. `children` draws what fits it. */
export function SearchList({
  empty,
  children,
  ...words
}: {
  label: string;
  placeholder: string;
  empty: (typed: string) => string;
  children: (typed: string) => ReactNode;
}) {
  const [text, setText] = useState("");
  const typed = text.trim();
  return (
    <SearchBox {...words} text={text} onText={setText} empty={empty(typed)}>
      {children(typed)}
    </SearchBox>
  );
}

/** A button that opens such a list. `pick` comes from `usePick`. */
export function SearchPicker({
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
}) {
  const [timesOpened, setTimesOpened] = useState(0);
  return (
    <Popover
      open={isOpen}
      onOpenChange={(next) => {
        if (next) {
          setTimesOpened(timesOpened + 1);
        }
        onOpenChange(next);
      }}
    >
      <PopoverTrigger render={<Button {...pickerTrigger(label, name, isPlain)} />}>
        {icon}
        <span className="truncate">{name}</span>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label={label}>
        {/* The list of last time stays until it has faded out, with what someone typed in it. */}
        <Fragment key={timesOpened}>{children}</Fragment>
      </PopoverContent>
    </Popover>
  );
}

function NoData({
  query: { error, isFetching, refetch },
  failed,
}: {
  query: Pick<UseQueryResult, "error" | "isFetching" | "refetch">;
  failed: string;
}) {
  if (!error) {
    return <Loading />;
  }
  return (
    <div className="grid justify-items-start gap-3 p-4">
      <ErrorText>{failed}</ErrorText>
      <PendingButton icon={RotateCcw} pending={isFetching} onClick={() => void refetch()}>
        Try again
      </PendingButton>
    </div>
  );
}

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
    {data ? children(data) : <NoData query={{ error, isFetching, refetch }} failed={failed} />}
  </CommandDialog>
);
