import { endpoints, isToChoose, movesInWords } from "@company/shared";
import type { CustomerKind, CustomerName, MergePreview, MergeProperty } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, Merge } from "lucide-react";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { FirstOptions } from "@/components/common/first-options";
import { CancelButton } from "@/components/common/form-dialog";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { companiesQuery, contactsQuery, mergeQuery } from "@/features/customers/api/queries";
import { customerPath, manyCustomers } from "@/features/customers/model/customers";
import { customerIcon } from "@/features/deals/parts/icons";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { useChange } from "@/lib/api/use-change";
import { formatNames } from "@/lib/format/names";

/** Makes this one and another one that someone picks a single one. */
export function MergeDialog({
  kind,
  customer,
  onClose,
}: {
  kind: CustomerKind;
  customer: CustomerName;
  onClose: () => void;
}) {
  const [other, setOther] = useState<CustomerName | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={() => {
        if (!isSaving) {
          onClose();
        }
      }}
    >
      <DialogContent
        className="max-h-svh overflow-y-auto wrap-anywhere sm:max-w-2xl"
        showCloseButton={!isSaving}
      >
        <DialogHeader>
          <DialogTitle>
            {other ? `Merge two ${manyCustomers[kind]}` : `Merge ${customer.name} with`}
          </DialogTitle>
          <DialogDescription>
            {other
              ? "One stays, and everything of the other one goes to it. This cannot be undone."
              : `Pick the other ${kind}. You see both side by side next.`}
          </DialogDescription>
        </DialogHeader>
        {other ? (
          <BothOf kind={kind} two={[customer, other]} onSaving={setIsSaving} onClose={onClose} />
        ) : (
          <Others kind={kind} without={customer.id} onChoose={setOther} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Others({
  kind,
  without,
  onChoose,
}: {
  kind: CustomerKind;
  without: string;
  onChoose: (other: CustomerName) => void;
}) {
  const { workspace } = useShell();
  const companies = useQuery({ ...companiesQuery(workspace.id), enabled: kind === "company" });
  const contacts = useQuery({ ...contactsQuery(workspace.id), enabled: kind === "contact" });
  const [text, setText] = useState("");
  const wanted = text.trim().toLowerCase();
  const all =
    kind === "company"
      ? companies.data?.map(({ id, name, domain }) => ({ id, name, note: domain ?? "" }))
      : contacts.data?.map(({ id, name, company, emails: [email] }) => ({
          id,
          name,
          note: [company?.name, email].filter(Boolean).join(" · "),
        }));
  const fitting =
    all?.filter(
      ({ id, name, note }) => id !== without && `${name} ${note}`.toLowerCase().includes(wanted),
    ) ?? [];
  const Icon = customerIcon[kind];
  return (
    <Command shouldFilter={false} label={manyCustomers[kind]}>
      <CommandInput value={text} onValueChange={setText} placeholder={`Find a ${kind}…`} />
      <CommandList>
        <CommandEmpty>{all ? `No other ${kind} matches.` : "Loading…"}</CommandEmpty>
        <CommandGroup>
          <FirstOptions options={fitting}>
            {({ id, name, note }) => (
              <CommandItem
                key={id}
                value={id}
                onSelect={() => {
                  onChoose({ id, name });
                }}
              >
                <Icon aria-hidden />
                <span className="truncate">{name}</span>
                <span className="truncate text-muted-foreground">{note}</span>
              </CommandItem>
            )}
          </FirstOptions>
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

function BothOf({
  kind,
  two: [one, another],
  onSaving,
  onClose,
}: {
  kind: CustomerKind;
  two: [CustomerName, CustomerName];
  onSaving: (isSaving: boolean) => void;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [isSwapped, setIsSwapped] = useState(false);
  /** The properties for which the value of the other one counts. */
  const [take, setTake] = useState<Array<string>>([]);
  const [stays, other] = isSwapped ? [another, one] : [one, another];
  const query = useQuery(mergeQuery(workspace.id, { kind, id: stays.id }, other.id));
  const merge = useChange(
    workspace.id,
    ({ state, properties }: MergePreview): Promise<CustomerName> => {
      const [target, input] = [
        { workspaceId: workspace.id, otherId: other.id },
        { state, take: properties.flatMap((it) => (take.includes(it.key) ? [it.key] : [])) },
      ];
      return kind === "company"
        ? call(endpoints.mergeCompanies, { ...target, companyId: stays.id }, input)
        : call(endpoints.mergeContacts, { ...target, contactId: stays.id }, input);
    },
  );
  const change = (next: Array<string>) => {
    setTake(next);
    merge.reset();
  };
  const save = (preview: MergePreview) => {
    onSaving(true);
    merge.mutate(preview, {
      onSuccess: (made) => {
        toast.success(`${other.name} is part of ${made.name} now.`);
        onClose();
        void navigate(customerPath(workspace.id, { kind, id: made.id }), { replace: true });
      },
      onSettled: () => {
        onSaving(false);
      },
    });
  };
  return (
    <Loaded query={query}>
      {(preview) => (
        <>
          <fieldset disabled={merge.isPending} className="grid gap-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <p className="min-w-0 flex-1 basis-48">
                <span className="font-medium">{preview.stays.name}</span> stays.{" "}
                <span className="font-medium">{preview.other.name}</span> becomes part of it.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setIsSwapped(!isSwapped);
                  change([]);
                }}
              >
                <ArrowLeftRight aria-hidden data-icon="inline-start" />
                Swap
              </Button>
            </div>
            <Properties preview={preview} take={take} onChange={change} />
            <Rest preview={preview} />
          </fieldset>
          {merge.error ? (
            <ErrorText>
              {codeOf(merge.error) === "changed_elsewhere"
                ? "Someone changed one of the two just now. Look at them again, then merge."
                : explain(merge.error)}
            </ErrorText>
          ) : null}
          <DialogFooter>
            <CancelButton isSaving={merge.isPending} />
            <PendingButton
              icon={Merge}
              variant="destructive"
              pending={merge.isPending}
              onClick={() => {
                save(preview);
              }}
            >
              Merge
            </PendingButton>
          </DialogFooter>
        </>
      )}
    </Loaded>
  );
}

/** On a narrow screen the name stands above the two values. */
const Row = ({ name, children }: { name: ReactNode; children: ReactNode }) => (
  <div className="grid gap-x-3 gap-y-1 px-3 py-2 sm:grid-cols-5">
    {name}
    <div className="min-w-0 sm:col-span-4">{children}</div>
  </div>
);

const Properties = ({
  preview: { stays, other, properties },
  take,
  onChange,
}: {
  preview: MergePreview;
  take: Array<string>;
  onChange: (take: Array<string>) => void;
}) => (
  <div className="grid divide-y rounded-lg border text-sm">
    <Row name={<span className="max-sm:hidden" />}>
      <div className="grid grid-cols-2 gap-2 font-medium">
        <span>{stays.name}</span>
        <span>{other.name}</span>
      </div>
    </Row>
    {properties.map((property) => (
      <Property
        key={property.key}
        property={property}
        isTaken={take.includes(property.key)}
        onChange={(isTaken) => {
          const others = take.filter((key) => key !== property.key);
          onChange(isTaken ? [...others, property.key] : others);
        }}
      />
    ))}
  </div>
);

function Property({
  property,
  isTaken,
  onChange,
}: {
  property: MergeProperty;
  isTaken: boolean;
  onChange: (isTaken: boolean) => void;
}) {
  const id = useId();
  const { label, stays, other } = property;
  const name = (
    <span id={id} className="text-muted-foreground">
      {label}
    </span>
  );
  return (
    <Row name={name}>
      {isToChoose(property) ? (
        <RadioGroup
          aria-labelledby={id}
          className="grid-cols-2"
          value={isTaken ? "other" : "stays"}
          onValueChange={(next) => {
            onChange(next === "other");
          }}
        >
          {(["stays", "other"] as const).map((side) => (
            <div key={side} className="flex min-w-0 items-start gap-2">
              <RadioGroupItem id={`${id}-${side}`} value={side} />
              <Label htmlFor={`${id}-${side}`} className="min-w-0 wrap-anywhere">
                {property[side]}
              </Label>
            </div>
          ))}
        </RadioGroup>
      ) : (
        <div role="group" aria-labelledby={id} className="grid grid-cols-2 gap-2">
          <span>{stays ?? "–"}</span>
          <span>{other ?? "–"}</span>
        </div>
      )}
    </Row>
  );
}

/** What nobody chooses. */
function Rest({ preview }: { preview: MergePreview }) {
  const { stays, other, agents } = preview;
  const moves = movesInWords(preview);
  return (
    <div className="grid gap-1 text-sm text-muted-foreground">
      <p>
        {moves.length > 0
          ? `${formatNames(moves)} of ${other.name} ${moves.length === 1 && moves[0]?.startsWith("1 ") ? "goes" : "go"} to ${stays.name}. `
          : ""}
        What only one of them has is kept, and so are the labels, addresses, links and followers of
        both. Old links to {other.name} open {stays.name}.
      </p>
      {agents.length > 0 ? (
        <p>
          {formatNames(agents)} {agents.length === 1 ? "works" : "work"} on both. The thread about{" "}
          {stays.name} stays the one for it, and the one about {other.name} becomes an ordinary
          thread.
        </p>
      ) : null}
    </div>
  );
}
