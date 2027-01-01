import type { Invitation } from "@company/shared";
import { MailX, Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import { RowMenu } from "@/components/common/row-menu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useResendInvitation, useRevokeInvitation } from "@/features/workspace/api/mutations";
import { explainInvite } from "@/features/workspace/model/wording";
import { useShell } from "@/hooks/use-shell";

export function InvitationMenu({
  invitation: { id: invitationId, email },
}: {
  invitation: Invitation;
}) {
  const { workspace } = useShell();
  const [isRevoking, setIsRevoking] = useState(false);
  const resend = useResendInvitation(workspace.id, invitationId);
  const revoke = useRevokeInvitation(workspace.id, invitationId);
  return (
    <>
      <RowMenu name={email}>
        <DropdownMenuItem
          onClick={() => {
            resend.mutate(undefined, {
              onSuccess: () =>
                toast.success(
                  `A new invitation was sent to ${email}. The earlier link stopped working.`,
                ),
              onError: (error) => toast.error(explainInvite(error)),
            });
          }}
        >
          <Send />
          Send again
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          onClick={() => {
            setIsRevoking(true);
          }}
        >
          <MailX />
          Revoke
        </DropdownMenuItem>
      </RowMenu>
      <Confirm
        isOpen={isRevoking}
        onOpenChange={setIsRevoking}
        icon={MailX}
        title="Revoke this invitation?"
        body={`The link sent to ${email} will stop working.`}
        action="Revoke invitation"
        mutation={revoke}
        onDone={() => toast.success(`The invitation to ${email} was revoked.`)}
      />
    </>
  );
}
