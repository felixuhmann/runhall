import {
  IMPORT_COLUMN_LIMIT,
  IMPORT_DAYS,
  IMPORT_ROW_LIMIT,
  IMPORT_SIZE_LIMIT,
  endpoints,
  leftOutText,
  salesKind,
} from "@company/shared";
import type {
  DealStage,
  ImportPreview,
  PreviewImportInput,
  SalesField,
  SalesImport,
  SalesImportDetail,
  SalesKind,
} from "@company/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { FileUp, List, Merge, Undo2, Upload, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { Confirm } from "@/components/common/confirm";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
import { Shown } from "@/components/common/shown";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { CustomerLink } from "@/features/customers/components/customer-table";
import {
  countRecords,
  customerViewName,
  customersPath,
  importPath,
  manyCustomers,
  newImportPath,
  salesPath,
} from "@/features/customers/model/customers";
import { customerIcon } from "@/features/deals/parts/icons";
import { useFields } from "@/features/sales-fields/parts/use-fields";
import {
  LEFT_OUT,
  countsOf,
  goalsOf,
  importAction,
  newFieldsInWords,
} from "@/features/sales-import/model/sales-import";
import type { Goal } from "@/features/sales-import/model/sales-import";
import { useShell } from "@/hooks/use-shell";
import { call, isUnanswered, uploadFile } from "@/lib/api/call";
import { explain, formatInstant, formatNames } from "@/lib/messages";
import {
  dealsQuery,
  importPreviewQuery,
  importQuery,
  importsQuery,
  useChange,
} from "@/lib/queries";

const inFull = (count: number) => count.toLocaleString("en");
const limits = `Up to ${inFull(IMPORT_ROW_LIMIT)} rows, ${IMPORT_COLUMN_LIMIT} columns and ${IMPORT_SIZE_LIMIT / 1_000_000} MB.`;

const trailTo = (workspaceId: string, kind: SalesKind) => [
  { label: "Sales", to: salesPath(workspaceId) },
  { label: customerViewName[kind].all, to: customersPath(workspaceId, kind) },
];

export function ImportScreen({ kind }: { kind: SalesKind }) {
  const [fileId, setFileId] = useState<string | null>(null);
  return fileId === null ? (
    <ChooseFile kind={kind} onFile={setFileId} />
  ) : (
    <CheckFile
      key={fileId}
      kind={kind}
      fileId={fileId}
      onCancel={() => {
        setFileId(null);
      }}
    />
  );
}

function ChooseFile({ kind, onFile }: { kind: SalesKind; onFile: (fileId: string) => void }) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const upload = useMutation({
    mutationFn: (file: File) =>
      uploadFile(
        { workspaceId: workspace.id, fileId: crypto.randomUUID() },
        file,
        () => undefined,
        new AbortController().signal,
      ),
    onSuccess: ({ id }) => {
      onFile(id);
    },
  });
  const take = (files: FileList | null) => {
    const file = files?.[0];
    if (file) {
      const isTooLarge = file.size > IMPORT_SIZE_LIMIT;
      setProblem(isTooLarge ? `This file is too large. ${limits}` : null);
      upload.reset();
      if (!isTooLarge) {
        upload.mutate(file);
      }
    }
  };
  const refusal = problem ?? (upload.error ? explain(upload.error) : null);
  return (
    <Screen
      title="Import"
      workspace={workspace.name}
      trail={trailTo(workspace.id, kind)}
      isDocument
      description="Bring in what you have in HubSpot, Pipedrive or a spreadsheet. Save it as CSV there first."
    >
      <div className="grid gap-2">
        <h2 className="text-sm font-medium">What each row is</h2>
        <ToggleGroup
          variant="outline"
          spacing={0}
          aria-label="What each row is"
          value={[kind]}
          onValueChange={([next]) => {
            // Pressing the one that is on would leave none.
            const chosen = salesKind.safeParse(next).data;
            if (chosen) {
              void navigate(newImportPath(workspace.id, chosen), { replace: true });
            }
          }}
        >
          {(["company", "contact", "deal"] as const).map((each) => {
            const Icon = customerIcon[each];
            return (
              <ToggleGroupItem key={each} value={each}>
                <Icon aria-hidden data-icon="inline-start" />
                {customerViewName[each].all}
              </ToggleGroupItem>
            );
          })}
        </ToggleGroup>
        <p className="text-sm text-muted-foreground">
          {kind === "company"
            ? "Companies are known by their domain, or else by their name."
            : kind === "contact"
              ? "Contacts are known by their email address. Their companies come along."
              : "Every deal needs a company and a stage. Its company comes along when it is new. Won and lost deals are left out."}
        </p>
      </div>
      <section
        aria-label="File"
        className="grid justify-items-center gap-3 rounded-xl border border-dashed px-4 py-10 text-center"
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes("Files")) {
            // Without this, the browser opens the file.
            event.preventDefault();
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          if (!upload.isPending) {
            take(event.dataTransfer.files);
          }
        }}
      >
        <input
          ref={input}
          type="file"
          accept=".csv,.tsv,.txt,text/csv"
          aria-label="CSV file"
          className="sr-only"
          tabIndex={-1}
          onChange={({ target }) => {
            take(target.files);
            // The same file again counts as a choice too.
            target.value = "";
          }}
        />
        <PendingButton
          icon={FileUp}
          pending={upload.isPending}
          onClick={() => input.current?.click()}
        >
          {upload.isPending ? "Reading the file…" : "Choose a CSV file"}
        </PendingButton>
        <p className="text-sm text-muted-foreground">
          {limits} You check everything before anything is imported.
        </p>
      </section>
      {refusal ? <ErrorText>{refusal}</ErrorText> : null}
      <RecentImports />
    </Screen>
  );
}

function RecentImports() {
  const { workspace } = useShell();
  const { data = [] } = useQuery(importsQuery(workspace.id));
  return data.length === 0 ? null : (
    <section aria-labelledby="recent-imports" className="grid gap-2">
      <h2 id="recent-imports" className="text-sm font-medium">
        Imports of the last {IMPORT_DAYS} days
      </h2>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>File</TableHead>
            <TableHead className="hidden sm:table-cell">Imported</TableHead>
            <TableHead className="hidden sm:table-cell">By</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((each) => (
            <TableRow key={each.id}>
              <TableCell className="w-full max-w-0">
                <Link
                  to={importPath(workspace.id, each.id)}
                  title={each.file}
                  className="block truncate rounded-md font-medium outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {each.file}
                </Link>
                <span className="block truncate text-xs text-muted-foreground">
                  {countRecords(each.kind, each.newCount)}
                  {each.isUndone ? " · undone" : ""}
                </span>
              </TableCell>
              <TableCell className="hidden sm:table-cell">{formatInstant(each.at)}</TableCell>
              <TableCell className="hidden max-w-40 truncate sm:table-cell">
                {each.by.name}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

function CheckFile({
  kind,
  fileId,
  onCancel,
}: {
  kind: SalesKind;
  fileId: string;
  onCancel: () => void;
}) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [choice, setChoice] = useState<Pick<PreviewImportInput, "columns" | "stages">>({
    columns: null,
    stages: {},
  });
  // The same for every try with these choices, so that sending again after a lost answer imports once.
  const [id, setId] = useState(() => crypto.randomUUID());
  const { query: fieldsQuery, fields } = useFields(kind);
  const { data: { stages } = { stages: [] } } = useQuery(dealsQuery(workspace.id));
  const save = useChange(workspace.id, (columns: Array<string | null>) =>
    call(
      endpoints.importSales,
      { workspaceId: workspace.id },
      { id, kind, fileId, columns, stages: choice.stages },
    ),
  );
  const query = useQuery({
    ...importPreviewQuery(workspace.id, { kind, fileId, ...choice }),
    // Until someone tries again, nobody knows whether the file is imported, and all of it could be known now.
    enabled: !save.isPending && !(save.error && isUnanswered(save.error)),
  });
  const { data: preview, isPlaceholderData, error } = query;
  const change = (next: Partial<typeof choice>) => {
    setChoice({ ...choice, ...next });
    setId(crypto.randomUUID());
    save.reset();
  };
  const action = preview ? importAction(preview, kind) : null;
  return (
    <Screen
      title="Import"
      workspace={workspace.name}
      trail={trailTo(workspace.id, kind)}
      actions={
        <>
          <Button variant="ghost" size="sm" disabled={save.isPending} onClick={onCancel}>
            <X aria-hidden data-icon="inline-start" />
            Cancel
          </Button>
          <PendingButton
            icon={Upload}
            size="sm"
            pending={save.isPending}
            disabled={action === null || isPlaceholderData}
            onClick={() => {
              if (preview) {
                save.mutate(
                  preview.columns.map(({ to }) => to),
                  {
                    onSuccess: (made) => {
                      toast.success(`${made.file} is imported.`);
                      void navigate(importPath(workspace.id, made.id), { replace: true });
                    },
                  },
                );
              }
            }}
          >
            {save.isPending ? "Importing…" : (action ?? "Import")}
          </PendingButton>
        </>
      }
    >
      {save.error ? <ErrorText>{explain(save.error)}</ErrorText> : null}
      {error && preview ? <ErrorText>{explain(error)}</ErrorText> : null}
      {error && !preview ? (
        <>
          <ErrorText>{explain(error)}</ErrorText>
          <div>
            <Button variant="outline" onClick={onCancel}>
              <FileUp aria-hidden data-icon="inline-start" />
              Choose another file
            </Button>
          </div>
        </>
      ) : (
        <Loaded query={fieldsQuery}>
          {() => (
            <Loaded query={query}>
              {(shown) => (
                <fieldset disabled={save.isPending} className="contents">
                  <Title file={shown.file}>
                    {shown.rowCount === 1 ? "1 row" : `${inFull(shown.rowCount)} rows`}. Check where
                    each column goes, then import.
                  </Title>
                  <Counts counts={countsOf(shown, kind, shown)} isOld={isPlaceholderData} />
                  <Columns
                    preview={shown}
                    kind={kind}
                    fields={fields}
                    onChange={(columns) => {
                      change({ columns });
                    }}
                  />
                  {shown.stages.length > 0 ? (
                    <Stages
                      preview={shown}
                      stages={stages}
                      onChange={(name, to) => {
                        const others = { ...choice.stages };
                        delete others[name.toLowerCase()];
                        change({
                          columns: shown.columns.map((column) => column.to),
                          stages: to === null ? others : { ...others, [name.toLowerCase()]: to },
                        });
                      }}
                    />
                  ) : null}
                  <Together together={shown.together} />
                  <LeftOut preview={shown} kind={kind} />
                </fieldset>
              )}
            </Loaded>
          )}
        </Loaded>
      )}
    </Screen>
  );
}

const Title = ({ file, children }: { file: string; children: ReactNode }) => (
  <div className="grid min-w-0 gap-1">
    <h2 className="text-3xl font-semibold tracking-tight wrap-anywhere">{file}</h2>
    <p className="text-sm wrap-anywhere text-muted-foreground">{children}</p>
  </div>
);

const Counts = ({
  counts,
  isOld = false,
}: {
  counts: ReturnType<typeof countsOf>;
  /** While the numbers for another choice are on their way. */
  isOld?: boolean;
}) => (
  <ul aria-label="Rows" aria-busy={isOld} className="grid gap-3 sm:grid-cols-3">
    {counts.map(({ count, label, note }) => (
      <li key={label} className={isOld ? "opacity-50" : ""}>
        <Card size="sm" className="h-full">
          <CardContent>
            <p className="text-2xl font-semibold tabular-nums">{inFull(count)}</p>
            <p>{label}</p>
            {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
          </CardContent>
        </Card>
      </li>
    ))}
  </ul>
);

function Columns({
  preview: { columns, ignored },
  kind,
  fields,
  onChange,
}: {
  preview: ImportPreview;
  kind: SalesKind;
  fields: Array<SalesField>;
  onChange: (columns: Array<string | null>) => void;
}) {
  const { workspace } = useShell();
  return (
    <Table className="table-fixed">
      <TableHeader>
        <TableRow>
          <TableHead className="sm:w-1/4">Column in your file</TableHead>
          <TableHead className="hidden sm:table-cell">For example</TableHead>
          <TableHead className="w-1/2 sm:w-2/5">Goes to</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {columns.map((column, index) => {
          const { name, example, readAs, to } = column;
          const unused = ignored.find((it) => it.column === name);
          const goals = goalsOf(column, kind, fields, workspace.role);
          return (
            // Two columns can have the same name.
            // oxlint-disable-next-line react/no-array-index-key
            <TableRow key={index}>
              <TableCell className="wrap-anywhere whitespace-normal">
                {name}
                <span className="block text-xs text-muted-foreground sm:hidden">
                  {example}
                  {readAs ? `, read as ${readAs}` : ""}
                </span>
              </TableCell>
              <TableCell className="hidden sm:table-cell">
                <div className="text-muted-foreground">
                  <p title={example ?? undefined} className="truncate">
                    {example ?? "Empty"}
                  </p>
                  {readAs ? <p className="text-xs">Read as {readAs}</p> : null}
                </div>
              </TableCell>
              <TableCell className="whitespace-normal">
                <Goals
                  label={`${name} goes to`}
                  value={to}
                  none="Leave out"
                  groups={[
                    { name: "New field", goals: goals.newFields },
                    { name: "Your fields", goals: goals.fields },
                    { name: "Properties", goals: goals.properties },
                  ]}
                  onChange={(next) => {
                    onChange(columns.map((it, place) => (place === index ? next : it.to)));
                  }}
                />
                {unused ? (
                  <p className="pt-1 text-xs wrap-anywhere text-muted-foreground">
                    {unused.count === 1 ? "1 value" : `${inFull(unused.count)} values`} cannot be
                    used, such as “{unused.example}”.
                  </p>
                ) : null}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function Goals({
  label,
  value,
  none,
  groups,
  onChange,
}: {
  label: string;
  value: string | null;
  none: string;
  groups: Array<{ name: string; goals: Array<Goal> }>;
  onChange: (to: string | null) => void;
}) {
  const filled = groups.filter(({ goals }) => goals.length > 0);
  const leave = { value: LEFT_OUT, label: none };
  return (
    <Select
      items={[leave, ...filled.flatMap(({ goals }) => goals)]}
      value={value ?? LEFT_OUT}
      onValueChange={(next) => {
        onChange(next === LEFT_OUT ? null : next);
      }}
    >
      <SelectTrigger aria-label={label} className="w-full min-w-0">
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} className="max-h-80">
        <SelectGroup>
          <SelectItem value={LEFT_OUT}>{none}</SelectItem>
        </SelectGroup>
        {filled.map(({ name, goals }) => (
          <SelectGroup key={name}>
            <SelectLabel>{name}</SelectLabel>
            {goals.map((goal) => (
              <SelectItem key={goal.value} value={goal.value}>
                {goal.label}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

function Stages({
  preview,
  stages,
  onChange,
}: {
  preview: ImportPreview;
  stages: Array<DealStage>;
  onChange: (name: string, to: string | null) => void;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid gap-2">
      <h3 id={id} className="text-sm font-medium">
        Stages that you do not have
      </h3>
      <Table className="table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead>In your file</TableHead>
            <TableHead className="hidden w-20 text-right sm:table-cell">Deals</TableHead>
            <TableHead className="w-1/2 sm:w-2/5">Goes to</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {preview.stages.map(({ name, count, to }) => (
            <TableRow key={name}>
              <TableCell className="wrap-anywhere whitespace-normal">{name}</TableCell>
              <TableCell className="hidden text-right sm:table-cell">
                <span className="text-muted-foreground tabular-nums">{inFull(count)}</span>
              </TableCell>
              <TableCell>
                <Goals
                  label={`${name} goes to`}
                  value={to}
                  none="Leave these deals out"
                  groups={[
                    {
                      name: "Stages",
                      goals: stages.map((stage) => ({ value: stage.id, label: stage.name })),
                    },
                  ]}
                  onChange={(next) => {
                    onChange(name, next);
                  }}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

type Same = ImportPreview["together"][number];
const quoted = ({ names }: Same) => formatNames(names.map((name) => `“${name}”`));
const why = ({ domain }: Same) => (domain === null ? "" : `They share the domain ${domain}.`);

function Together({ together }: { together: Array<Same> }) {
  const [isOpen, setIsOpen] = useState(false);
  const [first, ...others] = together;
  return first ? (
    <div className="flex flex-wrap items-center gap-3 rounded-lg bg-muted px-4 py-3 text-sm">
      <Merge aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1 basis-56 wrap-anywhere">
        <p>{quoted(first)} become one company</p>
        <p className="text-muted-foreground">
          {why(first)} You can undo the whole import for {IMPORT_DAYS} days.
        </p>
      </div>
      {others.length > 0 ? (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setIsOpen(true);
          }}
        >
          <List aria-hidden data-icon="inline-start" />
          Look at {inFull(others.length)} like this
        </Button>
      ) : null}
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="max-h-svh overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Names that become one company</DialogTitle>
            <DialogDescription>
              Leave the column with the website out to tell companies apart by their name only.
            </DialogDescription>
          </DialogHeader>
          <ul className="grid gap-3 text-sm">
            {together.map((same) => (
              <li key={same.names.join("\n")} className="wrap-anywhere">
                {quoted(same)}
                <span className="block text-xs text-muted-foreground">{why(same)}</span>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </div>
  ) : null;
}

const LeftOut = ({ preview: { leftOut }, kind }: { preview: ImportPreview; kind: SalesKind }) =>
  leftOut.length === 0 ? null : (
    <section aria-label="Left out" className="grid gap-1 text-sm">
      <h3 className="font-medium">Left out</h3>
      {leftOut.map(({ reason, count, rows }) => (
        <p key={reason} className="wrap-anywhere text-muted-foreground">
          {leftOutText(reason, kind)}: row {rows.join(", ")}
          {count > rows.length ? ` and ${inFull(count - rows.length)} more` : ""}
        </p>
      ))}
    </section>
  );

export function ImportedScreen() {
  const { workspace } = useShell();
  const { importId = "" } = useParams();
  return (
    <Shown query={useQuery(importQuery(workspace.id, importId))} missing={<GoneImport />}>
      {(imported) => <Imported key={imported.id} imported={imported} />}
    </Shown>
  );
}

function GoneImport() {
  const { workspace } = useShell();
  return (
    <Screen
      title="Import"
      workspace={workspace.name}
      trail={[{ label: "Sales", to: salesPath(workspace.id) }]}
    >
      <p className="text-sm text-muted-foreground">
        This import is more than {IMPORT_DAYS} days old. What it brought in stays.
      </p>
    </Screen>
  );
}

function Imported({ imported }: { imported: SalesImportDetail }) {
  const { workspace } = useShell();
  const { id, kind, file, by, at, isUndone, daysLeft, changed } = imported;
  const many = manyCustomers[kind];
  const newFields = newFieldsInWords(imported);
  return (
    <Screen
      title="Import"
      workspace={workspace.name}
      trail={trailTo(workspace.id, kind)}
      actions={isUndone ? null : <UndoImport imported={imported} />}
    >
      <Title file={file}>
        {by.name} imported this on {formatInstant(at)}.{" "}
        {isUndone
          ? "It is undone."
          : `You can undo it for ${daysLeft === 1 ? "1 more day" : `${daysLeft} more days`}.`}
      </Title>
      <Counts counts={countsOf(imported, kind)} />
      <div className="flex flex-wrap gap-2">
        <LinkButton icon={customerIcon[kind]} to={customersPath(workspace.id, kind)}>
          Open {many}
        </LinkButton>
        <LinkButton icon={Upload} variant="outline" to={newImportPath(workspace.id, kind)}>
          Import another file
        </LinkButton>
      </div>
      {newFields.length > 0 ? (
        <section aria-labelledby={`${id}-fields`} className="grid gap-2">
          <h3 id={`${id}-fields`} className="text-sm font-medium">
            New fields
          </h3>
          <p className="text-sm wrap-anywhere text-muted-foreground">{newFields.join(" ")}</p>
        </section>
      ) : null}
      {changed.length > 0 ? (
        <section aria-labelledby={`${id}-changed`} className="grid gap-2">
          <h3 id={`${id}-changed`} className="text-sm font-medium">
            {isUndone ? "These stayed" : "Undoing leaves these as they are"}
          </h3>
          <p className="text-sm text-muted-foreground">
            Somebody changed or used them since the import.
          </p>
          <Changed changed={changed} />
        </section>
      ) : null}
    </Screen>
  );
}

const SHOWN = 100;
const Changed = ({ changed }: Pick<SalesImportDetail, "changed">) => (
  <ul className="grid gap-1 text-sm">
    {changed.slice(0, SHOWN).map((customer) => {
      const Icon = customerIcon[customer.kind];
      return (
        <li key={customer.id} className="flex min-w-0 items-center gap-2">
          <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <CustomerLink {...customer} />
        </li>
      );
    })}
    {changed.length > SHOWN ? (
      <li className="text-muted-foreground">and {inFull(changed.length - SHOWN)} more</li>
    ) : null}
  </ul>
);

const newOnes = ({ kind, newCount, companyCount }: SalesImport) =>
  formatNames([
    ...(newCount > 0 ? [countRecords(kind, newCount)] : []),
    ...(companyCount > 0 ? [countRecords("company", companyCount)] : []),
  ]);

function UndoImport({ imported }: { imported: SalesImportDetail }) {
  const { workspace } = useShell();
  const [isOpen, setIsOpen] = useState(false);
  const target = { workspaceId: workspace.id, importId: imported.id };
  // Somebody can have changed something since this screen was opened.
  const { data = imported, isFetching, refetch } = useQuery(importQuery(workspace.id, imported.id));
  const undo = useChange(workspace.id, () => call(endpoints.undoImport, target, null));
  const gone = newOnes(data);
  const kept = data.changed.length;
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          void refetch();
          setIsOpen(true);
        }}
      >
        <Undo2 aria-hidden data-icon="inline-start" />
        Undo import
      </Button>
      <Confirm
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        icon={Undo2}
        title={`Undo the import of ${imported.file}?`}
        body={[
          `${gone ? `This deletes the new ${gone} for good, and what` : "What"} the import filled in elsewhere is empty again.`,
          ...newFieldsInWords(data),
          ...(kept > 0
            ? [
                `${kept === 1 ? "The one below stays" : `The ${inFull(kept)} below stay`}, because somebody changed or used ${kept === 1 ? "it" : "them"} since.`,
              ]
            : []),
        ].join(" ")}
        details={kept > 0 ? <Changed changed={data.changed} /> : undefined}
        isIncomplete={isFetching}
        action="Undo import"
        mutation={undo}
        onDone={() => {
          toast.success("The import is undone.");
        }}
      />
    </>
  );
}
