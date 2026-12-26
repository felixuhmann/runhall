import type { AgentRoles, ReadRole } from "@company/shared";
import { Plus, TriangleAlert } from "lucide-react";
import { Checklist, RolesGroup, toggled } from "@/components/checklist";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldTitle } from "@/components/ui/field";
import { accessWith, describeReads } from "@/lib/agents";
import { formatNames } from "@/lib/messages";
import { useShell } from "@/routes/shell";

/** How this person stands to an agent with these roles. */
export function useAccessWith(roles: AgentRoles, readRoles: Array<ReadRole>) {
  const { me, workspace } = useShell();
  return accessWith(roles, readRoles, {
    userId: me.user.id,
    isOwner: workspace.role === "owner",
    isAdmin: workspace.role === "admin",
  });
}

/**
 * The roles a public agent reads with and the roles that can change it. Says in plain words what
 * each choice means, before anything is saved.
 */
export function AgentRolesFields({
  roles,
  readRoles,
  onChange,
}: {
  roles: AgentRoles;
  readRoles: Array<ReadRole>;
  onChange: (roles: AgentRoles) => void;
}) {
  const { workspace } = useShell();
  const { mine, reads, missing, canEdit } = useAccessWith(roles, readRoles);
  const [own] = mine;
  return (
    <>
      <Field>
        <FieldTitle>Reads with</FieldTitle>
        {readRoles.length > 0 ? (
          <Checklist label="Roles it reads with" placeholder="Find roles…">
            <RolesGroup
              roles={readRoles}
              chosen={roles.reads}
              onToggle={(id) => {
                onChange({ ...roles, reads: toggled(roles.reads, id) });
              }}
            />
          </Checklist>
        ) : null}
        <FieldDescription>
          {describeReads(reads, workspace.name)}
          {readRoles.length === 0
            ? ` There are no roles yet. ${workspace.owner.name} adds them under Roles.`
            : null}
        </FieldDescription>
        {missing.length > 0 ? (
          <Alert>
            <TriangleAlert />
            <AlertDescription>
              You are not in {formatNames(missing.map(({ name }) => name))}, so you cannot use this
              agent yourself.
            </AlertDescription>
          </Alert>
        ) : null}
      </Field>
      <Field>
        <FieldTitle>Can edit</FieldTitle>
        {readRoles.length > 0 ? (
          <Checklist label="Roles that can edit it" placeholder="Find roles…">
            <RolesGroup
              roles={readRoles}
              chosen={roles.edits}
              onToggle={(id) => {
                onChange({ ...roles, edits: toggled(roles.edits, id) });
              }}
            />
          </Checklist>
        ) : null}
        <FieldDescription>
          The owner and admins can always change or delete it. People in these roles can too, and
          they can give it any role. Whoever creates it cannot, unless they are one of these.
        </FieldDescription>
        {canEdit ? null : (
          <Alert>
            <TriangleAlert />
            <AlertDescription>
              <p>
                {own
                  ? "You cannot change this agent once it is saved. To keep it editable, let a role you are in edit it."
                  : "You are in no role, so you cannot change this agent once it is saved. Only the owner and admins can."}
              </p>
              {own ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onChange({ ...roles, edits: [...roles.edits, own.id] });
                  }}
                >
                  <Plus aria-hidden data-icon="inline-start" />
                  Let {own.name} edit it
                </Button>
              ) : null}
            </AlertDescription>
          </Alert>
        )}
      </Field>
    </>
  );
}
