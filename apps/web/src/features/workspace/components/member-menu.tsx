import { can } from "@company/shared";
import type { Member, MemberRole } from "@company/shared";
import { Crown, KeyRound, ShieldCheck, UserMinus, UserRound, Wallet } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { RowMenu } from "@/components/common/row-menu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { PersonBudgetDialog } from "@/features/usage/parts/budget-dialog";
import { useChangeRole, useSendPasswordReset } from "@/features/workspace/api/mutations";
import { MemberQuestion } from "@/features/workspace/components/member-question";
import type { Asked } from "@/features/workspace/components/member-question";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

/** What a manager does with a teammate. */
export function MemberMenu({ member, isSelf }: { member: Member; isSelf: boolean }) {
  const { workspace } = useShell();
  const { name, email, userId } = member;
  const isOwner = member.role === "owner";
  const otherRole: MemberRole = member.role === "admin" ? "member" : "admin";

  const changeRole = useChangeRole(workspace.id, userId, otherRole);
  const reset = useSendPasswordReset(workspace.id, userId);
  const [asked, setAsked] = useState<Asked>("remove");
  const [isAsking, setIsAsking] = useState(false);
  const [isBudgeting, setIsBudgeting] = useState(false);

  const ask = (question: Asked) => {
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
      <MemberQuestion
        member={member}
        asked={asked}
        changeRole={changeRole}
        isOpen={isAsking}
        onOpenChange={setIsAsking}
      />
    </>
  );
}
