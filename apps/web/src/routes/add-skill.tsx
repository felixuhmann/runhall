import { endpoints } from "@company/shared";
import type { InstallSkillsInput, PreviewSkillsInput, SkillSummary } from "@company/shared";
import { useMutation } from "@tanstack/react-query";
import { FileUp, FolderUp, Plus, Search } from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { PendingButton } from "@/components/buttons";
import { ErrorText, Loading } from "@/components/feedback";
import { FormField } from "@/components/form-field";
import { LeaveGuard } from "@/components/leave-guard";
import { Screen } from "@/components/screen";
import { PickFiles } from "@/components/skill-files";
import { SkillAudience, SkillForm } from "@/components/skill-form";
import { SkillPreview } from "@/components/skill-preview";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { call, codeOf } from "@/lib/api";
import { formDraft } from "@/lib/leaving";
import { explain, explainAdded, formatNames } from "@/lib/messages";
import { useChange } from "@/lib/queries";
import { encodeText, isSameSkill, NO_SKILL, readFiles, skillPath, skillsPath } from "@/lib/skills";
import { UnknownScreen, useShell } from "@/routes/shell";

const ways = [
  { path: "", label: "From GitHub", Content: FromGitHub },
  { path: "upload", label: "Upload", Content: Upload },
  { path: "write", label: "Write", Content: Write },
];

/** Each way has an address, so that leaving a skill half written asks like leaving the screen. */
export function AddSkill() {
  const { workspace } = useShell();
  const { way = "" } = useParams();
  const [params] = useSearchParams();
  const plugin = params.has("plugin");
  const tabs = plugin ? ways.filter(({ path }) => path !== "write") : ways;
  const open = tabs.find(({ path }) => path === way);
  if (!open) {
    return <UnknownScreen />;
  }
  const base = `${skillsPath(workspace.id)}/new`;
  return (
    <Screen
      title={plugin ? "Add plugin" : "Add skill"}
      workspace={workspace.name}
      trail={[{ label: "Skills", to: skillsPath(workspace.id) }]}
    >
      <Tabs value={open.path}>
        <TabsList>
          {tabs.map(({ path, label }) => (
            <TabsTrigger
              key={path}
              value={path}
              nativeButton={false}
              render={
                <Link
                  to={(path ? `${base}/${path}` : base) + (plugin ? "?plugin=1" : "")}
                  replace
                />
              }
            >
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={open.path} className="mt-4">
          <div className="grid grid-cols-1 gap-6">
            <open.Content />
          </div>
        </TabsContent>
      </Tabs>
    </Screen>
  );
}

function usePreview() {
  const { workspace } = useShell();
  return useMutation({
    mutationFn: (input: PreviewSkillsInput) =>
      call(endpoints.previewSkills, { workspaceId: workspace.id }, input),
  });
}

/** What the last look found, or why it found nothing. */
function Found({ look }: { look: ReturnType<typeof usePreview> }) {
  const { workspace } = useShell();
  const navigate = useNavigate();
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
  return preview && from ? (
    <SkillPreview
      key={look.submittedAt}
      from={from}
      preview={preview}
      onInstalled={(skills: Array<SkillSummary>, servers) => {
        if (servers.length) {
          toast.success(
            `Installed ${formatNames([...skills.map(({ name }) => name), ...servers])}. Connect an account to use each server.`,
          );
          void navigate(`/w/${workspace.id}/connections/mcp-servers`);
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

function FromGitHub() {
  const [params] = useSearchParams();
  const [link, setLink] = useState("");
  const look = usePreview();
  return (
    <>
      <Explained>
        Paste a link to a public repository, plugin, folder or SKILL.md. You see everything before
        it is installed, and it stays at that commit until someone here applies a newer one.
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
              {params.has("plugin") ? "Show plugin" : "Show skills"}
            </PendingButton>
          </div>
        </fieldset>
      </form>
      <Found look={look} />
    </>
  );
}

function Upload() {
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
        Choose a zip, a SKILL.md or the folder of a skill or plugin. You see everything before it is
        installed.
      </Explained>
      <fieldset disabled={look.isPending} className="flex flex-wrap gap-2">
        <PickFiles icon={FileUp} label="Choose a file" accept=".zip,.skill,.md" onPick={pick} />
        <PickFiles icon={FolderUp} label="Choose a folder" isFolder onPick={pick} />
      </fieldset>
      {problem ? <ErrorText>{problem}</ErrorText> : <Found look={look} />}
    </>
  );
}

function Write() {
  const { workspace } = useShell();
  const navigate = useNavigate();
  // The same for every try, so that sending again after a lost answer adds one.
  const [skillId, setSkillId] = useState(() => crypto.randomUUID());
  const [values, setValues] = useState(NO_SKILL);
  const [isMine, setIsMine] = useState(false);
  const [draft] = useState(formDraft);
  const isUnsaved = !isSameSkill(values, NO_SKILL);
  useEffect(() => {
    draft.set(isUnsaved);
  }, [draft, isUnsaved]);
  const create = useChange(workspace.id, () =>
    call(
      endpoints.createSkill,
      { workspaceId: workspace.id, skillId },
      {
        ...values,
        isMine,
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
        create.mutate(undefined, {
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
      after={<SkillAudience isMine={isMine} onChange={setIsMine} />}
    >
      <LeaveGuard draft={draft} />
      {create.error ? <ErrorText>{explainAdded(create.error)}</ErrorText> : null}
      <div className="flex items-center justify-end gap-3">
        <PendingButton icon={Plus} type="submit" pending={create.isPending}>
          Add skill
        </PendingButton>
      </div>
    </SkillForm>
  );
}
