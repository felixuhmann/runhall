import { can } from "@company/shared";
import type { Member, MemberRole } from "@company/shared";
import { Crown, KeyRound, Send, ShieldCheck, UserMinus, UserRound, Wallet } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import type { Question } from "@/components/common/confirm";
import { RowMenu } from "@/components/common/row-menu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useLeaving } from "@/features/issues/parts/leaving";
import { PersonBudgetDialog } from "@/features/usage/parts/budget-dialog";
import {
  useChangeRole,
  useRemoveMember,
  useSendPasswordReset,
  useTransferOwnership,
} from "@/features/workspace/api/mutations";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

export function MemberMenu({ member, isSelf }: { member: Member; isSelf: boolean }) {
  const { workspace } = useShell();
  const { name, email, userId } = member;
  const isOwner = member.role === "owner";
  const otherRole: MemberRole = member.role === "admin" ? "member" : "admin";

  const changeRole = useChangeRole(workspace.id, userId, otherRole);
  const reset = useSendPasswordReset(workspace.id, userId);
  const transfer = useTransferOwnership(workspace.id, userId);
  const remove = useRemoveMember(workspace.id, userId);
  const [asked, setAsked] = useState<"stepDown" | "transfer" | "remove">("remove");
  const [isAsking, setIsAsking] = useState(false);
  const [isBudgeting, setIsBudgeting] = useState(false);
  // Removing loads everything again, and the question must not change meanwhile.
  const isCounting = isAsking && asked === "remove" && !remove.isPending;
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
  } satisfies Record<typeof asked, Question>;
  const ask = (question: typeof asked) => {
    setAsked(question);
    setIsAsking(true);
  };

  return (
    <>
      <RowMenu name={name}>
        {isOwner ? null : (
          <DropdownMenuItem
            onClick={() => {
              if (isSelf) {
                ask("stepDown");
                return;
              }
              changeRole.mutate(undefined, {
                onSuccess: () =>
                  toast.success(
                    `${name} is now ${otherRole === "admin" ? "an admin" : "a member"}.`,
                  ),
                onError: (error) => toast.error(explain(error)),
              });
            }}
          >
            {otherRole === "admin" ? <ShieldCheck /> : <UserRound />}
            Make {otherRole}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onClick={() => {
            setIsBudgeting(true);
          }}
        >
          <Wallet />
          Set budget
        </DropdownMenuItem>
        {isSelf ? null : (
          <DropdownMenuItem
            onClick={() => {
              reset.mutate(undefined, {
                onSuccess: () => toast.success(`A password reset link was sent to ${email}.`),
                onError: (error) => toast.error(explain(error)),
              });
            }}
          >
            <KeyRound />
            Send password reset
          </DropdownMenuItem>
        )}
        {can(workspace.role, "workspace.transfer") && !isSelf ? (
          <DropdownMenuItem
            onClick={() => {
              ask("transfer");
            }}
          >
            <Crown />
            Transfer ownership
          </DropdownMenuItem>
        ) : null}
        {isSelf || isOwner ? null : (
          <DropdownMenuItem
            variant="destructive"
            onClick={() => {
              ask("remove");
            }}
          >
            <UserMinus />
            Remove
          </DropdownMenuItem>
        )}
      </RowMenu>
      <PersonBudgetDialog isOpen={isBudgeting} onOpenChange={setIsBudgeting} member={member} />
      <Confirm {...questions[asked]} isOpen={isAsking} onOpenChange={setIsAsking} />
    </>
  );
}
