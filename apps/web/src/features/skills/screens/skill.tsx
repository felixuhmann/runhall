import { endpoints } from "@company/shared";
import type { AgentSummary, SaveSkillInput, Skill, SkillVersionSummary } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  Bot,
  Check,
  ChevronRight,
  Copy,
  Download,
  History,
  RefreshCw,
  TriangleAlert,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link, useParams } from "react-router";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { Confirm } from "@/components/common/confirm";
import { Conflict } from "@/components/common/conflict";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { LeaveGuard } from "@/components/common/leave-guard";
import { LoadedScreen, UnknownScreen } from "@/components/common/loaded-screen";
import { Screen } from "@/components/common/screen";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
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
import { agentsQuery } from "@/features/agents/api/queries";
import { OnlyFor } from "@/features/agents/parts/only-for";
import { AgentFace } from "@/features/people/parts/names";
import {
  skillCheckQuery,
  skillQuery,
  skillVersionQuery,
  skillVersionsQuery,
} from "@/features/skills/api/queries";
import { CopySkillDialog } from "@/features/skills/components/copy-skill-dialog";
import { SavedFiles } from "@/features/skills/components/skill-files";
import { SkillForm } from "@/features/skills/components/skill-form";
import { Details, Instructions } from "@/features/skills/components/skill-preview";
import { SkillUpdate } from "@/features/skills/components/skill-update";
import {
  describeSource,
  gitHubLink,
  isSameSkill,
  pluginsPath,
  shortCommit,
  skillPath,
  skillsPath,
  valuesOf,
} from "@/features/skills/model/skills";
import type { SkillValues } from "@/features/skills/model/skills";
import { Part } from "@/features/skills/parts/part";
import { SkillNeeds } from "@/features/skills/parts/skill-needs";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { sendAndShow } from "@/lib/api/send-and-show";
import { useChange } from "@/lib/api/use-change";
import { formatInstant } from "@/lib/format/time";
import { askToLeave, formDraft } from "@/lib/leaving";

const tabs = [
  { path: "", label: "Skill", Content: General },
  { path: "agents", label: "Agents", Content: Agents },
  { path: "versions", label: "Versions", Content: Versions },
];

/** Each tab has an address, so that leaving one with unsaved changes asks like leaving the screen. */
export function SkillScreen() {
  const { workspace } = useShell();
  const { skillId = "", tab = "" } = useParams();
  const query = useQuery(skillQuery(workspace.id, skillId));
  return (
    <LoadedScreen query={query}>
      {(skill) => {
        const open = tabs.find(({ path }) => path === tab);
        if (!open) {
          return <UnknownScreen />;
        }
        const base = skillPath(workspace.id, skill.id);
        return (
          <Screen
            title={skill.name}
            trail={[{ label: "Skills", to: skillsPath(workspace.id) }]}
            actions={<DownloadZip skill={skill} />}
          >
            <div className="grid gap-1">
              <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold wrap-anywhere">
                {skill.name}
                {skill.isMine ? <Badge variant="outline">Mine</Badge> : null}
                {skill.isArchived ? <Badge variant="secondary">Archived</Badge> : null}
              </h2>
              {skill.owner ? (
                <p className="text-sm wrap-anywhere text-muted-foreground">
                  <OwnerLink owner={skill.owner} />
                </p>
              ) : null}
              <p className="text-sm wrap-anywhere text-muted-foreground">
                {describeSource(skill)} ·{" "}
                {skill.plugin ? (
                  <>
                    <Link className="underline underline-offset-3" to={pluginsPath(workspace.id)}>
                      Plugin {skill.plugin.name}
                    </Link>{" "}
                    ·{" "}
                  </>
                ) : null}
                Version {skill.version} by {skill.by}, {formatInstant(skill.at)}
              </p>
            </div>
            {skill.isArchived ? <Archived skill={skill} /> : null}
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
                <open.Content key={skill.id} skill={skill} />
              </TabsContent>
            </Tabs>
          </Screen>
        );
      }}
    </LoadedScreen>
  );
}

function OwnerLink({ owner }: { owner: NonNullable<Skill["owner"]> }) {
  const { workspace } = useShell();
  const agent = useQuery(agentsQuery(workspace.id)).data?.find(({ id }) => id === owner.id);
  return <OnlyFor agent={owner} canEdit={agent?.canEdit === true} />;
}

function DownloadZip({ skill }: { skill: Skill }) {
  const { workspace } = useShell();
  const download = useMutation({
    mutationFn: () =>
      call(
        endpoints.skillZip,
        { workspaceId: workspace.id, skillId: skill.id, number: String(skill.newest.number) },
        null,
      ),
    onSuccess: ({ content }) => {
      const link = document.createElement("a");
      link.href = "data:application/zip;base64," + content;
      link.download = `${skill.name}.zip`;
      link.click();
    },
    onError: (error) => toast.error(explain(error)),
  });
  return (
    <PendingButton
      icon={Download}
      variant="outline"
      size="sm"
      pending={download.isPending}
      onClick={() => {
        download.mutate();
      }}
    >
      Download
    </PendingButton>
  );
}

function Archived({ skill }: { skill: Skill }) {
  const { workspace } = useShell();
  const bringBack = useChange(workspace.id, async () => {
    const target = { workspaceId: workspace.id, skillId: skill.id };
    const { name } = await call(endpoints.unarchiveSkill, target, null);
    // Said here, since this notice is gone as soon as the skill is loaded again.
    toast.success(`${name} is back.`);
  });
  return (
    <Alert>
      <Archive />
      <AlertDescription>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>Nobody can use this skill while it is archived.</span>
          {skill.canEdit ? (
            <PendingButton
              icon={ArchiveRestore}
              size="sm"
              pending={bringBack.isPending}
              onClick={() => {
                bringBack.mutate();
              }}
            >
              Bring back
            </PendingButton>
          ) : null}
        </div>
        {bringBack.error ? <p>{explain(bringBack.error)}</p> : null}
      </AlertDescription>
    </Alert>
  );
}

/** What someone writes, and the skill as it was when they began. */
type Written = { on: Skill; values: SkillValues } | null;

function General({ skill }: { skill: Skill }) {
  const isUsed = skill.forAll || skill.agents.length > 0;
  const { workspace } = useShell();
  const agents = useQuery(agentsQuery(workspace.id));
  const [written, setWritten] = useState<Written>(null);
  return (
    <div className="grid grid-cols-1 gap-8">
      {skill.isArchived ? null : (
        <SkillNeeds names={skill.requires} agentId={skill.owner?.id ?? null} />
      )}
      {isUsed || skill.isArchived ? null : (
        <Alert>
          <Bot />
          <AlertDescription>
            <span className="wrap-anywhere">
              No agent of yours has it switched on.{" "}
              {agents.data?.some(({ canEdit }) => canEdit) ? (
                <>
                  <Link to={`${skillPath(workspace.id, skill.id)}/agents`}>Choose agents</Link> or
                  start
                </>
              ) : (
                "Start"
              )}{" "}
              it anywhere with /{skill.name}.
            </span>
          </AlertDescription>
        </Alert>
      )}
      {skill.source.kind === "github" ? <Source skill={skill} source={skill.source} /> : null}
      {skill.canEdit || !skill.owner ? null : (
        <p className="text-sm wrap-anywhere text-muted-foreground">
          Whoever can edit {skill.owner.name} changes this skill.
        </p>
      )}
      {skill.source.kind === "github" || !skill.canEdit ? (
        <ReadVersion skillId={skill.id} version={skill.newest} />
      ) : (
        <EditSkill skill={skill} written={written} onWrite={setWritten} />
      )}
      {skill.isArchived ? null : (
        <div className="grid gap-3">
          <CopyItem skill={skill} />
          {skill.canEdit && (skill.isMine || skill.owner) ? <TeamItem skill={skill} /> : null}
          {skill.canEdit ? (
            <ArchiveItem
              skill={skill}
              onArchived={() => {
                setWritten(null);
              }}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}

function Source({
  skill,
  source,
}: {
  skill: Skill;
  source: Extract<Skill["source"], { kind: "github" }>;
}) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const target = { workspaceId: workspace.id, skillId: skill.id };
  const checked = useQuery({
    ...skillCheckQuery(workspace.id, skill.id),
    enabled: !skill.isArchived && skill.canEdit,
  });
  const check = useMutation({
    mutationFn: () => call(endpoints.checkSkill, target, { isAsked: true }),
    onSuccess: (found) => {
      client.setQueryData(skillQuery(workspace.id, skill.id).queryKey, found);
      if (found.source.kind === "github" && !found.source.latest) {
        toast.success("There is nothing newer.");
      }
    },
  });
  const error = check.error ?? (check.isSuccess ? null : checked.error);
  const place = [source.owner, source.repo, source.path].filter(Boolean).join("/");
  return (
    <div className="grid grid-cols-1 gap-3">
      <Item variant="outline">
        <ItemContent className="min-w-0 basis-full sm:basis-0">
          <ItemTitle>Source</ItemTitle>
          <p className="text-sm wrap-anywhere text-muted-foreground">
            <a
              href={gitHubLink(source, source.commit)}
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-3 hover:text-foreground"
            >
              {place}
            </a>{" "}
            at commit {shortCommit(source.commit)}. It cannot be changed here. Make a copy to change
            it.
          </p>
        </ItemContent>
        {skill.isArchived || !skill.canEdit ? null : (
          <ItemActions>
            <PendingButton
              icon={RefreshCw}
              variant="outline"
              size="sm"
              pending={check.isPending}
              onClick={() => {
                check.mutate();
              }}
            >
              Look for updates
            </PendingButton>
          </ItemActions>
        )}
      </Item>
      {error ? (
        <Alert>
          <TriangleAlert />
          <AlertDescription>
            The last look for updates failed. {explain(error)} The skill here still works.
          </AlertDescription>
        </Alert>
      ) : null}
      {source.latest && !skill.isArchived && skill.canEdit ? (
        <SkillUpdate skill={skill} commit={source.latest} />
      ) : null}
    </div>
  );
}

/** One version, to read. */
function ReadVersion({ skillId, version }: { skillId: string; version: Skill["newest"] }) {
  const { number, description, body, details, files } = version;
  return (
    <div className="grid grid-cols-1 gap-6">
      <Part title="Description">
        <p className="text-sm wrap-anywhere whitespace-pre-wrap">{description}</p>
      </Part>
      <Part title="Instructions">
        <Instructions text={body} />
      </Part>
      {files.length > 0 ? (
        <Part title="Files">
          <SavedFiles version={{ skillId, number, files }} />
        </Part>
      ) : null}
      <Details details={details} />
    </div>
  );
}

/** An archived one is only to read, unless someone was writing when a teammate archived it. */
function EditSkill({
  skill,
  written,
  onWrite,
}: {
  skill: Skill;
  written: Written;
  onWrite: (written: Written) => void;
}) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const [reason, setReason] = useState("");
  const edit =
    written && ![written.on, skill].some((known) => isSameSkill(written.values, valuesOf(known)))
      ? written
      : null;
  const from = edit?.on ?? skill;
  const values = edit?.values ?? valuesOf(skill);
  const isUnsaved = edit !== null;
  /** Someone else saved another version since. */
  const isBehind = edit !== null && edit.on.newest.number !== skill.newest.number;
  const [draft] = useState(formDraft);
  useEffect(() => {
    draft.set(isUnsaved);
  }, [draft, isUnsaved]);
  const change = useChange(workspace.id, async (input: SaveSkillInput) => {
    try {
      const saved = await sendAndShow(client, skillQuery(workspace.id, skill.id), () =>
        call(endpoints.saveSkill, { workspaceId: workspace.id, skillId: skill.id }, input),
      );
      onWrite(null);
      setReason("");
      return saved;
    } catch (error) {
      if (codeOf(error) === "changed_elsewhere") {
        // The next Save goes on top of the newer one, so it waits until that is here.
        await client.refetchQueries(skillQuery(workspace.id, skill.id));
      }
      throw error;
    }
  });
  const save = () => {
    change.mutate(
      { ...values, reason, base: skill.newest.number },
      {
        onSuccess: (saved) => {
          toast.success(
            saved.newest.number === skill.newest.number
              ? "Nothing had changed."
              : `Saved as version ${saved.newest.number}. Agents use it from the next message on.`,
          );
        },
      },
    );
  };
  if (skill.isArchived && !isUnsaved) {
    return <ReadVersion skillId={skill.id} version={skill.newest} />;
  }
  return (
    <>
      <LeaveGuard draft={draft} />
      {isBehind ? (
        <Conflict
          what="skill"
          path={skillPath(workspace.id, skill.id)}
          onDiscard={() => {
            change.reset();
            onWrite(null);
          }}
          onOverwrite={save}
        />
      ) : null}
      <SkillForm
        values={values}
        from={{ ...from.newest, skillId: skill.id }}
        isLocked={change.isPending}
        onChange={(part) => {
          onWrite({ on: from, values: { ...values, ...part } });
        }}
        onSubmit={() => {
          // Enter must not save over what someone else wrote.
          if (!isBehind) {
            save();
          }
        }}
        after={
          <>
            <Details details={skill.newest.details} />
            {isUnsaved ? (
              <FormField label="What changed" hint="Optional. It stands in the list of versions.">
                {(control) => (
                  <Input
                    {...control}
                    value={reason}
                    maxLength={200}
                    autoComplete="off"
                    onChange={({ target }) => {
                      setReason(target.value);
                    }}
                  />
                )}
              </FormField>
            ) : null}
          </>
        }
      >
        {change.error && !(isBehind && codeOf(change.error) === "changed_elsewhere") ? (
          <ErrorText>{explain(change.error)}</ErrorText>
        ) : null}
        {isBehind ? null : (
          <div className="flex items-center justify-end gap-3">
            {isUnsaved ? (
              <span className="text-sm text-muted-foreground">Unsaved changes</span>
            ) : null}
            <PendingButton icon={Check} type="submit" pending={change.isPending}>
              Save changes
            </PendingButton>
          </div>
        )}
      </SkillForm>
    </>
  );
}

function ActionItem({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <Item variant="outline">
      <ItemContent className="basis-full sm:basis-0">
        <ItemTitle>{title}</ItemTitle>
        <p className="text-sm text-muted-foreground">{text}</p>
      </ItemContent>
      <ItemActions>{children}</ItemActions>
    </Item>
  );
}

function CopyItem({ skill }: { skill: Skill }) {
  /** The skill as it was on screen when someone chose this. */
  const [copied, setCopied] = useState<Skill | null>(null);
  return (
    <ActionItem
      title="Make a copy"
      text="Makes a skill of its own with this text and these files, which you can change."
    >
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setCopied(skill);
        }}
      >
        <Copy aria-hidden data-icon="inline-start" />
        Make a copy
      </Button>
      {copied ? (
        <CopySkillDialog
          skill={copied}
          onClose={() => {
            setCopied(null);
          }}
        />
      ) : null}
    </ActionItem>
  );
}

function TeamItem({ skill }: { skill: Skill }) {
  const { workspace } = useShell();
  const [isAsking, setIsAsking] = useState(false);
  const share = useChange(workspace.id, () =>
    call(endpoints.makeTeamSkill, { workspaceId: workspace.id, skillId: skill.id }, null),
  );
  return (
    <ActionItem
      title="Make it a team skill"
      text="Everyone in the workspace then sees it with all its versions, and can start and change it."
    >
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setIsAsking(true);
        }}
      >
        <Users aria-hidden data-icon="inline-start" />
        Make team skill
      </Button>
      <Confirm
        isOpen={isAsking}
        onOpenChange={setIsAsking}
        icon={Users}
        title={`Show ${skill.name} to the team?`}
        body={`Everyone in ${workspace.name} can then read it with all its versions and files, start it and change it. It cannot ${skill.owner ? `belong to ${skill.owner.name} alone` : "become yours alone"} again.${skill.owner ? ` ${skill.owner.name} keeps it switched on.` : ""}${skill.plugin ? ` It leaves the plugin ${skill.plugin.name}.` : ""}`}
        action="Make team skill"
        mutation={share}
        onDone={() => toast.success(`${skill.name} is now a team skill.`)}
      />
    </ActionItem>
  );
}

function ArchiveItem({ skill, onArchived }: { skill: Skill; onArchived: () => void }) {
  const { workspace } = useShell();
  const [isAsking, setIsAsking] = useState(false);
  const archive = useChange(workspace.id, () =>
    call(endpoints.archiveSkill, { workspaceId: workspace.id, skillId: skill.id }, null),
  );
  return (
    <ActionItem
      title="Archive skill"
      text="Agents and people can no longer use it. You can bring it back, and earlier threads still name it."
    >
      <Button
        variant="destructive"
        size="sm"
        onClick={() => {
          askToLeave(() => {
            setIsAsking(true);
          });
        }}
      >
        <Archive aria-hidden data-icon="inline-start" />
        Archive skill
      </Button>
      <Confirm
        isOpen={isAsking}
        onOpenChange={setIsAsking}
        icon={Archive}
        title={`Archive ${skill.name}?`}
        body={`${
          skill.forAll
            ? "Every agent has it switched on. "
            : skill.agents.length > 0
              ? `${skill.agents.length === 1 ? "1 agent has" : `${skill.agents.length} agents have`} it switched on. `
              : ""
        }No new message can use it. Bring it back at any time, and it is switched on where it was.`}
        action="Archive skill"
        mutation={archive}
        onDone={() => {
          onArchived();
          toast.success(`${skill.name} is archived.`);
        }}
      />
    </ActionItem>
  );
}

function Agents({ skill }: { skill: Skill }) {
  const { workspace } = useShell();
  const query = useQuery(agentsQuery(workspace.id));
  const target = { workspaceId: workspace.id, skillId: skill.id };
  const forAll = useChange(workspace.id, (next: boolean) =>
    call(endpoints.setSkillForAll, target, { forAll: next }),
  );
  return (
    <div className="grid grid-cols-1 gap-4">
      <p className="text-sm text-muted-foreground">
        {skill.owner
          ? `${skill.maker === skill.owner.id ? `${skill.owner.name} learned this, and no` : "No"} other agent works with it.${skill.canEdit ? " Make it a team skill to switch it on for others." : ""}`
          : skill.isMine
            ? "An agent with this skill switched on knows it in your own threads. Threads of others go on without it."
            : "An agent with this skill switched on knows it from the start and loads it when a task needs it. Any other agent can still find it by searching, and people can start it with /."}
      </p>
      {skill.isMine || skill.owner ? null : (
        <Item variant="outline">
          <ItemContent>
            <ItemTitle>Every agent</ItemTitle>
            <ItemDescription>Also agents that someone makes later.</ItemDescription>
          </ItemContent>
          <ItemActions>
            <Switch
              aria-label="Every agent"
              checked={forAll.isPending ? forAll.variables : skill.forAll}
              disabled={skill.isArchived || forAll.isPending}
              onCheckedChange={(next) => {
                forAll.mutate(next, { onError: (error) => toast.error(explain(error)) });
              }}
            />
          </ItemActions>
        </Item>
      )}
      <Loaded query={query}>
        {(agents) => {
          const shown = agents.filter(
            // A skill of one person works only in their own threads.
            ({ id, canEdit, canUse }) =>
              skill.agents.some((agent) => agent.id === id) ||
              (canEdit && !skill.owner && (canUse || !skill.isMine)),
          );
          return shown.length > 0 ? (
            <ItemGroup>
              {shown.map((agent) => (
                <AgentSwitch key={agent.id} skill={skill} agent={agent} />
              ))}
            </ItemGroup>
          ) : (
            <p className="text-sm text-muted-foreground">There is no agent that you can change.</p>
          );
        }}
      </Loaded>
    </div>
  );
}

function AgentSwitch({ skill, agent }: { skill: Skill; agent: AgentSummary }) {
  const { workspace } = useShell();
  const change = useChange(workspace.id, (isOn: boolean) =>
    call(
      endpoints.switchSkill,
      { workspaceId: workspace.id, skillId: skill.id, agentId: agent.id },
      { isOn },
    ),
  );
  const isOn = skill.agents.some(({ id }) => id === agent.id);
  const isPublic = agent.access.kind === "public";
  const isRefused = skill.isMine && isPublic;
  const isMaker = skill.maker === agent.id;
  const isOwner = skill.owner?.id === agent.id;
  const toTakeAway = skill.canEdit ? " Archive the skill to take it away." : "";
  const note = isRefused
    ? "A public agent uses no skill that is only yours."
    : isMaker
      ? "Learned it, so it always has it." + toTakeAway
      : isOwner
        ? "It is only for this agent, so it always has it." + toTakeAway
        : agent.canEdit
          ? skill.forAll && !isOn
            ? "Has it, because every agent does."
            : isPublic
              ? "Public"
              : "Private"
          : "You cannot change this agent.";
  return (
    <Item variant="outline" size="xs" role="listitem">
      <ItemMedia>
        <AgentFace face={agent.face} />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="wrap-anywhere">{agent.name}</ItemTitle>
        <ItemDescription>{note}</ItemDescription>
        {!skill.isArchived && !isRefused && (isOn || skill.forAll || isMaker) ? (
          <SkillNeeds names={skill.requires} agentId={agent.id} />
        ) : null}
      </ItemContent>
      <ItemActions>
        <Switch
          aria-label={agent.name}
          checked={change.isPending ? change.variables : isOn}
          disabled={
            isMaker ||
            isOwner ||
            !agent.canEdit ||
            change.isPending ||
            (!isOn && (isRefused || skill.isArchived))
          }
          onCheckedChange={(next) => {
            change.mutate(next, { onError: (error) => toast.error(explain(error)) });
          }}
        />
      </ItemActions>
    </Item>
  );
}

function Versions({ skill }: { skill: Skill }) {
  const { workspace } = useShell();
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        Every change makes a new version. Restoring an old one adds it again as the newest, so
        nothing is lost.
      </p>
      <Loaded query={useQuery(skillVersionsQuery(workspace.id, skill.id))}>
        {(versions) => (
          <ItemGroup>
            {versions.map((version) => (
              <VersionItem key={version.number} skill={skill} version={version} />
            ))}
          </ItemGroup>
        )}
      </Loaded>
    </div>
  );
}

function VersionItem({
  skill,
  version: { number, name, reason, commit, by, at },
}: {
  skill: Skill;
  version: SkillVersionSummary;
}) {
  const { workspace } = useShell();
  const restore = useChange(workspace.id, () =>
    call(
      endpoints.restoreSkill,
      { workspaceId: workspace.id, skillId: skill.id, number: String(number) },
      { base: skill.newest.number },
    ),
  );
  const isCurrent = number === skill.newest.number;
  const notes = [
    name === skill.name ? null : `Named ${name}`,
    reason || null,
    commit && `Commit ${shortCommit(commit)}`,
  ].filter(Boolean);
  return (
    <Collapsible render={<Item variant="outline" role="listitem" />}>
      <ItemContent className="min-w-0 basis-full sm:basis-0">
        <ItemTitle>
          Version {number}
          {isCurrent ? <Badge variant="secondary">Current</Badge> : null}
        </ItemTitle>
        <p className="text-sm wrap-anywhere text-muted-foreground">
          {[`${by}, ${formatInstant(at)}`, ...notes].join(" · ")}
        </p>
      </ItemContent>
      <ItemActions>
        <CollapsibleTrigger
          render={
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Read version ${number}`}
              className="group/show"
            />
          }
        >
          <ChevronRight
            aria-hidden
            data-icon="inline-start"
            className="transition-transform group-data-panel-open/show:rotate-90"
          />
          Read
        </CollapsibleTrigger>
        {isCurrent || skill.isArchived || !skill.canEdit ? null : (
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
        <div className="border-t pt-3">
          <OldVersion skillId={skill.id} number={number} />
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

function OldVersion({ skillId, number }: { skillId: string; number: number }) {
  const { workspace } = useShell();
  return (
    <Loaded query={useQuery(skillVersionQuery(workspace.id, skillId, number))}>
      {(version) => <ReadVersion skillId={skillId} version={version} />}
    </Loaded>
  );
}
