import { linkTarget, webAddress } from "@company/shared";
import type { LinkTarget, WorkLink } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { FileText, Globe, Plus, X } from "lucide-react";
import { useRef, useState } from "react";
import { QuietButton } from "@/components/common/buttons";
import { Confirm } from "@/components/common/confirm";
import { SmallError } from "@/components/common/feedback";
import { IconButton } from "@/components/common/icon-button";
import { SideSection } from "@/components/common/side-section";
import { TextDialog } from "@/components/common/text-dialog";
import { OutsideLink, TextLink } from "@/components/common/text-link";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { pagesQuery } from "@/features/pages/api/queries";
import { addressFrom, pagePath, pastedPage } from "@/features/pages/model/address";
import type { Answer, EditState } from "@/hooks/use-edit";
import { useShell } from "@/hooks/use-shell";
import { useChange } from "@/lib/api/use-change";

const [, webTarget] = linkTarget.options;
const NO_PAGES: Array<string> = [];
interface AddLink {
  property: "link";
  to: LinkTarget;
}
const linkClass =
  "flex min-w-0 flex-1 items-center gap-2 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground";

/** Pages of this workspace and addresses in the web. Leaves out pages that this person cannot open. */
export function WorkLinks({
  name,
  links,
  otherPages = NO_PAGES,
  edit,
  titleEdit,
  unlink,
}: {
  /** What has these links. */
  name: string;
  links: Array<WorkLink>;
  /** Pages that it shows somewhere else, so nobody links them here. */
  otherPages?: Array<string>;
  /** Adds one link after another, without a wait for the last one. */
  edit: Pick<EditState, "refusal" | "forget"> & {
    queue: string;
    sendNext: (input: AddLink) => Promise<Answer<unknown>>;
  };
  /** For the dialog of a web address, which waits for its own link and shows only its refusal. */
  titleEdit: EditState & { send: (input: AddLink) => Promise<Answer<unknown>> };
  unlink: (linkId: string) => Promise<{ id: string }>;
}) {
  const [isPicking, setIsPicking] = useState(false);
  /** The web address that needs a title. */
  const [url, setUrl] = useState<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const [removing, setRemoving] = useState<WorkLink | null>(null);
  return (
    <SideSection label="Links">
      {links.length > 0 ? (
        <ul>
          {links.map((link) => (
            <li key={link.id} className="flex min-h-8 items-center gap-1">
              <LinkTo link={link} />
              <IconButton
                label={`Remove the link ${link.title}`}
                onClick={() => {
                  setRemoving(link);
                }}
              >
                <X aria-hidden />
              </IconButton>
            </li>
          ))}
        </ul>
      ) : null}
      <div>
        <QuietButton
          ref={addButton}
          onClick={() => {
            edit.forget();
            setIsPicking(true);
          }}
        >
          Add link
        </QuietButton>
      </div>
      <SmallError>{edit.refusal}</SmallError>
      {isPicking ? (
        <LinkPicker
          without={
            new Set([
              ...otherPages,
              ...links.flatMap((link) => (link.kind === "page" ? [link.pageId] : [])),
            ])
          }
          onPage={(pageId) => {
            void edit.sendNext({ property: "link", to: { kind: "page", pageId } });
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
          edit={titleEdit}
          save={async (to) => {
            const answer = await titleEdit.send({ property: "link", to });
            return answer.isSaved ? answer : { ...answer, now: null };
          }}
          onClose={() => {
            setUrl(null);
          }}
        />
      )}
      {removing ? (
        <RemoveLink
          name={name}
          link={removing}
          queue={edit.queue}
          unlink={unlink}
          onClose={() => {
            setRemoving(null);
          }}
          onDone={() => {
            addButton.current?.focus();
          }}
        />
      ) : null}
    </SideSection>
  );
}

function RemoveLink({
  name,
  link: { id, kind, title },
  queue,
  unlink,
  onClose,
  onDone,
}: {
  name: string;
  link: WorkLink;
  /** That of the other changes, so that this waits for them. */
  queue: string;
  unlink: (linkId: string) => Promise<{ id: string }>;
  onClose: () => void;
  onDone: () => void;
}) {
  const { workspace } = useShell();
  const remove = useChange(workspace.id, () => unlink(id), queue);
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

function LinkTo({ link }: { link: WorkLink }) {
  const { workspace } = useShell();
  const { title } = link;
  return link.kind === "page" ? (
    <TextLink to={pagePath(workspace.id, link.pageId)} title={title} className={linkClass}>
      <FileText aria-hidden />
      <span className="truncate">{title}</span>
    </TextLink>
  ) : (
    <OutsideLink href={link.url} title={`${title}\n${link.url}`} className={linkClass}>
      <Globe aria-hidden />
      <span className="truncate">{title}</span>
    </OutsideLink>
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
