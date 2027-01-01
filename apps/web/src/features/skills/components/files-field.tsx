import { FilePlus, FileUp, FolderUp, Pencil, X } from "lucide-react";
import { useState } from "react";
import { ErrorText } from "@/components/common/feedback";
import { IconButton } from "@/components/common/icon-button";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldTitle } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FileList } from "@/features/skills/components/file-list";
import type { Shown } from "@/features/skills/components/file-list";
import { PickFiles } from "@/features/skills/components/pick-files";
import { FileDialog, NotText, SavedText } from "@/features/skills/components/saved-files";
import type { Version } from "@/features/skills/components/saved-files";
import { decodeText, encodeText, readFiles, sizeOf } from "@/features/skills/model/files";
import { withFiles } from "@/features/skills/model/skill";
import type { SkillFileInput } from "@/features/skills/model/skill";

interface Written {
  path: string;
  content: string;
}

/** Adds a file by its name, or files and folders from the computer. */
function AddFiles({
  files,
  onAdd,
  onNew,
}: {
  files: Array<SkillFileInput>;
  onAdd: (files: Array<Written>) => void;
  onNew: (path: string) => void;
}) {
  const [path, setPath] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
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
    onNew(name);
  };
  const upload = (chosen: Array<File>) => {
    readFiles(chosen).then(
      (read) => {
        setProblem(null);
        onAdd(read);
      },
      (error: unknown) => {
        setProblem(error instanceof Error ? error.message : "The files could not be read.");
      },
    );
  };
  return (
    <>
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
    </>
  );
}

/** The files that someone keeps, changes, adds or removes. What they write is in the form at once. */
export function FilesField({
  files,
  from,
  onChange,
}: {
  files: Array<SkillFileInput>;
  /** The version they started from, which has the files without `content`. */
  from?: Version | undefined;
  /** Gets a function of the files by then, because reading one takes a while. */
  onChange: (change: (files: Array<SkillFileInput>) => Array<SkillFileInput>) => void;
}) {
  /** `isSaved` stays as it was when it opened, so that the first key keeps the same text field. */
  const [open, setOpen] = useState<{ path: string; isSaved: boolean } | null>(null);
  const factsOf = (file: SkillFileInput): Shown => {
    const saved = from?.files.find((it) => it.path === file.path);
    return {
      path: file.path,
      size: file.content === null ? (saved?.size ?? 0) : sizeOf(file.content),
      isScript: saved?.isScript ?? false,
    };
  };
  const put = (added: Array<Written>) => {
    onChange((now) => withFiles(now, added));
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
                  onChange((now) => now.filter((file) => file.path !== name));
                }}
              >
                <X aria-hidden />
              </IconButton>
            </>
          )}
        />
      ) : null}
      <AddFiles
        files={files}
        onAdd={put}
        onNew={(name) => {
          put([{ path: name, content: "" }]);
          setOpen({ path: name, isSaved: false });
        }}
      />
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
          if (open?.isSaved && from) {
            return (
              <SavedText version={from} path={name}>
                {editor}
              </SavedText>
            );
          }
          return text === null ? <NotText /> : editor("");
        }}
      </FileDialog>
    </Field>
  );
}
