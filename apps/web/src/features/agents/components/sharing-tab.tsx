import type { Agent } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Share2, UserMinus } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import { Loaded } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { useStopSharing } from "@/features/agents/api/mutations";
import { ShareDialog } from "@/features/agents/components/share-agent-dialog";
import { PersonAvatar } from "@/features/people/parts/names";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useShell } from "@/hooks/use-shell";
import { formatNames } from "@/lib/format/names";

export function SharingTab({ agent }: { agent: Agent }) {
  const { me, workspace } = useShell();
  const people = useQuery(peopleQuery(workspace.id));
  const [isSharing, setIsSharing] = useState(false);
  const { creator, shares, newest } = agent;
  const isCreator = creator.userId === me.user.id;
  const has = new Set([creator.userId, ...shares.map(({ userId }) => userId)]);
  return (
    <Loaded query={people}>
      {({ members }) => {
        const left = members.filter(({ userId }) => !has.has(userId) && userId !== me.user.id);
        return (
          <div className="grid gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-md text-sm text-muted-foreground">
                Teammates use it with their own access and stay on the version they have until they
                choose Update.
                {isCreator ? null : " You can share it with others, but not with yourself."}
              </p>
              <Button
                size="sm"
                disabled={left.length === 0}
                onClick={() => {
                  setIsSharing(true);
                }}
              >
                <Share2 aria-hidden data-icon="inline-start" />
                Share
              </Button>
            </div>
            <ItemGroup>
              <Person name={creator.name} note="Made it" />
              {shares.map((share) => (
                <Person
                  key={share.userId}
                  name={share.name}
                  note={
                    share.version === newest.number
                      ? "Uses the newest version"
                      : `Uses version ${share.version}. The newest is ${newest.number}.`
                  }
                >
                  <StopSharing agent={agent} share={share} />
                </Person>
              ))}
            </ItemGroup>
            {left.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {members.length === 1
                  ? "You are the only one here. Invite teammates to share it."
                  : "Nobody is left to share it with."}
              </p>
            ) : null}
            <ShareDialog
              isOpen={isSharing}
              onOpenChange={setIsSharing}
              agent={agent}
              members={left}
              onShared={(names) => {
                setIsSharing(false);
                toast.success(`${agent.name} is shared with ${formatNames(names)}.`);
              }}
            />
          </div>
        );
      }}
    </Loaded>
  );
}

function Person({ name, note, children }: { name: string; note: string; children?: ReactNode }) {
  return (
    <Item variant="outline" role="listitem">
      <ItemMedia>
        <PersonAvatar name={name} />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="wrap-anywhere">{name}</ItemTitle>
        <ItemDescription>{note}</ItemDescription>
      </ItemContent>
      <ItemActions>{children}</ItemActions>
    </Item>
  );
}

function StopSharing({ agent, share }: { agent: Agent; share: Agent["shares"][number] }) {
  const { workspace } = useShell();
  const [isAsking, setIsAsking] = useState(false);
  const stop = useStopSharing(workspace.id, agent.id, share.userId);
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        aria-label={`Stop sharing with ${share.name}`}
        onClick={() => {
          setIsAsking(true);
        }}
      >
        <UserMinus aria-hidden data-icon="inline-start" />
        Stop sharing
      </Button>
      <Confirm
        isOpen={isAsking}
        onOpenChange={setIsAsking}
        icon={UserMinus}
        title={`Stop sharing with ${share.name}?`}
        body={`${agent.name} stops what it is doing for ${share.name}. They lose access to their threads with it until you share it again. The accounts they connected to its own MCP servers are removed.`}
        action="Stop sharing"
        mutation={stop}
        onDone={() => toast.success(`${share.name} can no longer use ${agent.name}.`)}
      />
    </>
  );
}
