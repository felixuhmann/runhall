import { loggedKind, loggedKindName } from "@company/shared";
import type { CustomerName, LoggedKind, LoggedLine } from "@company/shared";
import { Mail, MessageSquare, Phone, Plus, Save, Send, Users, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { ThreadLink } from "@/features/people/parts/author";
import { ErrorText, Loading } from "@/components/common/feedback";
import { CommentBox } from "@/features/comments/parts/comment-box";
import { OwnMenu } from "@/features/comments/parts/comments";
import type { Boxes } from "@/features/comments/parts/comments";
import { Markdown } from "@/features/editor/parts/markdown";
import { ContactOptions } from "@/features/customers/parts/pickers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { SalesPlace } from "@/features/comments/parts/use-comment-place";
import { useMentionables } from "@/features/comments/parts/use-mentionables";
import { useShell, useToday } from "@/hooks/use-shell";
import { toTyped, withAddresses } from "@/features/comments/model/comments";
import { customerPath } from "@/features/customers/model/customers";
import { formatDay } from "@/features/issues/model/issues";
import { explain, formatInstant } from "@/lib/messages";

type Kind = "comment" | LoggedKind;
const kinds: Record<Kind, { name: string; icon: LucideIcon }> = {
  comment: { name: "Comment", icon: MessageSquare },
  call: { name: loggedKindName.call, icon: Phone },
  meeting: { name: loggedKindName.meeting, icon: Users },
  email: { name: loggedKindName.email, icon: Mail },
};
const allKinds: Array<Kind> = ["comment", ...loggedKind.options];

/** When it took place, and who took part. */
interface Details {
  day: string;
  contacts: Array<CustomerName>;
}
const checkDay = ({ day }: Details, today: string) =>
  day === ""
    ? "Enter the day on which it took place."
    : day > today
      ? "This day is still to come. Log it once it took place."
      : null;
const PLACEHOLDER = "What was said and what comes next";

function DetailFields({
  details: { day, contacts },
  companyId,
  onChange,
}: {
  details: Details;
  /** Whose contacts come first. */
  companyId: string;
  onChange: (details: Details) => void;
}) {
  const [isPicking, setIsPicking] = useState(false);
  const today = useToday();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        type="date"
        aria-label="Day"
        className="h-7 w-auto"
        value={day}
        max={today}
        onChange={({ target }) => {
          onChange({ day: target.value, contacts });
        }}
      />
      {contacts.map(({ id, name }) => (
        <Button
          key={id}
          type="button"
          variant="secondary"
          size="sm"
          className="max-w-full min-w-0"
          aria-label={`Remove ${name}`}
          onClick={() => {
            onChange({ day, contacts: contacts.filter((contact) => contact.id !== id) });
          }}
        >
          <span className="truncate">{name}</span>
          <X aria-hidden data-icon="inline-end" />
        </Button>
      ))}
      <Popover open={isPicking} onOpenChange={setIsPicking}>
        <PopoverTrigger render={<Button type="button" variant="ghost" size="sm" />}>
          <Plus aria-hidden data-icon="inline-start" />
          Contact
        </PopoverTrigger>
        <PopoverContent align="start" aria-label="Who took part">
          <ContactOptions
            companyId={companyId}
            without={contacts.map(({ id }) => id)}
            onChoose={(contact) => {
              setIsPicking(false);
              if (contact) {
                onChange({ day, contacts: [...contacts, contact] });
              }
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

/** Where someone writes a comment, or what a call, meeting or email was about. */
export function LogBox({
  place,
  drafts,
  companyId,
  contacts,
  onLogged,
}: {
  place: SalesPlace;
  drafts: Boxes["drafts"];
  companyId: string;
  /** Who took part unless someone says otherwise. */
  contacts: Array<CustomerName>;
  onLogged: () => void;
}) {
  const today = useToday();
  const [kind, setKind] = useState<Kind>("comment");
  const [changed, setChanged] = useState<Details | null>(null);
  const details = changed ?? { day: today, contacts };
  const sent = useRef({ what: "", id: "" });
  /** The same request again has the same ID, and one with another day or contact is another one. */
  const idOf = (draftId: string, contactIds: Array<string>) => {
    const what = [draftId, kind, details.day, ...contactIds].join(" ");
    if (sent.current.what !== what) {
      sent.current = { what, id: crypto.randomUUID() };
    }
    return sent.current.id;
  };
  const shared = { place, drafts, name: "new" };
  return (
    <div className="grid gap-2">
      <ToggleGroup
        variant="outline"
        size="sm"
        spacing={0}
        aria-label="What to add"
        value={[kind]}
        onValueChange={([next]) => {
          // Pressing the one that is on would leave none.
          setKind(allKinds.find((each) => each === next) ?? kind);
        }}
      >
        {allKinds.map((each) => {
          const { name, icon: Icon } = kinds[each];
          return (
            <ToggleGroupItem key={each} value={each}>
              <Icon aria-hidden data-icon="inline-start" className="max-sm:hidden" />
              {name}
            </ToggleGroupItem>
          );
        })}
      </ToggleGroup>
      {kind === "comment" ? (
        <CommentBox
          key="comment"
          {...shared}
          label="Comment"
          icon={Send}
          action="Comment"
          send={(id, body) => place.add({ id, parentId: null, body })}
        />
      ) : (
        <CommentBox
          key="logged"
          {...shared}
          label={`About the ${kind}`}
          icon={kinds[kind].icon}
          action={`Log ${kind}`}
          placeholder={`${PLACEHOLDER}, or @ to ask a teammate or an agent`}
          check={() => checkDay(details, today)}
          send={(id, body) => {
            const contactIds = details.contacts.map((contact) => contact.id);
            return place.log({
              kind,
              id: idOf(id, contactIds),
              day: details.day,
              contactIds,
              body,
            });
          }}
          onSent={() => {
            setKind("comment");
            setChanged(null);
            onLogged();
          }}
        >
          <DetailFields details={details} companyId={companyId} onChange={setChanged} />
        </CommentBox>
      )}
    </div>
  );
}

function EditLogged({
  line,
  boxes,
  place,
  companyId,
  onClosed,
}: {
  line: LoggedLine;
  boxes: Boxes;
  place: SalesPlace;
  companyId: string;
  onClosed: () => void;
}) {
  const { workspace } = useShell();
  const { data: all, error } = useMentionables();
  const today = useToday();
  const [details, setDetails] = useState<Details>({ day: line.day, contacts: line.contacts });
  const { drafts } = boxes;
  const name = `edit ${line.id}`;
  // It leaves the screen when its author deletes it in another window.
  useEffect(
    () => () => {
      drafts.set(name, null);
    },
    [drafts, name],
  );
  if (!all) {
    return error ? <ErrorText>{explain(error)}</ErrorText> : <Loading />;
  }
  const body = withAddresses(line.body ?? "", workspace.id, location);
  return (
    <CommentBox
      place={place}
      drafts={drafts}
      name={name}
      start={{ id: line.id, ...toTyped({ ...line, body }, all) }}
      isFocused
      label={`About the ${line.what}`}
      icon={Save}
      action="Save"
      placeholder={PLACEHOLDER}
      check={() => checkDay(details, today)}
      send={(_, words) =>
        place.change(line.id, {
          kind: "logged",
          day: details.day,
          contactIds: details.contacts.map((contact) => contact.id),
          body: words,
        })
      }
      onSent={onClosed}
      onCancel={onClosed}
    >
      <DetailFields details={details} companyId={companyId} onChange={setDetails} />
    </CommentBox>
  );
}

/** A call, meeting or email. Its author can change it where `writing` is there. */
export function Logged({
  line,
  where,
  writing,
}: {
  line: LoggedLine;
  /** Leads to what it is about, if that is not on the screen. */
  where?: ReactNode;
  writing: { boxes: Boxes; place: SalesPlace; companyId: string } | null;
}) {
  const { me, workspace } = useShell();
  const article = useRef<HTMLElement>(null);
  const [isEditing, setIsEditing] = useState(false);
  const { id, what, day, by, at, body, contacts, mentions, editedAt, thread } = line;
  const Icon = kinds[what].icon;
  const names = contacts.map(({ name }) => name).join(", ");
  return (
    <article
      ref={article}
      tabIndex={-1}
      aria-label={`${loggedKindName[what]}${names && ` with ${names}`}`}
      className="flex gap-3 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span className="flex h-7 w-6 shrink-0 items-center justify-center">
        <Icon aria-hidden className="size-4" />
      </span>
      <div className="grid min-w-0 flex-1 gap-1">
        <div className="flex min-h-7 items-center gap-2">
          <p className="min-w-0 wrap-anywhere">
            <span className="font-medium text-foreground">
              {loggedKindName[what]}
              {contacts.map((contact, index) => (
                <Fragment key={contact.id}>
                  {index === 0 ? " with " : ", "}
                  <Link
                    to={customerPath(workspace.id, { kind: "contact", id: contact.id })}
                    className="rounded-sm outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    {contact.name}
                  </Link>
                </Fragment>
              ))}
            </span>{" "}
            <time dateTime={day}>{formatDay(day)}</time>
            {" · "}
            <span title={`Logged ${formatInstant(at)}`}>{by.name}</span>
            {editedAt ? <span title={formatInstant(editedAt)}> · Edited</span> : null}
            {thread ? (
              <>
                {" · "}
                <ThreadLink thread={thread} />
              </>
            ) : null}
            {where ? <> · {where}</> : null}
          </p>
          {writing && line.authorId === me.user.id && !isEditing ? (
            <OwnMenu
              what={what}
              scope={writing.place.scope}
              remove={() => writing.place.remove(id)}
              onDeleted={writing.boxes.onDeleted}
              onEdit={() => {
                setIsEditing(true);
              }}
            />
          ) : null}
        </div>
        {writing && isEditing ? (
          <EditLogged
            {...writing}
            line={line}
            onClosed={() => {
              setIsEditing(false);
              article.current?.focus();
            }}
          />
        ) : (
          <div className="text-foreground [&_p]:whitespace-pre-line">
            <Markdown workspaceId={workspace.id} text={body ?? ""} people={mentions} />
          </div>
        )}
      </div>
    </article>
  );
}
