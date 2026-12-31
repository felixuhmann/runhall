import { Bell, BellRing } from "lucide-react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { useInPlace } from "@/features/comments/api/mutations";
import type { CommentPlace } from "@/features/comments/api/mutations";
import { explain } from "@/lib/api/explain";

export function Follow({
  place,
  following,
  news,
}: {
  place: CommentPlace;
  following: boolean;
  /** What a follower hears about, such as comments. */
  news: string;
}) {
  const follow = useInPlace(place.scope, place.follow);
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
      {follow.error ? <ErrorText>{explain(follow.error)}</ErrorText> : null}
      <PendingButton
        variant="ghost"
        size="sm"
        icon={following ? BellRing : Bell}
        pending={follow.isPending}
        title={following ? `Stop hearing about ${news}` : `Hear about ${news} in your inbox`}
        onClick={() => {
          follow.mutate(!following);
        }}
      >
        {following ? "Following" : "Follow"}
      </PendingButton>
    </div>
  );
}
