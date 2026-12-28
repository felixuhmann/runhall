import { endpoints, projectTarget, webAddress } from "@company/shared";
import type { Project, ProjectLink } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { FileText, Globe, Plus, X } from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router";
import { PendingButton } from "@/components/buttons";
import { Confirm } from "@/components/confirm";
import { TextDialog } from "@/components/projects/text-dialog";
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
import { useProjectEdit } from "@/hooks/use-project-edit";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api";
import { addressFrom, pagePath, pastedPage } from "@/lib/pages";
import { pagesQuery, useChange } from "@/lib/queries";

const [, webTarget] = projectTarget.options;
const linkClass =
  "flex min-w-0 flex-1 items-center gap-2 rounded-md outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground";

/** Pages of this workspace and addresses in the web. Leaves out pages that this person cannot open. */
export function ProjectLinks({ project }: { project: Project }) {
  const [isPicking, setIsPicking] = useState(false);
  /** The web address that needs a title. */
  const [url, setUrl] = useState<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const edit = useProjectEdit(project);
  const [removing, setRemoving] = useState<ProjectLink | null>(null);
  const { links, home } = project;
  return (
    <section aria-label="Links" className="mt-6 grid content-start gap-1 text-sm">
      <h2 className="text-muted-foreground">Links</h2>
      {links.length > 0 ? (
        <ul>
          {links.map((link) => (
            <li key={link.id} className="flex min-h-8 items-center gap-1">
              <LinkTo link={link} />
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove the link ${link.title}`}
                title="Remove"
                onClick={() => {
                  setRemoving(link);
                }}
              >
                <X aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <div>
        <PendingButton
          ref={addButton}
          icon={Plus}
          pending={edit.isPending}
          variant="ghost"
          size="sm"
          className="-ml-2.5"
          onClick={() => {
            edit.forget();
            setIsPicking(true);
          }}
        >
          Add link
        </PendingButton>
      </div>
      {edit.refusal && url === null ? (
        <p role="alert" className="text-destructive wrap-anywhere">
          {edit.refusal}
        </p>
      ) : null}
      {isPicking ? (
        <LinkPicker
          without={
            new Set([
              ...(home ? [home.id] : []),
              ...links.flatMap((link) => (link.kind === "page" ? [link.pageId] : [])),
            ])
          }
          onPage={(pageId) => {
            void edit.send({ property: "link", to: { kind: "page", pageId } });
          }}
          onAddress={setUrl}
          onClose={() => {
            setIsPicking(false);
          }}
        />
      ) : null}
      {url === null ? null : (
        <TextDialog
          title="Title of the link"
          description={url}
          label="Title"
          start={new URL(url).hostname.replace(/^www\./u, "")}
          icon={Plus}
          action="Add link"
          read={(title) => webTarget.safeParse({ kind: "web", url, title })}
          edit={edit}
          save={async (to) => {
            const answer = await edit.send({ property: "link", to });
            return answer.isSaved ? answer : { ...answer, now: null };
          }}
          onClose={() => {
            setUrl(null);
          }}
        />
      )}
      {removing ? (
        <RemoveLink
          project={project}
          link={removing}
          onClose={() => {
            setRemoving(null);
          }}
          onDone={() => {
            addButton.current?.focus();
          }}
        />
      ) : null}
    </section>
  );
}

function RemoveLink({
  project: { id: projectId, name },
  link: { id, kind, title },
  onClose,
  onDone,
}: {
  project: Project;
  link: ProjectLink;
  onClose: () => void;
  onDone: () => void;
}) {
  const { workspace } = useShell();
  const remove = useChange(workspace.id, () =>
    call(
      endpoints.changeProject,
      { workspaceId: workspace.id, projectId },
      { property: "unlink", id },
    ),
  );
  return (
    <Confirm
      isOpen
      onOpenChange={onClose}
      icon={X}
      title={`Remove the link ${title}?`}
      body={`It leaves ${name} for everyone.${kind === "page" ? " The page stays." : ""}`}
      action="Remove link"
      mutation={remove}
      onDone={onDone}
    />
  );
}

function LinkTo({ link }: { link: ProjectLink }) {
  const { workspace } = useShell();
  const { title } = link;
  return link.kind === "page" ? (
    <Link to={pagePath(workspace.id, link.pageId)} title={title} className={linkClass}>
      <FileText aria-hidden />
      <span className="truncate">{title}</span>
    </Link>
  ) : (
    <a
      href={link.url}
      target="_blank"
      rel="noreferrer"
      title={`${title}\n${link.url}`}
      className={linkClass}
    >
      <Globe aria-hidden />
      <span className="truncate">{title}</span>
    </a>
  );
}

function LinkPicker({
  without,
  onPage,
  onAddress,
  onClose,
}: {
  without: ReadonlySet<string>;
  onPage: (pageId: string) => void;
  onAddress: (url: string) => void;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const { data: pages = [] } = useQuery(pagesQuery(workspace.id));
  const [text, setText] = useState("");
  const wanted = text.trim().toLowerCase();
  const pasted = pastedPage(text, location);
  const address = pasted ? null : webAddress(addressFrom(text) ?? "");
  const matches = pages.filter(
    ({ id, title }) =>
      !without.has(id) && (pasted ? id === pasted : title.toLowerCase().includes(wanted)),
  );
  return (
    <CommandDialog
      open
      onOpenChange={onClose}
      title="Add link"
      description="Find a page, or enter a web address."
    >
      <Command shouldFilter={false} label="Add link">
        <CommandInput
          value={text}
          onValueChange={setText}
          placeholder="Find a page, or enter a web address…"
        />
        <CommandList>
          <CommandEmpty>No other page has this title.</CommandEmpty>
          {address ? (
            <CommandGroup heading="Web address">
              <CommandItem
                value="address"
                onSelect={() => {
                  onClose();
                  onAddress(address);
                }}
              >
                <Globe aria-hidden />
                <span className="truncate">{address}</span>
              </CommandItem>
            </CommandGroup>
          ) : null}
          {matches.length > 0 ? (
            <CommandGroup heading="Pages">
              {matches.map(({ id, title }) => (
                <CommandItem
                  key={id}
                  value={id}
                  onSelect={() => {
                    onClose();
                    onPage(id);
                  }}
                >
                  <FileText aria-hidden />
                  <span className="truncate">{title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
