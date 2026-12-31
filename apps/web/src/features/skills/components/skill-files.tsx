import type { SkillFile } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import {
  ExternalLink,
  Eye,
  File as FileIcon,
  FilePlus,
  FileTerminal,
  FileUp,
  FolderUp,
  Pencil,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { Hint } from "@/components/common/hint";
import { IconButton } from "@/components/common/icon-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldTitle } from "@/components/ui/field";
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
import { Textarea } from "@/components/ui/textarea";
import { skillFileQuery } from "@/features/skills/api/queries";
import { decodeText, encodeText, readFiles } from "@/features/skills/model/skill";
import type { SkillFileInput } from "@/features/skills/model/skill";
import { useShell } from "@/hooks/use-shell";
import { formatSize } from "@/lib/format/numbers";

type Shown = Pick<SkillFile, "path" | "size" | "isScript">;

function FileList({
  files,
  actions,
}: {
  files: Array<Shown>;
  actions?: (path: string) => ReactNode;
}) {
  return (
    <ItemGroup aria-label="Files">
      {files.map(({ path, size, isScript }) => (
        <Item key={path} variant="outline" size="xs" role="listitem">
          <ItemMedia>
            {isScript ? <FileTerminal aria-hidden /> : <FileIcon aria-hidden />}
          </ItemMedia>
          <ItemContent className="min-w-0">
            <ItemTitle className="wrap-anywhere">
              {path}
              {isScript ? <Badge variant="outline">Script</Badge> : null}
            </ItemTitle>
            <ItemDescription>{formatSize(size)}</ItemDescription>
          </ItemContent>
          <ItemActions>{actions?.(path)}</ItemActions>
        </Item>
      ))}
    </ItemGroup>
  );
}

/** The files of a folder that nobody has installed yet. On GitHub, each one can be read there. */
export function OfferedFiles({
  files,
  linkTo,
}: {
  files: Array<Shown>;
  linkTo: ((path: string) => string) | null;
}) {
  return (
    <FileList
      files={files}
      actions={(path) =>
        linkTo ? (
          <Hint label={`Read ${path} on GitHub`}>
            <a
              href={linkTo(path)}
              target="_blank"
              rel="noreferrer"
              aria-label={`Read ${path} on GitHub`}
              className="rounded-sm p-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <ExternalLink aria-hidden className="size-4" />
            </a>
          </Hint>
        ) : null
      }
    />
  );
}

interface Version {
  skillId: string;
  number: number;
  files: Array<SkillFile>;
}

/** The files of one version, to read. */
export function SavedFiles({ version }: { version: Version }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <FileList
        files={version.files}
        actions={(path) => (
          <IconButton
            type="button"
            label={`Read ${path}`}
            onClick={() => {
              setOpen(path);
            }}
          >
            <Eye aria-hidden />
          </IconButton>
        )}
      />
      <FileDialog
        path={open}
        onClose={() => {
          setOpen(null);
        }}
      >
        {(path) => (
          <SavedText version={version} path={path}>
            {(text) => (
              <pre className="max-h-128 overflow-auto rounded-lg border bg-muted/40 p-3 text-xs wrap-anywhere whitespace-pre-wrap">
                {text}
              </pre>
            )}
          </SavedText>
        )}
      </FileDialog>
    </>
  );
}

const NotText = () => (
  <p className="text-sm text-muted-foreground">
    This file is not text, so it cannot be shown here. Agents see only its name.
  </p>
);

function SavedText({
  version: { skillId, number },
  path,
  children,
}: {
  version: Version;
  path: string;
  children: (text: string) => ReactNode;
}) {
  const { workspace } = useShell();
  return (
    <Loaded query={useQuery(skillFileQuery(workspace.id, skillId, number, path))}>
      {({ text }) => (text === null ? <NotText /> : children(text))}
    </Loaded>
  );
}

function FileDialog({
  path,
  onClose,
  description = "As it is in this version.",
  children,
}: {
  /** Null while no file is open. */
  path: string | null;
  onClose: () => void;
  description?: string;
  children: (path: string) => ReactNode;
}) {
  return (
    <Dialog open={path !== null} onOpenChange={onClose}>
      <DialogContent className="max-h-svh grid-cols-1 overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="mr-6 wrap-anywhere">{path}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {path === null ? null : children(path)}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Close</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Lets a person choose files from their computer, or a whole folder. */
export function PickFiles({
  icon: Icon,
  label,
  isFolder = false,
  accept,
  onPick,
}: {
  icon: LucideIcon;
  label: string;
  isFolder?: boolean;
  accept?: string;
  onPick: (files: Array<File>) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()}>
        <Icon aria-hidden data-icon="inline-start" />
        {label}
      </Button>
      <input
        ref={input}
        type="file"
        hidden
        multiple
        aria-label={label}
        accept={accept}
        webkitdirectory={isFolder ? "" : undefined}
        onChange={({ target }) => {
          const files = [...(target.files ?? [])];
          // Choosing the same file again counts too.
          target.value = "";
          if (files.length > 0) {
            onPick(files);
          }
        }}
      />
    </>
  );
}

const sizeOf = (content: string) =>
  Math.floor((content.length * 3) / 4) - (/=*$/u.exec(content)?.[0].length ?? 0);

/** The files that someone keeps, changes, adds or removes. What they write is in the form at once. */
export function FilesField({
  files,
  from,
  onChange,
}: {
  files: Array<SkillFileInput>;
  /** The version they started from, which has the files without `content`. */
  from?: Version | undefined;
  onChange: (files: Array<SkillFileInput>) => void;
}) {
  /** `isSaved` stays as it was when it opened, so that the first key keeps the same text field. */
  const [open, setOpen] = useState<{ path: string; isSaved: boolean } | null>(null);
  const [path, setPath] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const factsOf = (file: SkillFileInput): Shown => {
    const saved = from?.files.find((it) => it.path === file.path);
    return {
      path: file.path,
      size: file.content === null ? (saved?.size ?? 0) : sizeOf(file.content),
      isScript: saved?.isScript ?? false,
    };
  };
  const put = (added: Array<{ path: string; content: string }>) => {
    const isKnown = new Map(files.map((file) => [file.path, file.isExecutable]));
    const next = new Map(files.map((file) => [file.path, file]));
    for (const file of added) {
      next.set(file.path, { ...file, isExecutable: isKnown.get(file.path) ?? false });
    }
    onChange([...next.values()].toSorted((one, other) => one.path.localeCompare(other.path)));
  };
  const add = () => {
    const name = path.trim();
    if (!name) {
      setProblem("Enter where the file is in the folder, such as references/guide.md.");
      return;
    }
    if (files.some((file) => file.path === name)) {
      setProblem("There already is a file with this name.");
      return;
    }
    setProblem(null);
    setPath("");
    put([{ path: name, content: "" }]);
    setOpen({ path: name, isSaved: false });
  };
  const upload = (chosen: Array<File>) => {
    readFiles(chosen).then(
      (read) => {
        setProblem(null);
        put(read);
      },
      (error: unknown) => {
        setProblem(error instanceof Error ? error.message : "The files could not be read.");
      },
    );
  };
  const opened = files.find((file) => file.path === open?.path);
  return (
    <Field>
      <FieldTitle>Files</FieldTitle>
      <FieldDescription>
        What the instructions refer to, such as templates and examples. An agent reads a file only
        when it needs it. Scripts can be here too. An agent with a computer can run them there.
      </FieldDescription>
      {files.length > 0 ? (
        <FileList
          files={files.map(factsOf)}
          actions={(name) => (
            <>
              <IconButton
                type="button"
                label={`Edit ${name}`}
                onClick={() => {
                  setOpen({
                    path: name,
                    isSaved: files.some((file) => file.path === name && file.content === null),
                  });
                }}
              >
                <Pencil aria-hidden />
              </IconButton>
              <IconButton
                type="button"
                label={`Remove ${name}`}
                onClick={() => {
                  onChange(files.filter((file) => file.path !== name));
                }}
              >
                <X aria-hidden />
              </IconButton>
            </>
          )}
        />
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Name of a new file"
          className="w-full sm:w-64"
          value={path}
          autoComplete="off"
          placeholder="references/guide.md"
          onChange={({ target }) => {
            setPath(target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
        />
        <Button type="button" variant="outline" size="sm" onClick={add}>
          <FilePlus aria-hidden data-icon="inline-start" />
          New file
        </Button>
        <PickFiles icon={FileUp} label="Upload files" onPick={upload} />
        <PickFiles icon={FolderUp} label="Upload folder" isFolder onPick={upload} />
      </div>
      {problem ? <ErrorText>{problem}</ErrorText> : null}
      <FileDialog
        path={opened?.path ?? null}
        description="What you write here is saved together with the skill."
        onClose={() => {
          setOpen(null);
        }}
      >
        {(name) => {
          const text = decodeText(opened?.content ?? "");
          const editor = (saved: string) => (
            <Textarea
              aria-label={`Text of ${name}`}
              className="max-h-128 min-h-64"
              value={opened?.content === null ? saved : (text ?? "")}
              onChange={({ target }) => {
                put([{ path: name, content: encodeText(target.value) }]);
              }}
            />
          );
          return open?.isSaved && from ? (
            <SavedText version={from} path={name}>
              {editor}
            </SavedText>
          ) : text === null ? (
            <NotText />
          ) : (
            editor("")
          );
        }}
      </FileDialog>
    </Field>
  );
}
