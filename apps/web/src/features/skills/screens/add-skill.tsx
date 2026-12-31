import { endpoints } from "@company/shared";
import type {
  Audience,
  InstallSkillsInput,
  PreviewSkillsInput,
  SkillSummary,
} from "@company/shared";
import { useMutation } from "@tanstack/react-query";
import { FileUp, FolderUp, Plus, Search } from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { z } from "zod";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, Loading } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { LeaveGuard } from "@/components/common/leave-guard";
import { UnknownScreen } from "@/components/common/loaded-screen";
import { Screen } from "@/components/common/screen";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AudienceField } from "@/features/skills/components/audience-field";
import { PickFiles } from "@/features/skills/components/skill-files";
import { SkillForm } from "@/features/skills/components/skill-form";
import { SkillPreview } from "@/features/skills/components/skill-preview";
import {
  audienceSearch,
  encodeText,
  isChosen,
  isSameSkill,
  NO_SKILL,
  readFiles,
  pluginsPath,
  skillPath,
  skillsPath,
} from "@/features/skills/model/skills";
import type { AudienceChoice } from "@/features/skills/model/skills";
import { explainAdded } from "@/features/skills/model/wording";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { useChange } from "@/lib/api/use-change";
import { formatNames } from "@/lib/format/names";
import { formDraft } from "@/lib/leaving";

const ways = [
  { path: "", label: "From GitHub", Content: FromGitHub },
  { path: "upload", label: "Upload", Content: Upload },
  { path: "write", label: "Write", Content: Write },
];

interface Kind {
  /** Whether only a plugin counts. */
  isPlugin: boolean;
}

/** Each way has an address, so that leaving a skill half written asks like leaving the screen. */
export function AddSkill({ isPlugin }: Kind) {
  const { workspace } = useShell();
  const { way = "" } = useParams();
  const given = useGivenAudience();
  const tabs = isPlugin ? ways.filter(({ path }) => path !== "write") : ways;
  const open = tabs.find(({ path }) => path === way);
  if (!open) {
    return <UnknownScreen />;
  }
  const list = isPlugin
    ? { label: "Plugins", to: pluginsPath(workspace.id) }
    : { label: "Skills", to: skillsPath(workspace.id) };
  const base = list.to + "/new";
  const search = given ? audienceSearch(given) : "";
  return (
    <Screen title={isPlugin ? "Add plugin" : "Add skill"} trail={[list]}>
      <Tabs value={open.path}>
        <TabsList>
          {tabs.map(({ path, label }) => (
            <TabsTrigger
              key={path}
              value={path}
              nativeButton={false}
              render={<Link to={(path ? `${base}/${path}` : base) + search} replace />}
            >
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={open.path} className="mt-4">
          <div className="grid grid-cols-1 gap-6">
            <open.Content isPlugin={isPlugin} />
          </div>
        </TabsContent>
      </Tabs>
    </Screen>
  );
}

/**
 * Whom it is for, when someone came from an agent or from a plugin to update. The address keeps it,
 * also after a reload.
 */
function useGivenAudience(): Audience | null {
  const [params] = useSearchParams();
  const given = params.get("for");
  const kind = z.enum(["team", "mine"]).safeParse(given).data;
  const agentId = z.uuid().safeParse(given).data;
  return kind ? { kind } : agentId ? { kind: "agent", agentId } : null;
}

function usePreview() {
  const { workspace } = useShell();
  return useMutation({
    mutationFn: (input: PreviewSkillsInput) =>
      call(endpoints.previewSkills, { workspaceId: workspace.id }, input),
  });
}

/** What the last look found, or why it found nothing. */
function Found({ look, isPlugin }: Kind & { look: ReturnType<typeof usePreview> }) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const given = useGivenAudience();
  const { data: preview, variables: input } = look;
  if (look.isPending) {
    return <Loading />;
  }
  if (look.error) {
    return <ErrorText>{explain(look.error)}</ErrorText>;
  }
  const from: InstallSkillsInput["from"] | null =
    input?.kind === "upload"
      ? input
      : preview?.gitHub
        ? { kind: "github", ...preview.gitHub }
        : null;
  if (preview && isPlugin !== (preview.plugin !== null)) {
    const list = isPlugin ? skillsPath(workspace.id) : pluginsPath(workspace.id);
    return (
      <ErrorText>
        {isPlugin
          ? "There is no plugin.json here, so this is not a plugin."
          : "This is a whole plugin, with a plugin.json."}{" "}
        <Link
          to={
            list +
            (input?.kind === "github" ? "/new" : "/new/upload") +
            (given ? audienceSearch(given) : "?") +
            (input?.kind === "github"
              ? "&" + new URLSearchParams({ link: input.link }).toString()
              : "")
          }
        >
          {isPlugin ? "Add it as a skill" : "Add it as a plugin"}
        </Link>
      </ErrorText>
    );
  }
  return preview && from ? (
    <SkillPreview
      key={look.submittedAt}
      from={from}
      preview={preview}
      given={given}
      onInstalled={(skills: Array<SkillSummary>, servers) => {
        if (preview.plugin) {
          toast.success(
            `Installed ${formatNames([...skills.map(({ name }) => name), ...servers])}.` +
              (servers.length ? " Connect an account to use each server." : ""),
          );
          void navigate(pluginsPath(workspace.id));
          return;
        }
        const [first, ...others] = skills;
        toast.success(
          `${formatNames(skills.map(({ name }) => name))} ${others.length > 0 ? "are" : "is"} installed.`,
        );
        void navigate(
          first && others.length === 0
            ? skillPath(workspace.id, first.id)
            : skillsPath(workspace.id),
        );
      }}
    />
  ) : null;
}

const Explained = ({ children }: { children: ReactNode }) => (
  <p className="text-sm text-muted-foreground">{children}</p>
);

function FromGitHub({ isPlugin }: Kind) {
  const [params] = useSearchParams();
  const given = params.get("link");
  const [link, setLink] = useState(given ?? "");
  const look = usePreview();
  const { mutate } = look;
  useEffect(() => {
    if (given) {
      mutate({ kind: "github", link: given });
    }
  }, [given, mutate]);
  return (
    <>
      <Explained>
        {isPlugin
          ? "Paste a link to a public repository or folder with a plugin.json."
          : "Paste a link to a public repository, folder or SKILL.md."}{" "}
        You see everything before it is installed, and it stays at that commit until someone here
        applies a newer one.
      </Explained>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!look.isPending) {
            look.mutate({ kind: "github", link });
          }
        }}
      >
        <fieldset disabled={look.isPending} className="grid grid-cols-1 gap-3">
          <FormField label="Link">
            {(control) => (
              <Input
                {...control}
                type="url"
                name="link"
                value={link}
                autoComplete="off"
                placeholder="https://github.com/owner/repository"
                onChange={({ target }) => {
                  setLink(target.value);
                }}
              />
            )}
          </FormField>
          <div>
            <PendingButton
              icon={Search}
              type="submit"
              pending={look.isPending}
              disabled={link.trim() === ""}
            >
              {isPlugin ? "Show plugin" : "Show skills"}
            </PendingButton>
          </div>
        </fieldset>
      </form>
      <Found look={look} isPlugin={isPlugin} />
    </>
  );
}

function Upload({ isPlugin }: Kind) {
  const look = usePreview();
  const [problem, setProblem] = useState<string | null>(null);
  const pick = (chosen: Array<File>) => {
    setProblem(null);
    look.reset();
    readFiles(chosen).then(
      (files) => {
        look.mutate({ kind: "upload", files });
      },
      (error: unknown) => {
        setProblem(error instanceof Error ? error.message : "The files could not be read.");
      },
    );
  };
  return (
    <>
      <Explained>
        {isPlugin
          ? "Choose a zip or the folder of a plugin."
          : "Choose a zip, a SKILL.md or the folder of a skill."}{" "}
        You see everything before it is installed.
      </Explained>
      <fieldset disabled={look.isPending} className="flex flex-wrap gap-2">
        <PickFiles
          icon={FileUp}
          label="Choose a file"
          accept={isPlugin ? ".zip" : ".zip,.skill,.md"}
          onPick={pick}
        />
        <PickFiles icon={FolderUp} label="Choose a folder" isFolder onPick={pick} />
      </fieldset>
      {problem ? <ErrorText>{problem}</ErrorText> : <Found look={look} isPlugin={isPlugin} />}
    </>
  );
}

function Write() {
  const { workspace } = useShell();
  const navigate = useNavigate();
  // The same for every try, so that sending again after a lost answer adds one.
  const [skillId, setSkillId] = useState(() => crypto.randomUUID());
  const [values, setValues] = useState(NO_SKILL);
  const given = useGivenAudience();
  const [audience, setAudience] = useState<AudienceChoice>(given ?? { kind: "team" });
  const [draft] = useState(formDraft);
  const isUnsaved = !isSameSkill(values, NO_SKILL);
  useEffect(() => {
    draft.set(isUnsaved);
  }, [draft, isUnsaved]);
  const create = useChange(workspace.id, (audience: Audience) =>
    call(
      endpoints.createSkill,
      { workspaceId: workspace.id, skillId },
      {
        ...values,
        audience,
        files: values.files.map((file) => ({ ...file, content: file.content ?? encodeText("") })),
      },
    ),
  );
  return (
    <SkillForm
      values={values}
      isLocked={create.isPending}
      onChange={(change) => {
        setValues((now) => ({ ...now, ...change }));
      }}
      onSubmit={() => {
        if (!isChosen(audience)) {
          return;
        }
        create.mutate(audience, {
          onSuccess: ({ id, name }) => {
            draft.set(false);
            toast.success(`${name} is ready.`);
            void navigate(skillPath(workspace.id, id));
          },
          onError: (error) => {
            if (codeOf(error) === "already_created") {
              setSkillId(crypto.randomUUID());
            }
          },
        });
      }}
      after={<AudienceField value={audience} onChange={setAudience} />}
    >
      <LeaveGuard draft={draft} />
      {create.error ? <ErrorText>{explainAdded(create.error)}</ErrorText> : null}
      <div className="flex items-center justify-end gap-3">
        <PendingButton
          icon={Plus}
          type="submit"
          pending={create.isPending}
          disabled={!isChosen(audience)}
        >
          Add skill
        </PendingButton>
      </div>
    </SkillForm>
  );
}
