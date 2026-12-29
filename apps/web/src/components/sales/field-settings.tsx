import { endpoints, fieldTypeName, salesKind } from "@company/shared";
import type {
  ChangeSalesSettingsInput,
  FieldChoice,
  FieldValues,
  SalesField,
  SalesKind,
} from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Circle, List, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Confirm } from "@/components/confirm";
import { ErrorText, Loaded } from "@/components/feedback";
import { FieldIcon } from "@/components/sales/icons";
import { NameDialog } from "@/components/sales/name-dialog";
import { NewFieldDialog } from "@/components/sales/new-field-dialog";
import { OrderedList } from "@/components/sales/ordered-list";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useFields } from "@/hooks/use-fields";
import { describeRefusal, useIsSalesEditor, useSettingsChange } from "@/hooks/use-sales-settings";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api";
import { countRecords, customerViewName, manyCustomers } from "@/lib/customers";
import { companiesQuery, contactsQuery, dealsQuery, useChange } from "@/lib/queries";

/** The values of every company, contact or deal. Undefined until they are here. */
function useValues(kind: SalesKind): Array<FieldValues> | undefined {
  const { workspace } = useShell();
  const deals = useQuery({ ...dealsQuery(workspace.id), enabled: kind === "deal" });
  const companies = useQuery({ ...companiesQuery(workspace.id), enabled: kind === "company" });
  const contacts = useQuery({ ...contactsQuery(workspace.id), enabled: kind === "contact" });
  const rows = { deal: deals.data?.deals, company: companies.data, contact: contacts.data }[kind];
  return rows?.map(({ fields }) => fields);
}
type Values = ReturnType<typeof useValues>;

export function Fields() {
  const isEditor = useIsSalesEditor();
  const [kind, setKind] = useState<SalesKind>("deal");
  const { query, fields } = useFields(kind);
  const values = useValues(kind);
  /** The field whose choices are shown. */
  const [openId, setOpenId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const open = fields.find(({ id }) => id === openId);
  const close = () => {
    setIsAdding(false);
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="wrap-anywhere">
          {open ? `Choices of ${open.name}` : "Fields"}
        </CardTitle>
        <CardDescription>
          {open
            ? "What people and agents can choose, in this order."
            : "What your team wants to know besides the usual. Everyone and every agent can fill them in."}
          {isEditor ? null : " Only the owner and admins can change them."}
        </CardDescription>
        {isEditor ? (
          <CardAction>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setIsAdding(true);
              }}
            >
              <Plus aria-hidden data-icon="inline-start" />
              {open ? "New choice" : "New field"}
            </Button>
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 gap-3">
          {open ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                className="justify-self-start"
                onClick={() => {
                  setOpenId(null);
                }}
              >
                <ArrowLeft aria-hidden data-icon="inline-start" />
                All fields
              </Button>
              <Choices field={open} values={values} />
            </>
          ) : (
            <>
              <Tabs
                value={kind}
                onValueChange={(next) => {
                  setKind(salesKind.catch(kind).parse(next));
                }}
              >
                <TabsList aria-label="Fields of">
                  {(["deal", "company", "contact"] as const).map((each) => (
                    <TabsTrigger key={each} value={each}>
                      {customerViewName[each].all}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
              <Loaded query={query}>
                {() => <FieldList kind={kind} fields={fields} values={values} onOpen={setOpenId} />}
              </Loaded>
            </>
          )}
        </div>
      </CardContent>
      {isAdding && open ? <NewChoice field={open} onClose={close} /> : null}
      {isAdding && !open ? <NewFieldDialog kind={kind} onClose={close} /> : null}
    </Card>
  );
}

type Asking<Item> = { what: "rename" | "delete"; item: Item };

function FieldList({
  kind,
  fields,
  values,
  onOpen,
}: {
  kind: SalesKind;
  fields: Array<SalesField>;
  values: Values;
  onOpen: (id: string) => void;
}) {
  const { mutate, isPending, error } = useSettingsChange();
  const [asking, setAsking] = useState<Asking<SalesField> | null>(null);
  const usedBy = ({ id }: SalesField) => values?.filter((each) => each[id] !== undefined).length;
  const close = () => {
    setAsking(null);
  };
  if (fields.length === 0) {
    return (
      <p className="border-y py-3 text-sm text-muted-foreground">
        No fields for {manyCustomers[kind]} yet.
      </p>
    );
  }
  return (
    <>
      <OrderedList
        label="Fields"
        items={fields}
        isPending={isPending}
        onOrder={(from, to) => {
          mutate({ change: "orderFields", kind, from, to });
        }}
        onRename={(item) => {
          setAsking({ what: "rename", item });
        }}
        onDelete={(item) => {
          setAsking({ what: "delete", item });
        }}
        more={({ id, type }) =>
          type === "choice" ? (
            <DropdownMenuItem
              onClick={() => {
                onOpen(id);
              }}
            >
              <List />
              Choices
            </DropdownMenuItem>
          ) : null
        }
      >
        {(field) => (
          <>
            <FieldIcon type={field.type} />
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span title={field.name} className="min-w-0 truncate sm:w-40">
                {field.name}
              </span>
              <span className="text-muted-foreground sm:w-16">{fieldTypeName[field.type]}</span>
              <span className="flex min-w-0 flex-wrap gap-1">
                {field.choices.map(({ id, name }) => (
                  <Badge key={id} variant="outline" className="max-w-full">
                    <span className="truncate">{name}</span>
                  </Badge>
                ))}
              </span>
            </span>
            {values ? (
              <span className="shrink-0 text-muted-foreground tabular-nums">
                In {usedBy(field)} of {countRecords(kind, values.length)}
              </span>
            ) : null}
          </>
        )}
      </OrderedList>
      {error ? <ErrorText>{describeRefusal(error)}</ErrorText> : null}
      {asking?.what === "rename" ? (
        <NameDialog
          title="Rename field"
          description="Its values stay."
          start={asking.item.name}
          inputOf={(to) => ({
            change: "renameField",
            id: asking.item.id,
            from: asking.item.name,
            to,
          })}
          onClose={close}
        />
      ) : null}
      {asking?.what === "delete" ? (
        <DeleteDialog
          what="field"
          name={asking.item.name}
          kind={kind}
          count={usedBy(asking.item)}
          input={{ change: "deleteField", id: asking.item.id }}
          onClose={close}
        />
      ) : null}
    </>
  );
}

function Choices({ field, values }: { field: SalesField; values: Values }) {
  const { id: fieldId, kind, choices } = field;
  const { mutate, isPending, error } = useSettingsChange();
  const [asking, setAsking] = useState<Asking<FieldChoice> | null>(null);
  const usedBy = ({ id }: FieldChoice) => values?.filter((each) => each[fieldId] === id).length;
  const close = () => {
    setAsking(null);
  };
  return (
    <>
      <OrderedList
        label="Choices"
        items={choices}
        isPending={isPending}
        onOrder={(from, to) => {
          mutate({ change: "orderChoices", fieldId, from, to });
        }}
        onRename={(item) => {
          setAsking({ what: "rename", item });
        }}
        onDelete={(item) => {
          setAsking({ what: "delete", item });
        }}
      >
        {(choice) => {
          const count = usedBy(choice);
          return (
            <>
              <Circle aria-hidden className="size-4 shrink-0" />
              <span title={choice.name} className="min-w-0 flex-1 truncate">
                {choice.name}
              </span>
              {count === undefined ? null : (
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {countRecords(kind, count)}
                </span>
              )}
            </>
          );
        }}
      </OrderedList>
      {error ? <ErrorText>{describeRefusal(error)}</ErrorText> : null}
      {asking?.what === "rename" ? (
        <NameDialog
          title="Rename choice"
          description="Whatever has it keeps it."
          start={asking.item.name}
          inputOf={(to) => ({
            change: "renameChoice",
            fieldId,
            id: asking.item.id,
            from: asking.item.name,
            to,
          })}
          onClose={close}
        />
      ) : null}
      {asking?.what === "delete" ? (
        <DeleteDialog
          what="choice"
          name={asking.item.name}
          kind={kind}
          count={usedBy(asking.item)}
          input={{ change: "deleteChoice", fieldId, id: asking.item.id }}
          onClose={close}
        />
      ) : null}
    </>
  );
}

function NewChoice({ field, onClose }: { field: SalesField; onClose: () => void }) {
  // The same for every try, so that sending again after a lost answer makes one.
  const [id] = useState(() => crypto.randomUUID());
  return (
    <NameDialog
      title="New choice"
      description="It comes last. You can move it afterwards."
      action="Create choice"
      inputOf={(name) => ({ change: "addChoice", fieldId: field.id, id, name })}
      onClose={onClose}
    />
  );
}

function DeleteDialog({
  what,
  name,
  kind,
  count,
  input,
  onClose,
}: {
  what: "field" | "choice";
  name: string;
  kind: SalesKind;
  /** How many have a value that goes too. Undefined while nobody knows. */
  count: number | undefined;
  input: ChangeSalesSettingsInput;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const remove = useChange(workspace.id, () =>
    call(endpoints.changeSalesSettings, { workspaceId: workspace.id }, input),
  );
  const uses =
    count === undefined
      ? "Counting where it is used…"
      : count === 0
        ? `No ${kind} uses it.`
        : count === 1
          ? `1 ${kind} uses it and loses that value.`
          : `${countRecords(kind, count)} use it and lose that value.`;
  return (
    <Confirm
      isOpen
      onOpenChange={onClose}
      icon={Trash2}
      title={`Delete the ${what} ${name}?`}
      body={`${uses} Nobody can undo this.`}
      isIncomplete={count === undefined}
      action={`Delete ${what}`}
      mutation={remove}
      onDone={() => {
        toast.success(`${name} is deleted.`);
      }}
    />
  );
}
