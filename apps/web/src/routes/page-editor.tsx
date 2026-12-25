import { zodResolver } from "@hookform/resolvers/zod";
import { endpoints, pageTextInput } from "@company/shared";
import type { Member, Page, PageTextInput, SavePageInput } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useForm } from "react-hook-form";
import type { UseFormReturn } from "react-hook-form";
import { Link, Navigate, useParams, useSearchParams } from "react-router";
import { ErrorText, Loaded } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { LeaveGuard } from "@/components/leave-guard";
import { AccessFields, accessInput, draftOf } from "@/components/page-access";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, Input, Select, TextArea } from "@/components/ui/field";
import { call, codeOf } from "@/lib/api";
import { explainPage, formatInstant } from "@/lib/messages";
import { linkToPage, pagePath } from "@/lib/pages";
import { draftStartQuery, pageQuery, pagesQuery, peopleQuery, useChange } from "@/lib/queries";
import { useShell } from "@/routes/shell";

export function NewPage() {
  const { workspace } = useShell();
  const [search] = useSearchParams();
  const parentId = search.get("parent") ?? workspace.id;
  const parent = useQuery(draftStartQuery(workspace.id, parentId));
  const people = useQuery(peopleQuery(workspace.id));
  return (
    <Loaded query={parent} workspace={workspace}>
      {(page) => (
        <Loaded query={people}>
          {({ members }) => <NewPageForm key={page.id} parent={page} members={members} />}
        </Loaded>
      )}
    </Loaded>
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
  if (create.isSuccess) {
    return <Navigate to={pagePath(workspace.id, create.data)} replace />;
  }
  return (
    <>
      <Heading title="New page" workspace={workspace.name} />
      <p className="mt-3 text-muted wrap-anywhere">It appears below {parent.title}.</p>
      <PageForm
        form={form}
        isPending={create.isPending}
        cancelTo={pagePath(workspace.id, parent.id)}
        onSubmit={(text) => {
          create.mutate(text, {
            onError: (error) => {
              if (codeOf(error) === "already_created") {
                setKey(crypto.randomUUID());
              }
            },
          });
        }}
      >
        {workspace.kind === "team" ? (
          <AccessFields draft={access} onChange={setAccess} members={members} />
        ) : null}
        {create.error ? <ErrorText>{explainPage(create.error)}</ErrorText> : null}
      </PageForm>
    </>
  );
}

export function EditPage() {
  const { workspace } = useShell();
  const { pageId = "" } = useParams();
  const start = useQuery(draftStartQuery(workspace.id, pageId));
  return (
    <Loaded query={start} workspace={workspace}>
      {(page) => <EditForm key={page.id} page={page} />}
    </Loaded>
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
  if (save.isSuccess) {
    return <Navigate to={path} replace />;
  }
  const isConflict = codeOf(save.error) === "changed_elsewhere";
  return (
    <>
      <Heading title="Edit page" workspace={workspace.name} />
      <PageForm
        form={form}
        isPending={save.isPending}
        cancelTo={path}
        linkedFrom={page.id}
        onSubmit={(text) => {
          save.mutate({ ...text, baseRevision: page.revision });
        }}
      >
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
      </PageForm>
    </>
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
    <section role="alert" className="rounded-lg bg-danger-soft px-4 py-4 text-nav">
      <h2 className="text-heading text-danger">Someone saved a newer version</h2>
      <p className="mt-1 wrap-anywhere">
        {newer
          ? `${newer.lastEdit.by} saved version ${newer.revision} on ${formatInstant(newer.lastEdit.at)}. `
          : null}
        Your text is still here and is not saved. Compare the two, and copy over what you want to
        keep.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Link
          to={pagePath(workspace.id, page.id)}
          target="_blank"
          className={buttonVariants({ variant: "outline" })}
        >
          Open the newer version in a new tab
        </Link>
        {newer ? (
          <Button
            variant="danger"
            onClick={() => {
              onOverwrite(newer.revision);
            }}
          >
            Save over version {newer.revision}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

const usePageForm = ({ title, body }: PageTextInput) =>
  useForm({ resolver: zodResolver(pageTextInput), defaultValues: { title, body } });

function PageForm({
  form,
  isPending,
  cancelTo,
  linkedFrom,
  onSubmit,
  children,
}: {
  form: UseFormReturn<PageTextInput>;
  isPending: boolean;
  cancelTo: string;
  /** The page being edited, which needs no link to itself. */
  linkedFrom?: string;
  onSubmit: (text: PageTextInput) => void;
  children: ReactNode;
}) {
  const textArea = useRef<HTMLTextAreaElement>(null);
  const { errors, isDirty } = form.formState;
  const { ref: registerBody, ...body } = form.register("body");

  const insertLink = (pageId: string, title: string) => {
    const area = textArea.current;
    if (!area) {
      return;
    }
    const { selectionStart: start, selectionEnd: end, value } = area;
    area.setRangeText(
      linkToPage(pageId, value.slice(start, end).trim() || title),
      start,
      end,
      "end",
    );
    form.setValue("body", area.value, { shouldDirty: true });
    area.focus();
  };

  return (
    <form
      noValidate
      className="mt-10 grid gap-8"
      onSubmit={(event) => void form.handleSubmit(onSubmit)(event)}
    >
      {isDirty ? <LeaveGuard /> : null}
      <Field label="Title" error={errors.title?.message}>
        {(control) => <Input {...control} {...form.register("title")} autoComplete="off" />}
      </Field>
      <Field label="Text" hint="Written in Markdown." error={errors.body?.message}>
        {(control) => (
          <TextArea
            {...control}
            {...body}
            ref={(area) => {
              registerBody(area);
              textArea.current = area;
            }}
            rows={18}
            isCode
          />
        )}
      </Field>
      <LinkPicker except={linkedFrom} onInsert={insertLink} />
      {children}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" pending={isPending}>
          Save page
        </Button>
        <Link to={cancelTo} className={buttonVariants({ variant: "outline" })}>
          Cancel
        </Link>
      </div>
    </form>
  );
}

function LinkPicker({
  except,
  onInsert,
}: {
  except: string | undefined;
  onInsert: (pageId: string, title: string) => void;
}) {
  const { workspace } = useShell();
  const { data: pages = [] } = useQuery(pagesQuery(workspace.id));
  const [picked, setPicked] = useState("");
  const others = pages.filter(({ id }) => id !== except);
  const page = others.find(({ id }) => id === picked) ?? others[0];
  if (!page) {
    return null;
  }
  return (
    <div className="grid gap-3 sm:grid-cols-4 sm:items-end">
      <div className="min-w-0 sm:col-span-3">
        <Field label="Link a page">
          {(control) => (
            <Select
              {...control}
              value={page.id}
              onChange={(event) => {
                setPicked(event.target.value);
              }}
            >
              {others.map(({ id, title }) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <Button
        variant="outline"
        onClick={() => {
          onInsert(page.id, page.title);
        }}
      >
        Insert link
      </Button>
    </div>
  );
}
