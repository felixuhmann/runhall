import type { Issue } from "@company/shared";
import {
  Bot,
  Box as ProjectIcon,
  Building2,
  Calendar,
  Handshake,
  Link2,
  Pencil,
  Plus,
  Send,
  Tag,
  Trash2,
  Undo2,
  UserMinus,
  UserRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useIssueComments } from "@/features/comments/api/mutations";
import { commentsIn } from "@/features/comments/model/comments";
import type { CommentDrafts } from "@/features/comments/model/comments";
import { ChangeLine, LineIcon } from "@/features/comments/parts/activity";
import { ActivityHeading } from "@/features/comments/parts/activity-heading";
import { CommentBox } from "@/features/comments/parts/comment-box";
import type { SaveText } from "@/features/comments/parts/comment-box";
import { Comment } from "@/features/comments/parts/comments";
import { DeletedBoxes } from "@/features/comments/parts/deleted-boxes";
import { useCommentBoxes } from "@/features/comments/parts/use-comment-boxes";
import { describeActivity } from "@/features/issues/model/wording";
import type { IssueEvent } from "@/features/issues/model/wording";
import { PriorityIcon, StatusIcon } from "@/features/issues/parts/icons";
import { useShell } from "@/hooks/use-shell";

const icons: Record<Exclude<IssueEvent["kind"], "status" | "priority">, LucideIcon> = {
  created: Plus,
  title: Pencil,
  text: Pencil,
  assignee: UserRound,
  agent: Bot,
  due: Calendar,
  label: Tag,
  project: ProjectIcon,
  deal: Handshake,
  customer: Building2,
  assignee_left: UserMinus,
  relation: Link2,
  trashed: Trash2,
  restored: Undo2,
};

function EventIcon({ line }: { line: IssueEvent }) {
  if (line.kind === "status") {
    return <StatusIcon status={line.to} />;
  }
  if (line.kind === "priority") {
    return <PriorityIcon priority={line.to} />;
  }
  return <LineIcon icon={icons[line.kind]} />;
}

function EventLine({ line }: { line: IssueEvent }) {
  const { workspace } = useShell();
  return (
    <ChangeLine line={line} icon={<EventIcon line={line} />}>
      {describeActivity(line, workspace.issuePrefix)}
    </ChangeLine>
  );
}

/** What happened to an issue and what people say about it, and where to say more. */
export function Activity({
  issue,
  drafts,
  saveText,
}: {
  issue: Issue;
  drafts: CommentDrafts;
  saveText: SaveText;
}) {
  const place = useIssueComments(issue.number);
  const { boxes, heading } = useCommentBoxes({ place, drafts, saveText });
  const known = new Set(commentsIn(issue).map(({ id }) => id));
  return (
    <section aria-label="Activity" className="grid content-start gap-4">
      <ActivityHeading
        heading={heading}
        place={place}
        following={issue.following}
        news="comments and closing"
      />
      <ol className="grid gap-4 text-sm text-muted-foreground">
        {issue.activity.map((line, index) =>
          line.kind === "comment" ? (
            <li key={line.id}>
              <Comment comment={line} boxes={boxes}>
                {line.replies.length > 0 ? (
                  <ol className="grid gap-4 py-2">
                    {line.replies.map((reply) => (
                      <li key={reply.id}>
                        <Comment comment={reply} boxes={boxes} />
                      </li>
                    ))}
                  </ol>
                ) : null}
              </Comment>
            </li>
          ) : (
            <li key={index}>
              <EventLine line={line} />
            </li>
          ),
        )}
      </ol>
      <DeletedBoxes boxes={boxes} known={known} />
      <CommentBox
        place={place}
        drafts={drafts}
        saveText={saveText}
        name="new"
        label="Comment"
        icon={Send}
        action="Comment"
        send={(id, body) => place.add({ id, parentId: null, body })}
      />
    </section>
  );
}
