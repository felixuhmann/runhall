import { can, endpoints } from "@company/shared";
import type { Member, MemberRole } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { UserRound } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { Confirm } from "@/components/confirm";
import { ErrorText, Loaded, Notice, Unavailable } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { ActionRow, BackLink, Panel } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { call } from "@/lib/api";
import { explain, roleAccess, roleName } from "@/lib/messages";
import { meQuery, peopleQuery, useChange, workspaceQuery } from "@/lib/queries";
import { useShell } from "@/routes/shell";

export function Teammate() {
  const { workspace } = useShell();
  const { userId } = useParams();
  const query = useQuery(peopleQuery(workspace.id));
  return (
    <Loaded query={query}>
      {({ members }) => {
        const member = members.find((person) => person.userId === userId);
        return member ? (
          <MemberDetail key={userId} member={member} />
        ) : (
          <Unavailable workspace={workspace} />
        );
      }}
    </Loaded>
  );
}

function MemberDetail({ member }: { member: Member }) {
  const { me, workspace } = useShell();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [notice, setNotice] = useState("");
  const { name, email, userId } = member;
  const params = { workspaceId: workspace.id, userId };
  const teammates = `/w/${workspace.id}/teammates`;

  const isSelf = userId === me.user.id;
  const isOwner = member.role === "owner";
  const isManager = can(workspace, "people.manage");
  const otherRole: MemberRole = member.role === "admin" ? "member" : "admin";
  const otherRoleText = otherRole === "admin" ? "an admin" : "a member";

  const changeRole = useChange(workspace.id, () =>
    call(endpoints.changeRole, params, { role: otherRole }),
  );
  const reset = useChange(workspace.id, () => call(endpoints.sendPasswordReset, params, null));
  const transfer = useChange(workspace.id, () =>
    call(endpoints.transferOwnership, { workspaceId: workspace.id }, { userId }),
  );
  const remove = useChange(workspace.id, () => call(endpoints.removeMember, params, null));
  const leave = useMutation({
    mutationFn: () => call(endpoints.removeMember, params, null),
    // Also after a failure, since the request may have arrived even if the answer did not.
    onSettled: () => client.refetchQueries({ queryKey: meQuery.queryKey }),
    onError: () => client.invalidateQueries({ queryKey: workspaceQuery(workspace.id).queryKey }),
  });

  return (
    <>
      <BackLink to={teammates}>Teammates</BackLink>
      <Heading title={name} workspace={workspace.name} />
      <p className="mt-3 text-muted wrap-anywhere">{email}</p>
      {notice ? <Notice>{notice}</Notice> : null}
      <Panel icon={UserRound} title={`${roleName[member.role]} access`}>
        {roleAccess[member.role]}
      </Panel>
      <div className="mt-4">
        {isManager && !isOwner ? (
          <ActionRow
            title="Role"
            text={`${otherRole === "admin" ? "Admin" : "Member"}: ${roleAccess[otherRole]}`}
          >
            {isSelf ? (
              <Confirm
                trigger="Make member"
                title="Give up admin access?"
                body="You will no longer manage people or settings, and your pending invitations stop working. An admin or the owner can restore your access."
                action="Become a member"
                mutation={changeRole}
                onDone={() => {
                  setNotice("You are now a member.");
                }}
              />
            ) : (
              <Button
                variant="link"
                pending={changeRole.isPending}
                onClick={() => {
                  changeRole.mutate(undefined, {
                    onSuccess: () => {
                      setNotice(`${name} is now ${otherRoleText}.`);
                    },
                  });
                }}
              >
                Make {otherRole}
              </Button>
            )}
            {changeRole.error && !isSelf ? (
              <ErrorText>{explain(changeRole.error)}</ErrorText>
            ) : null}
          </ActionRow>
        ) : null}
        {isManager && !isSelf ? (
          <ActionRow
            title="Sign-in help"
            text={`Send a link to choose a new password. It goes to ${email}.`}
          >
            <Button
              variant="link"
              pending={reset.isPending}
              onClick={() => {
                reset.mutate(undefined, {
                  onSuccess: () => {
                    setNotice(`A password reset link was sent to ${email}.`);
                  },
                });
              }}
            >
              Send link
            </Button>
            {reset.error ? <ErrorText>{explain(reset.error)}</ErrorText> : null}
          </ActionRow>
        ) : null}
        {can(workspace, "workspace.transfer") && !isSelf ? (
          <ActionRow
            title="Ownership"
            text="A workspace has one owner. You would stay as an admin."
          >
            <Confirm
              trigger="Transfer ownership"
              title={`Transfer ownership to ${name}?`}
              body={`${name} will own ${workspace.name}. You will remain an admin. Only ${name} can transfer it back.`}
              action="Transfer ownership"
              mutation={transfer}
              onDone={() => {
                setNotice(`${name} now owns ${workspace.name}. You are an admin.`);
              }}
            />
          </ActionRow>
        ) : null}
        {isSelf && isOwner ? (
          <ActionRow
            title="Leave workspace"
            text="You own this workspace. Transfer ownership to a teammate before you leave."
          />
        ) : null}
        {isSelf && !isOwner ? (
          <ActionRow
            title="Leave workspace"
            text="You lose access right away, and pending invitations you sent stop working."
          >
            <Confirm
              trigger="Leave"
              title={`Leave ${workspace.name}?`}
              body="You lose access right away, and what you asked is deleted. You need a new invitation to return."
              action="Leave workspace"
              mutation={leave}
              onDone={() => void navigate("/", { replace: true })}
            />
          </ActionRow>
        ) : null}
        {isManager && !isSelf && !isOwner ? (
          <ActionRow
            title="Remove from workspace"
            text="Their access ends right away, and pending invitations they sent stop working."
          >
            <Confirm
              trigger="Remove"
              title={`Remove ${name}?`}
              body={`${name} loses access to ${workspace.name} right away, and what they asked is deleted. You can invite them again later.`}
              action="Remove teammate"
              mutation={remove}
              onDone={() => void navigate(teammates, { replace: true })}
            />
          </ActionRow>
        ) : null}
      </div>
    </>
  );
}
