import { loggedKindName } from "@company/shared";
import type { LoggedLine } from "@company/shared";
import { Save } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ErrorText, Loading } from "@/components/common/feedback";
import { TextLink } from "@/components/common/text-link";
import type { SalesPlace } from "@/features/comments/api/mutations";
import { toTyped, withAddresses } from "@/features/comments/model/comments";
import { CommentBox } from "@/features/comments/parts/comment-box";
import { OwnMenu } from "@/features/comments/parts/own-menu";
import type { Boxes } from "@/features/comments/parts/use-comment-boxes";
import { useMentionables } from "@/features/comments/parts/use-mentionables";
import { customerPath } from "@/features/customers/model/address";
import { Markdown } from "@/features/editor/parts/markdown";
import { ThreadLink } from "@/features/people/parts/author";
import type { Details } from "@/features/sales-activity/model/logged";
import { checkDay } from "@/features/sales-activity/model/logged";
import { kinds } from "@/features/sales-activity/parts/kinds";
import { useShell, useToday } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { formatDay, formatInstant } from "@/lib/format/time";
import { PLACEHOLDER, LogDetails } from "./log-details.tsx";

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
      <LogDetails details={details} companyId={companyId} onChange={setDetails} />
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
                  <TextLink
                    to={customerPath(workspace.id, { kind: "contact", id: contact.id })}
                    className="rounded-sm"
                  >
                    {contact.name}
                  </TextLink>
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
