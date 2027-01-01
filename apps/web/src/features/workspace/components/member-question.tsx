import type { Member } from "@company/shared";
import { Crown, UserMinus, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import type { Question } from "@/components/common/confirm";
import { useLeaving } from "@/features/issues/parts/leaving";
import { useRemoveMember, useTransferOwnership } from "@/features/workspace/api/mutations";
import { useShell } from "@/hooks/use-shell";

export type Asked = "stepDown" | "transfer" | "remove";

/** Asks before a manager gives something up or takes it from a teammate. */
export function MemberQuestion({
  member: { name, userId },
  asked,
  changeRole,
  isOpen,
  onOpenChange,
}: {
  member: Member;
  asked: Asked;
  changeRole: Question["mutation"];
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}) {
  const { workspace } = useShell();
  const transfer = useTransferOwnership(workspace.id, userId);
  const remove = useRemoveMember(workspace.id, userId);
  // Removing loads everything again, and the question must not change meanwhile.
  const isCounting = isOpen && asked === "remove" && !remove.isPending;
  const { sentence, ...count } = useLeaving(`${name} is`, userId, isCounting);

  const questions = {
    stepDown: {
      icon: UserRound,
      title: "Give up admin access?",
      body: "You will no longer manage people or settings, and your pending invitations stop working. An admin or the owner can restore your access.",
      action: "Become a member",
      mutation: changeRole,
      onDone: () => toast.success("You are now a member."),
    },
    transfer: {
      icon: Crown,
      title: `Transfer ownership to ${name}?`,
      body: `${name} will own ${workspace.name}. You will remain an admin. Only ${name} can transfer it back.`,
      action: "Transfer ownership",
      mutation: transfer,
      onDone: () => toast.success(`${name} now owns ${workspace.name}. You are an admin.`),
    },
    remove: {
      icon: UserMinus,
      title: `Remove ${name}?`,
      body: `${name} loses access to ${workspace.name} right away. Threads that only they could read are deleted, and shared threads stay. Agents they shared stay with whoever has them. You can invite them again later.${sentence}`,
      ...count,
      action: "Remove member",
      mutation: remove,
      onDone: () => toast.success(`${name} was removed.`),
    },
  } satisfies Record<Asked, Question>;
  return <Confirm {...questions[asked]} isOpen={isOpen} onOpenChange={onOpenChange} />;
}
