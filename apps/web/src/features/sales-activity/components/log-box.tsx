import type { CustomerName } from "@company/shared";
import { Send } from "lucide-react";
import { useRef, useState } from "react";
import { Segmented } from "@/components/common/segmented";
import type { SalesPlace } from "@/features/comments/api/mutations";
import { CommentBox } from "@/features/comments/parts/comment-box";
import type { Boxes } from "@/features/comments/parts/use-comment-boxes";
import type { Details } from "@/features/sales-activity/model/logged";
import { checkDay } from "@/features/sales-activity/model/logged";
import type { Kind } from "@/features/sales-activity/parts/kinds";
import { allKinds, kinds } from "@/features/sales-activity/parts/kinds";
import { useToday } from "@/hooks/use-shell";
import { PLACEHOLDER, LogDetails } from "./log-details.tsx";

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
      <Segmented
        label="What to add"
        options={allKinds.map((value) => {
          const { name, icon: Icon } = kinds[value];
          return {
            value,
            name: (
              <>
                <Icon aria-hidden data-icon="inline-start" className="max-sm:hidden" />
                {name}
              </>
            ),
          };
        })}
        value={kind}
        onChange={setKind}
      />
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
          <LogDetails details={details} companyId={companyId} onChange={setChanged} />
        </CommentBox>
      )}
    </div>
  );
}
