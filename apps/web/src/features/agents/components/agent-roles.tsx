import type { AgentRoles, ReadRole } from "@company/shared";
import { Plus, TriangleAlert } from "lucide-react";
import { toggled } from "@/components/common/checklist";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldTitle } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { accessWith, describeReads } from "@/features/agents/model/agents";
import { useShell } from "@/hooks/use-shell";
import { formatNames } from "@/lib/format/names";

/** How this person stands to an agent with these roles. */
export function useAccessWith(roles: AgentRoles, readRoles: Array<ReadRole>) {
  const { me, workspace } = useShell();
  return accessWith(roles, readRoles, {
    userId: me.user.id,
    isOwner: workspace.role === "owner",
    isAdmin: workspace.role === "admin",
  });
}

const grants = [
  { grant: "reads", label: (role: string) => `Reads with ${role}` },
  { grant: "edits", label: (role: string) => `${role} can edit` },
] as const;

/**
 * The roles a public agent reads with and the roles that can change it, one row for each role.
 * Says in plain words what each choice means, before anything is saved.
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
  return (
    <Field>
      <FieldTitle>Roles</FieldTitle>
      {readRoles.length > 0 ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Role</TableHead>
              <TableHead>Reads with</TableHead>
              <TableHead>Can edit</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {readRoles.map((role) => {
              const notes = [
                mine.includes(role) ? "You are in it" : null,
                role.unrestricted ? "Reads every page" : null,
              ].filter((note) => note !== null);
              return (
                <TableRow key={role.id}>
                  <TableCell>
                    <div className="max-w-40 wrap-anywhere whitespace-normal">{role.name}</div>
                    {notes.length > 0 ? (
                      <div className="text-xs whitespace-normal text-muted-foreground">
                        {notes.join(" · ")}
                      </div>
                    ) : null}
                  </TableCell>
                  {grants.map(({ grant, label }) => (
                    <TableCell key={grant}>
                      <Switch
                        aria-label={label(role.name)}
                        checked={roles[grant].includes(role.id)}
                        onCheckedChange={() => {
                          onChange({ ...roles, [grant]: toggled(roles[grant], role.id) });
                        }}
                      />
                    </TableCell>
                  ))}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      ) : null}
      <FieldDescription>
        {describeReads(reads, workspace.name)}
        {readRoles.length === 0
          ? ` There are no roles yet. ${workspace.owner.name} adds them under Roles.`
          : null}
      </FieldDescription>
      <FieldDescription>
        The owner and admins can always change or delete it. People in a role that can edit can too,
        and they can give it any role. Whoever creates it cannot, unless they are one of these.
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
      {canEdit ? null : (
        <Alert>
          <TriangleAlert />
          <AlertDescription>
            <p>
              {mine.length > 0
                ? "You cannot change this agent once it is saved. To keep it editable, let a role you are in edit it."
                : "You are in no role, so you cannot change this agent once it is saved. Only the owner and admins can."}
            </p>
            {mine.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {mine.map((own) => (
                  <Button
                    key={own.id}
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
                ))}
              </div>
            ) : null}
          </AlertDescription>
        </Alert>
      )}
    </Field>
  );
}
