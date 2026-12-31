import { can, endpoints } from "@company/shared";
import type { Invitation, Member, MemberRole, ReadRole } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import {
  Crown,
  KeyRound,
  MailX,
  Send,
  ShieldCheck,
  UserMinus,
  UserPlus,
  UserRound,
  Wallet,
} from "lucide-react";
import { parseAsBoolean, parseAsStringLiteral, useQueryState } from "nuqs";
import { useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import type { Question } from "@/components/common/confirm";
import { Loaded } from "@/components/common/feedback";
import { RowMenu } from "@/components/common/row-menu";
import { Screen } from "@/components/common/screen";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useLeaving } from "@/features/issues/parts/leaving";
import { PersonAvatar } from "@/features/people/parts/names";
import { PersonBudgetDialog } from "@/features/usage/parts/budget-dialog";
import { peopleQuery } from "@/features/workspace/api/queries";
import { InviteDialog } from "@/features/workspace/components/invite-dialog";
import { filterPeople, peopleFilters } from "@/features/workspace/model/people";
import { explainInvite, roleName } from "@/features/workspace/model/wording";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { useChange } from "@/lib/api/use-change";

const show = parseAsStringLiteral(peopleFilters.map(({ value }) => value)).withDefault("all");

export function Members() {
  const { workspace } = useShell();
  const query = useQuery(peopleQuery(workspace.id));
  const [filter, setFilter] = useQueryState("show", show);
  const [isInviting, setIsInviting] = useQueryState("invite", parseAsBoolean.withDefault(false));
  const isManager = can(workspace.role, "people.manage");
  return (
    <Screen
      title="Teammates"
      actions={
        isManager ? (
          <Button size="sm" onClick={() => void setIsInviting(true)}>
            <UserPlus aria-hidden data-icon="inline-start" />
            Invite
          </Button>
        ) : null
      }
    >
      <Loaded query={query}>
        {(people) => {
          const { members, invitations } = filterPeople(people, filter);
          return (
            <>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <Select
                  items={peopleFilters}
                  value={filter}
                  onValueChange={(value) => void setFilter(value)}
                >
                  <SelectTrigger aria-label="Show">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false}>
                    {peopleFilters.map(({ value, label }) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-sm text-muted-foreground">
                  {people.seats.used} of {people.seats.limit} seats used
                </p>
              </div>
              <Table>
                <TableCaption className="sr-only">People in {workspace.name}</TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {members.map((member) => (
                    <MemberRow key={member.userId} member={member} readRoles={people.readRoles} />
                  ))}
                  {invitations.map((invitation) => (
                    <InvitationRow key={invitation.id} invitation={invitation} />
                  ))}
                  {members.length + invitations.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center">
                        Nobody matches this filter.
                      </TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
              {isManager ? (
                <InviteDialog
                  isOpen={isInviting}
                  onOpenChange={(isOpen) => void setIsInviting(isOpen)}
                  seatsLeft={people.seats.limit - people.seats.used}
                />
              ) : null}
            </>
          );
        }}
      </Loaded>
    </Screen>
  );
}

function PersonRow({
  name,
  note,
  email,
  role,
  menu,
}: {
  name: string;
  note?: string;
  email: string;
  role: string;
  menu: ReactNode;
}) {
  return (
    <TableRow>
      <TableCell>
        <span className="flex items-center gap-2">
          <PersonAvatar name={name} />
          <span className="max-w-48 truncate font-medium">{name}</span>
          {note ? <Badge variant="secondary">{note}</Badge> : null}
        </span>
      </TableCell>
      <TableCell className="max-w-64 truncate">{email}</TableCell>
      <TableCell className="max-w-64 truncate" title={role}>
        {role}
      </TableCell>
      <TableCell className="text-right">{menu}</TableCell>
    </TableRow>
  );
}

function MemberRow({ member, readRoles }: { member: Member; readRoles: Array<ReadRole> }) {
  const { me, workspace } = useShell();
  const { name, email, role, userId } = member;
  const isSelf = userId === me.user.id;
  const readable = readRoles.filter(({ memberIds }) => memberIds.includes(userId));
  return (
    <PersonRow
      name={name}
      {...(isSelf ? { note: "You" } : {})}
      email={email}
      role={[roleName[role], ...readable.map((readRole) => readRole.name)].join(", ")}
      menu={
        can(workspace.role, "people.manage") ? <MemberMenu member={member} isSelf={isSelf} /> : null
      }
    />
  );
}

function MemberMenu({ member, isSelf }: { member: Member; isSelf: boolean }) {
  const { workspace } = useShell();
  const { name, email, userId } = member;
  const params = { workspaceId: workspace.id, userId };
  const isOwner = member.role === "owner";
  const otherRole: MemberRole = member.role === "admin" ? "member" : "admin";

  const changeRole = useChange(workspace.id, () =>
    call(endpoints.changeRole, params, { role: otherRole }),
  );
  const reset = useChange(workspace.id, () => call(endpoints.sendPasswordReset, params, null));
  const transfer = useChange(workspace.id, () =>
    call(endpoints.transferOwnership, { workspaceId: workspace.id }, { userId }),
  );
  const remove = useChange(workspace.id, () => call(endpoints.removeMember, params, null));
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

function InvitationRow({ invitation }: { invitation: Invitation }) {
  const { workspace } = useShell();
  const { email, role, status } = invitation;
  return (
    <PersonRow
      name={email}
      note={status === "expired" ? "Expired" : "Pending"}
      email={email}
      role={roleName[role]}
      menu={
        can(workspace.role, "people.manage") ? <InvitationMenu invitation={invitation} /> : null
      }
    />
  );
}

function InvitationMenu({ invitation: { id: invitationId, email } }: { invitation: Invitation }) {
  const { workspace } = useShell();
  const params = { workspaceId: workspace.id, invitationId };
  const [isRevoking, setIsRevoking] = useState(false);
  const resend = useChange(workspace.id, () => call(endpoints.resendInvitation, params, null));
  const revoke = useChange(workspace.id, () => call(endpoints.revokeInvitation, params, null));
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
