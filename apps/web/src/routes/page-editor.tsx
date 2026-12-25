import { zodResolver } from "@hookform/resolvers/zod";
import { endpoints, pageTextInput } from "@company/shared";
import type { Member, Page, PageTextInput, SavePageInput } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { FileText, Link2 } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useForm } from "react-hook-form";
import type { UseFormReturn } from "react-hook-form";
import { Navigate, useParams, useSearchParams } from "react-router";
import { LinkButton, PendingButton } from "@/components/buttons";
import { ErrorText } from "@/components/feedback";
import { FormField } from "@/components/form-field";
import { LeaveGuard } from "@/components/leave-guard";
import { AccessFields, accessInput, draftOf } from "@/components/page-access";
import { Screen } from "@/components/screen";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { call, codeOf } from "@/lib/api";
import { explainPage, formatInstant } from "@/lib/messages";
import { linkToPage, pagePath } from "@/lib/pages";
import { draftStartQuery, pageQuery, pagesQuery, peopleQuery, useChange } from "@/lib/queries";
import { useTrail } from "@/routes/page";
import { LoadedScreen, useShell } from "@/routes/shell";

export function NewPage() {
  const { workspace } = useShell();
  const [search] = useSearchParams();
  const parentId = search.get("parent") ?? workspace.id;
  const parent = useQuery(draftStartQuery(workspace.id, parentId));
  const people = useQuery(peopleQuery(workspace.id));
  return (
    <LoadedScreen query={parent} workspace={workspace}>
      {(page) => (
        <LoadedScreen query={people}>
          {({ members }) => <NewPageForm key={page.id} parent={page} members={members} />}
        </LoadedScreen>
      )}
    </LoadedScreen>
  );
}

function NewPageForm({ parent, members }: { parent: Page; members: Array<Member> }) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [access, setAccess] = useState(() => draftOf(parent.access));
  const form = usePageForm({ title: "", body: "" });
  const create = useChange(workspace.id, async (text: PageTextInput) => {
    const created = await call(
      endpoints.createPage,
      { workspaceId: workspace.id },
      { ...text, key, parentId: parent.id, access: accessInput(access, members) },
    );
    const { id, title, parentId, access: saved } = created;
    client.setQueryData(pageQuery(workspace.id, id).queryKey, created);
    client.setQueryData(pagesQuery(workspace.id).queryKey, (pages) =>
      pages
        ?.filter((listed) => listed.id !== id)
        .concat({ id, title, parentId, restricted: saved.kind === "selected" }),
    );
    return id;
  });
  const parentPath = pagePath(workspace.id, parent.id);
  const trail = useTrail(parent.parentId);
  if (create.isSuccess) {
    return <Navigate to={pagePath(workspace.id, create.data)} replace />;
  }
  return (
    <PageForm
      title="New page"
      trail={[...trail, { label: parent.title, to: parentPath }]}
      form={form}
      isPending={create.isPending}
      cancelTo={parentPath}
      onSubmit={(text) => {
        create.mutate(text, {
          onError: (error) => {
            if (codeOf(error) === "already_created") {
              setKey(crypto.randomUUID());
            }
          },
        });
      }}
      problem={create.error ? <ErrorText>{explainPage(create.error)}</ErrorText> : null}
    >
      {workspace.kind === "team" ? (
        <AccessFields draft={access} onChange={setAccess} members={members} />
      ) : null}
    </PageForm>
  );
}

export function EditPage() {
  const { workspace } = useShell();
  const { pageId = "" } = useParams();
  const start = useQuery(draftStartQuery(workspace.id, pageId));
  return (
    <LoadedScreen query={start} workspace={workspace}>
      {(page) => <EditForm key={page.id} page={page} />}
    </LoadedScreen>
  );
}

function EditForm({ page }: { page: Page }) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const params = { workspaceId: workspace.id, pageId: page.id };
  const current = pageQuery(workspace.id, page.id);
  const form = usePageForm(page);
  const save = useChange(workspace.id, async (input: SavePageInput) => {
    client.setQueryData(current.queryKey, await call(endpoints.savePage, params, input));
  });
  const path = pagePath(workspace.id, page.id);
  const trail = useTrail(page.parentId);
  if (save.isSuccess) {
    return <Navigate to={path} replace />;
  }
  const isConflict = codeOf(save.error) === "changed_elsewhere";
  return (
    <PageForm
      title="Edit page"
      trail={[...trail, { label: page.title, to: path }]}
      form={form}
      isPending={save.isPending}
      cancelTo={path}
      linkedFrom={page.id}
      onSubmit={(text) => {
        save.mutate({ ...text, baseRevision: page.revision });
      }}
      problem={
        <>
          {isConflict ? (
            <Conflict
              page={page}
              onOverwrite={(baseRevision) => {
                void form.handleSubmit((text) => {
                  save.mutate({ ...text, baseRevision });
                })();
              }}
            />
          ) : null}
          {save.error && !isConflict ? <ErrorText>{explainPage(save.error)}</ErrorText> : null}
        </>
      }
    />
  );
}

/** Saving over a newer version names that version, so one saved after it is never lost unseen. */
function Conflict({
  page,
  onOverwrite,
}: {
  page: Page;
  onOverwrite: (baseRevision: number) => void;
}) {
  const { workspace } = useShell();
  const { data, error } = useQuery(pageQuery(workspace.id, page.id));
  if (error) {
    return <ErrorText>{explainPage(error)}</ErrorText>;
  }
  const newer = data && data.revision > page.revision ? data : null;
  return (
    <Alert variant="destructive">
      <AlertTitle>Someone saved a newer version</AlertTitle>
      <AlertDescription>
        <p className="wrap-anywhere">
          {newer
            ? `${newer.lastEdit.by} saved version ${newer.revision} on ${formatInstant(newer.lastEdit.at)}. `
            : null}
          Your text is still here and is not saved. Compare the two, and copy over what you want to
          keep.
        </p>
        <div className="flex flex-wrap gap-2">
          <a
            href={pagePath(workspace.id, page.id)}
            target="_blank"
            rel="noreferrer"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Open the newer version in a new tab
          </a>
          {newer ? (
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                onOverwrite(newer.revision);
              }}
            >
              Save over version {newer.revision}
            </Button>
          ) : null}
        </div>
      </AlertDescription>
    </Alert>
  );
}

const usePageForm = ({ title, body }: PageTextInput) =>
  useForm({ resolver: zodResolver(pageTextInput), defaultValues: { title, body } });

function PageForm({
  title,
  trail,
  form,
  isPending,
  cancelTo,
  linkedFrom,
  onSubmit,
  problem,
  children,
}: {
  title: string;
  trail: Array<{ label: string; to: string }>;
  form: UseFormReturn<PageTextInput>;
  isPending: boolean;
  cancelTo: string;
  /** The page being edited, which needs no link to itself. */
  linkedFrom?: string;
  onSubmit: (text: PageTextInput) => void;
  /** Why the last try was not saved. */
  problem: ReactNode;
  children?: ReactNode;
}) {
  const { workspace } = useShell();
  const formId = useId();
  const textArea = useRef<HTMLTextAreaElement>(null);
  const { errors, isDirty } = form.formState;
  const { ref: registerBody, ...body } = form.register("body");

  const insertLink = (pageId: string, words: string) => {
    const area = textArea.current;
    if (!area) {
      return;
    }
    const { selectionStart: start, selectionEnd: end, value } = area;
    area.setRangeText(
      linkToPage(pageId, value.slice(start, end).trim() || words),
      start,
      end,
      "end",
    );
    form.setValue("body", area.value, { shouldDirty: true });
  };

  return (
    <Screen
      title={title}
      workspace={workspace.name}
      trail={trail}
      actions={
        <>
          <LinkButton to={cancelTo} variant="outline" size="sm">
            Cancel
          </LinkButton>
          <PendingButton type="submit" form={formId} size="sm" pending={isPending}>
            Save page
          </PendingButton>
        </>
      }
    >
      {isDirty ? <LeaveGuard /> : null}
      {problem}
      <form id={formId} noValidate onSubmit={(event) => void form.handleSubmit(onSubmit)(event)}>
        <FieldGroup>
          <FormField label="Title" error={errors.title?.message}>
            {(control) => <Input {...control} {...form.register("title")} autoComplete="off" />}
          </FormField>
          <FormField label="Text" hint="Written in Markdown." error={errors.body?.message}>
            {(control) => (
              <Textarea
                {...control}
                {...body}
                ref={(area) => {
                  registerBody(area);
                  textArea.current = area;
                }}
                className="min-h-96"
              />
            )}
          </FormField>
          <div>
            <LinkPicker
              except={linkedFrom}
              onInsert={insertLink}
              onDone={() => textArea.current?.focus()}
            />
          </div>
          {children}
        </FieldGroup>
      </form>
    </Screen>
  );
}

function LinkPicker({
  except,
  onInsert,
  onDone,
}: {
  except: string | undefined;
  onInsert: (pageId: string, title: string) => void;
  /** Runs once the dialog is gone. */
  onDone: () => void;
}) {
  const { workspace } = useShell();
  const { data: pages = [] } = useQuery(pagesQuery(workspace.id));
  const [isOpen, setIsOpen] = useState(false);
  const others = pages.filter(({ id }) => id !== except);
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setIsOpen(true);
        }}
      >
        <Link2 aria-hidden data-icon="inline-start" />
        Link a page
      </Button>
      <CommandDialog
        open={isOpen}
        onOpenChange={setIsOpen}
        onOpenChangeComplete={(isStillOpen) => {
          if (!isStillOpen) {
            onDone();
          }
        }}
        title="Link a page"
        description="Choose the page to link to."
      >
        <Command label="Link a page">
          <CommandInput placeholder="Find a page…" />
          <CommandList>
            <CommandEmpty>No page has this title.</CommandEmpty>
            <CommandGroup>
              {others.map(({ id, title }) => (
                <CommandItem
                  key={id}
                  value={id}
                  keywords={[title]}
                  onSelect={() => {
                    onInsert(id, title);
                    setIsOpen(false);
                  }}
                >
                  <FileText aria-hidden />
                  <span className="truncate">{title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}
