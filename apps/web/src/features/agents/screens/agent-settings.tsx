import { endpoints } from "@company/shared";
import type {
  Agent,
  AgentInput,
  AgentRoles,
  AgentVersion,
  ReadRole,
  SaveAgentInput,
} from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronRight,
  Copy,
  History,
  MessageSquare,
  Save,
  Share2,
  Trash2,
  Undo2,
  UserMinus,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { Confirm } from "@/components/common/confirm";
import { bringIntoView, Conflict } from "@/components/common/conflict";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { LeaveGuard } from "@/components/common/leave-guard";
import { LoadedScreen, UnknownScreen } from "@/components/common/loaded-screen";
import { Screen } from "@/components/common/screen";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { agentQuery, agentVersionsQuery } from "@/features/agents/api/queries";
import { AgentForm } from "@/features/agents/components/agent-form";
import { AgentRolesFields, useAccessWith } from "@/features/agents/components/agent-roles";
import { CopyAgentDialog } from "@/features/agents/components/copy-agent-dialog";
import { ShareDialog } from "@/features/agents/components/share-agent-dialog";
import { AgentTools } from "@/features/agents/components/tool-list";
import { AgentTools as ToolRules } from "@/features/agents/components/tool-rules";
import {
  agentPath,
  agentSettingsPath,
  agentsPath,
  baseOf,
  inputOf,
  isSameInput,
  isSameRoles,
  isSameWork,
  writtenIn,
} from "@/features/agents/model/agents";
import { ComputerSettings } from "@/features/computers/components/computer-settings";
import { AgentFace, PersonAvatar } from "@/features/people/parts/names";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { sendAndShow } from "@/lib/api/send-and-show";
import { useChange } from "@/lib/api/use-change";
import { formatNames } from "@/lib/format/names";
import { formatInstant } from "@/lib/format/time";
import { formDraft } from "@/lib/leaving";

const general = { path: "", label: "General", Content: General };
function Tools({ agent }: TabProps) {
  return (
    <div className="grid gap-6">
      <AgentTools agent={agent} />
      <ToolRules agent={agent} />
    </div>
  );
}
const toolsTab = { path: "tools", label: "Tools", Content: Tools };
const versions = { path: "versions", label: "Versions", Content: Versions };
const computer = { path: "computer", label: "Computer", Content: ComputerSettings };
/** A private agent is shared with people. A public one has roles instead. */
const tabsOf = {
  private: [
    general,
    { path: "sharing", label: "Sharing", Content: Sharing },
    toolsTab,
    versions,
    computer,
  ],
  public: [
    general,
    { path: "roles", label: "Roles", Content: Roles },
    toolsTab,
    versions,
    computer,
  ],
};

interface TabProps {
  agent: Agent;
  /** The agent is out of reach, so what is written here can only be copied. */
  isGone: boolean;
  /** Tells whether something here is not saved. */
  onDraft: (isUnsaved: boolean) => void;
}

/** Tells the guard and the screen around a form whether something in it is not saved. */
function useDraft(isUnsaved: boolean, onDraft: TabProps["onDraft"], text = "") {
  const [draft] = useState(formDraft);
  useEffect(() => {
    draft.set(isUnsaved, text);
  }, [draft, isUnsaved, text]);
  useEffect(() => {
    onDraft(isUnsaved);
    return () => {
      onDraft(false);
    };
  }, [isUnsaved, onDraft]);
  return draft;
}

/** Each tab has an address, so that leaving one with unsaved changes asks like leaving the screen. */
export function AgentSettings() {
  const { workspace } = useShell();
  const { agentId = "", tab = "" } = useParams();
  const query = useQuery(agentQuery(workspace.id, agentId));
  const [hasDraft, setHasDraft] = useState(false);
  return (
    // Losing the agent must not take away text that is saved nowhere. Its writer can still copy it.
    <LoadedScreen query={query} isKept={hasDraft}>
      {(agent) => {
        // Whoever only uses it still has a computer to look after, and maybe text to copy.
        const tabs = agent.canEdit || hasDraft ? tabsOf[agent.access.kind] : [computer];
        const open = tabs.find(({ path }) => path === tab);
        const isGone = codeOf(query.error) === "not_found" || (!agent.canEdit && open !== computer);
        if (!open || (isGone && !hasDraft)) {
          return <UnknownScreen />;
        }
        const base = agentSettingsPath(workspace.id, agent.id);
        return (
          <Screen
            title="Settings"
            trail={[
              { label: "Agents", to: agentsPath(workspace.id) },
              ...(agent.yours
                ? [{ label: agent.name, to: agentPath(workspace.id, agent.id) }]
                : []),
            ]}
            actions={
              agent.yours && !isGone ? (
                <LinkButton
                  icon={MessageSquare}
                  to={agentPath(workspace.id, agent.id)}
                  variant="outline"
                  size="sm"
                >
                  Open chat
                </LinkButton>
              ) : null
            }
          >
            <div className="flex items-center gap-3">
              <AgentFace face={agent.face} isLarge />
              <div className="grid min-w-0 gap-0.5">
                <h2 className="truncate text-lg font-semibold">{agent.name}</h2>
                <p className="truncate text-sm text-muted-foreground">
                  {agent.access.kind === "public" ? "Public" : "Private"} · Made by{" "}
                  {agent.creator.name}
                </p>
              </div>
            </div>
            <Tabs value={open.path}>
              <TabsList>
                {tabs.map(({ path, label }) => (
                  <TabsTrigger
                    key={path}
                    value={path}
                    nativeButton={false}
                    render={<Link to={path ? `${base}/${path}` : base} replace />}
                  >
                    {label}
                  </TabsTrigger>
                ))}
              </TabsList>
              <TabsContent value={open.path} className="mt-4">
                <open.Content key={agent.id} agent={agent} isGone={isGone} onDraft={setHasDraft} />
              </TabsContent>
            </Tabs>
          </Screen>
        );
      }}
    </LoadedScreen>
  );
}

function General({ agent, isGone, onDraft }: TabProps) {
  const { workspace } = useShell();
  const client = useQueryClient();
  /** What someone writes, and the agent as it was when they began. */
  const [written, setWritten] = useState<{ on: Agent; values: AgentInput } | null>(null);
  const edit =
    written && ![written.on, agent].some((known) => isSameInput(written.values, inputOf(known)))
      ? written
      : null;
  const values = edit?.values ?? inputOf(agent);
  const isUnsaved = edit !== null;
  /** Someone else changed what is on screen. A restore of the same text is no conflict. */
  const isBehind = edit !== null && !isSameInput(inputOf(agent), inputOf(edit.on));
  const draft = useDraft(isUnsaved, onDraft, writtenIn(values));
  const change = useChange(workspace.id, async (input: SaveAgentInput) => {
    try {
      const saved = await sendAndShow(client, agentQuery(workspace.id, agent.id), () =>
        call(endpoints.saveAgent, { workspaceId: workspace.id, agentId: agent.id }, input),
      );
      // Something written while it was being saved stays.
      setWritten((now) => (now && !isSameInput(now.values, input) ? { ...now, on: saved } : null));
      return saved;
    } catch (error) {
      if (codeOf(error) === "changed_elsewhere") {
        // The next Save goes on top of the newer one, so it waits until that is here.
        await client.refetchQueries(agentQuery(workspace.id, agent.id));
      }
      throw error;
    }
  });
  const save = () => {
    change.mutate(
      { ...values, base: baseOf(agent) },
      {
        onSuccess: (saved) => {
          toast.success(
            saved.newest.number === agent.newest.number
              ? "Changes saved."
              : saved.access.kind === "public"
                ? "Changes saved. Every new message to it uses them."
                : saved.shares.length > 0
                  ? "Changes saved. Teammates get them when they choose Update."
                  : "Changes saved.",
          );
        },
      },
    );
  };
  return (
    <div className="grid grid-cols-1 gap-8">
      <LeaveGuard draft={draft} />
      {isGone ? (
        <ErrorText>
          You can no longer change this agent, so your text cannot be saved. You can still copy it.
        </ErrorText>
      ) : isBehind ? (
        <Conflict
          what="agent"
          path={agentSettingsPath(workspace.id, agent.id)}
          onDiscard={() => {
            change.reset();
            setWritten(null);
          }}
          onOverwrite={save}
        />
      ) : null}
      <AgentForm
        isReadOnly={isGone}
        agentId={agent.id}
        values={values}
        isPublic={agent.access.kind === "public"}
        onChange={(part) => {
          setWritten({ on: edit?.on ?? agent, values: { ...values, ...part } });
        }}
        onSubmit={() => {
          // Enter must not save over what someone else wrote.
          if (!isBehind && !isGone) {
            save();
          }
        }}
      >
        {change.error && !isGone && !(isBehind && codeOf(change.error) === "changed_elsewhere") ? (
          <ErrorText>{explain(change.error)}</ErrorText>
        ) : null}
        {isBehind || isGone ? null : (
          <div className="flex items-center justify-end gap-3">
            {isUnsaved ? (
              <span className="text-sm text-muted-foreground">Unsaved changes</span>
            ) : null}
            <PendingButton icon={Check} type="submit" pending={change.isPending}>
              Save changes
            </PendingButton>
          </div>
        )}
      </AgentForm>
      {isGone ? null : <Learns agent={agent} />}
      {agent.access.kind === "private" && !isGone ? <CopyAsPublic agent={agent} /> : null}
      {isGone ? null : (
        <DeleteAgent
          agent={agent}
          onDeleted={() => {
            draft.set(false);
          }}
        />
      )}
    </div>
  );
}

/** Applies at once and makes no version, because it changes nothing about how the agent works. */
function Learns({ agent }: { agent: Agent }) {
  const { workspace } = useShell();
  const change = useChange(workspace.id, (learns: boolean) =>
    call(endpoints.setLearns, { workspaceId: workspace.id, agentId: agent.id }, { learns }),
  );
  return (
    <Item variant="outline">
      <ItemContent className="min-w-0">
        <ItemTitle>Learns from its work</ItemTitle>
        <p className="text-sm text-muted-foreground">
          After longer work it looks back by itself and may improve one of its skills. The thread
          shows what it learned, with Undo. It still saves what someone asks it to save when this is
          off.
        </p>
      </ItemContent>
      <ItemActions>
        <Switch
          aria-label="Learns from its work"
          checked={change.isPending ? change.variables : agent.learns}
          disabled={change.isPending}
          onCheckedChange={(next) => {
            change.mutate(next, { onError: (error) => toast.error(explain(error)) });
          }}
        />
      </ItemActions>
    </Item>
  );
}

function CopyAsPublic({ agent }: { agent: Agent }) {
  const [isCopying, setIsCopying] = useState(false);
  return (
    <Item variant="outline">
      <ItemContent className="basis-full sm:basis-0">
        <ItemTitle>Copy as public agent</ItemTitle>
        <ItemDescription>
          Makes an agent for the team with these instructions. It reads with roles of its own
          instead of each person’s access. This one stays as it is.
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setIsCopying(true);
          }}
        >
          <Copy aria-hidden data-icon="inline-start" />
          Copy as public agent
        </Button>
      </ItemActions>
      {isCopying ? (
        <CopyAgentDialog
          agent={agent}
          onClose={() => {
            setIsCopying(false);
          }}
        />
      ) : null}
    </Item>
  );
}

function DeleteAgent({ agent, onDeleted }: { agent: Agent; onDeleted: () => void }) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [isAsking, setIsAsking] = useState(false);
  const remove = useChange(workspace.id, () =>
    call(endpoints.deleteAgent, { workspaceId: workspace.id, agentId: agent.id }, null),
  );
  const others = agent.shares.length;
  return (
    <Item variant="outline">
      <ItemContent className="basis-full sm:basis-0">
        <ItemTitle>Delete agent</ItemTitle>
        <ItemDescription>
          Deletes its threads, its versions and everything that only it has. Nobody can undo it.
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        <Button
          variant="destructive"
          size="sm"
          onClick={() => {
            setIsAsking(true);
          }}
        >
          <Trash2 aria-hidden data-icon="inline-start" />
          Delete agent
        </Button>
      </ItemActions>
      <Confirm
        isOpen={isAsking}
        onOpenChange={setIsAsking}
        icon={Trash2}
        title={`Delete ${agent.name}?`}
        body={`Its instructions, its versions and every thread with it are deleted${
          agent.access.kind === "public"
            ? ", also the threads of everyone else who uses it"
            : others > 0
              ? `, also those of the ${others === 1 ? "teammate" : `${others} teammates`} who can use it`
              : ""
        }. So are the skills, plugins and MCP servers that only it has, with their accounts. What it is doing now stops. Nobody can undo this.`}
        action="Delete agent"
        mutation={remove}
        onDone={() => {
          onDeleted();
          toast.success(`${agent.name} was deleted.`);
          void navigate(agentsPath(workspace.id), { replace: true });
        }}
      />
    </Item>
  );
}

const NO_ROLES: AgentRoles = { reads: [], edits: [] };

function Roles(tab: TabProps) {
  const { workspace } = useShell();
  return (
    <Loaded query={useQuery(peopleQuery(workspace.id))}>
      {({ readRoles }) => <RolesForm {...tab} readRoles={readRoles} />}
    </Loaded>
  );
}

function RolesForm({
  agent,
  isGone,
  onDraft,
  readRoles,
}: TabProps & { readRoles: Array<ReadRole> }) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const navigate = useNavigate();
  const { access } = agent;
  const saved = access.kind === "public" ? access : NO_ROLES;
  /** What someone chose, and the roles as they were when they began. */
  const [written, setWritten] = useState<{ on: AgentRoles; roles: AgentRoles } | null>(null);
  const edit = written && !isSameRoles(written.roles, saved) ? written : null;
  const roles = edit?.roles ?? saved;
  const isUnsaved = edit !== null;
  /** Someone else changed the roles on screen. */
  const isBehind = edit !== null && !isSameRoles(edit.on, saved);
  const draft = useDraft(isUnsaved, onDraft);
  const { missing, canEdit } = useAccessWith(roles, readRoles);
  const isOutOfReach = missing.length > 0 && !canEdit;
  const opensToAll = saved.reads.length > 0 && roles.reads.length === 0;
  /**
   * What the question about opening the agent to everyone was asked for. Once the saved roles are
   * others, the question is gone, and someone has to choose Save over it first.
   */
  const [asked, setAsked] = useState<{ on: AgentRoles; roles: AgentRoles } | null>(null);
  const asking = asked?.on === saved ? asked : null;
  const isAsking = asking !== null;
  const target = { workspaceId: workspace.id, agentId: agent.id };
  const change = useChange(workspace.id, async () => {
    const { reads, edits } = asking?.roles ?? roles;
    try {
      // Naming what is there now is how someone saves over the choice of another editor.
      const base = asking?.on ?? saved;
      const changed = await call(endpoints.setAgentRoles, target, { reads, edits, base });
      client.setQueryData(agentQuery(workspace.id, agent.id).queryKey, changed);
      draft.set(false);
      setWritten(null);
      return changed;
    } catch (error) {
      if (codeOf(error) === "changed_elsewhere") {
        await client.refetchQueries(agentQuery(workspace.id, agent.id));
      }
      throw error;
    }
  });
  const onSaved = (changed: Agent) => {
    toast.success("Roles saved. They count from now on, also for what the agent is doing.");
    if (!changed.canEdit) {
      const next = changed.canUse ? agentPath(workspace.id, agent.id) : agentsPath(workspace.id);
      void navigate(next, { replace: true });
    }
  };
  const save = () => {
    if (isOutOfReach || !isUnsaved) {
      return;
    }
    if (opensToAll) {
      change.reset();
      setAsked({ on: saved, roles });
    } else {
      change.mutate(undefined, { onSuccess: onSaved });
    }
  };
  const namesOf = (ids: Array<string>) =>
    formatNames(readRoles.flatMap(({ id, name }) => (ids.includes(id) ? [name] : []))) || "no role";
  return (
    <form
      noValidate
      className="grid grid-cols-1 gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (!isBehind && !isGone) {
          save();
        }
      }}
    >
      <LeaveGuard draft={draft} />
      {isGone ? (
        <ErrorText>You can no longer change this agent, so your choices cannot be saved.</ErrorText>
      ) : isBehind ? (
        <Alert ref={bringIntoView} variant="destructive">
          <AlertTitle>Someone else changed these roles</AlertTitle>
          <AlertDescription>
            <p>
              Your choices are still here and are not saved. Saved now: it reads with{" "}
              {namesOf(saved.reads)}, and {namesOf(saved.edits)} can edit it.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  change.reset();
                  setWritten(null);
                }}
              >
                <Undo2 aria-hidden data-icon="inline-start" />
                Discard my changes
              </Button>
              <Button type="button" variant="destructive" size="sm" onClick={save}>
                <Save aria-hidden data-icon="inline-start" />
                Save over it
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : null}
      <fieldset disabled={change.isPending || isGone} className="contents">
        <AgentRolesFields
          roles={roles}
          readRoles={readRoles}
          onChange={(next) => {
            setWritten({ on: edit?.on ?? saved, roles: next });
          }}
        />
      </fieldset>
      {isGone ? null : isOutOfReach ? (
        <ErrorText>
          You could neither use nor change this agent afterwards. Keep a role you are in among those
          that can edit it.
        </ErrorText>
      ) : change.error && !isAsking && codeOf(change.error) !== "changed_elsewhere" ? (
        <ErrorText>
          {codeOf(change.error) === "invalid"
            ? "This was not saved. A role may have changed meanwhile. Check the roles and try again."
            : explain(change.error)}
        </ErrorText>
      ) : null}
      {isBehind || isGone ? null : (
        <div className="flex items-center justify-end gap-3">
          {isUnsaved ? (
            <span className="text-sm text-muted-foreground">Unsaved changes</span>
          ) : null}
          <PendingButton icon={Check} type="submit" pending={change.isPending && !isAsking}>
            Save roles
          </PendingButton>
        </div>
      )}
      <Confirm
        isOpen={isAsking && !isGone}
        onOpenChange={() => {
          setAsked(null);
        }}
        icon={Check}
        title={`Let everyone use ${agent.name}?`}
        body={`Without a role to read with, everyone in ${workspace.name} can use this agent and read its shared threads, also what it answered from pages they cannot open.`}
        action="Save roles"
        mutation={change}
        onDone={() => {
          const changed = client.getQueryData(agentQuery(workspace.id, agent.id).queryKey);
          if (changed) {
            onSaved(changed);
          }
        }}
      />
    </form>
  );
}

function Sharing({ agent }: { agent: Agent }) {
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
  const stop = useChange(workspace.id, () =>
    call(
      endpoints.stopSharingAgent,
      { workspaceId: workspace.id, agentId: agent.id, userId: share.userId },
      null,
    ),
  );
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

function Versions({ agent }: { agent: Agent }) {
  const { workspace } = useShell();
  const query = useQuery(agentVersionsQuery(workspace.id, agent.id));
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        New instructions, another model, other skills or other tools make a new version. Restoring
        an old one adds it again as the newest, so nothing is lost.
      </p>
      <Loaded query={query}>
        {(versions) => (
          <ItemGroup>
            {versions.map((version) => (
              <VersionItem
                key={version.number}
                agent={agent}
                version={version}
                same={versions.find(
                  (older) =>
                    older.number < version.number &&
                    isSameWork(older, version) &&
                    JSON.stringify(older.tools) === JSON.stringify(version.tools),
                )}
              />
            ))}
          </ItemGroup>
        )}
      </Loaded>
    </div>
  );
}

function VersionItem({
  agent,
  version: { number, instructions, model, skillIds, tools, by, at },
  same,
}: {
  agent: Agent;
  version: AgentVersion;
  /** The latest older one that says the same, usually because this one restored it. */
  same: AgentVersion | undefined;
}) {
  const { workspace } = useShell();
  const restore = useChange(workspace.id, () =>
    call(
      endpoints.restoreAgent,
      { workspaceId: workspace.id, agentId: agent.id, number: String(number) },
      { base: agent.newest.number },
    ),
  );
  const isCurrent = number === agent.newest.number;
  return (
    <Collapsible render={<Item variant="outline" role="listitem" />}>
      <ItemContent className="min-w-0 basis-full sm:basis-0">
        <ItemTitle>
          Version {number}
          {isCurrent ? <Badge variant="secondary">Current</Badge> : null}
        </ItemTitle>
        <ItemDescription className="wrap-anywhere">
          {by}, {formatInstant(at)} · {model?.model ?? "No model"}
          {skillIds.length > 0
            ? ` · ${skillIds.length === 1 ? "1 skill" : `${skillIds.length} skills`}`
            : null}
          {same ? ` · Same as version ${same.number}` : null}
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        <CollapsibleTrigger
          render={
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Instructions of version ${number}`}
              className="group/show"
            />
          }
        >
          <ChevronRight
            aria-hidden
            data-icon="inline-start"
            className="transition-transform group-data-panel-open/show:rotate-90"
          />
          Instructions
        </CollapsibleTrigger>
        {isCurrent ? null : (
          <PendingButton
            icon={History}
            variant="outline"
            size="sm"
            aria-label={`Restore version ${number}`}
            pending={restore.isPending}
            onClick={() => {
              restore.mutate(undefined, {
                onSuccess: ({ newest }) =>
                  toast.success(`Version ${number} is back as version ${newest.number}.`),
                onError: (error) =>
                  toast.error(
                    codeOf(error) === "changed_elsewhere"
                      ? "Someone else just saved a newer version. Look at it before you restore."
                      : explain(error),
                  ),
              });
            }}
          >
            Restore
          </PendingButton>
        )}
      </ItemActions>
      <CollapsibleContent className="basis-full">
        <p className="border-t pt-3 text-sm wrap-anywhere whitespace-pre-wrap">{instructions}</p>
        {tools.length ? (
          <p className="text-sm wrap-anywhere">
            Tools: {tools.map((tool) => tool.name).join(", ")}
          </p>
        ) : null}
      </CollapsibleContent>
    </Collapsible>
  );
}
