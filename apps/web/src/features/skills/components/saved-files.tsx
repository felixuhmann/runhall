import type { SkillFile } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Eye } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { Loaded } from "@/components/common/feedback";
import { IconButton } from "@/components/common/icon-button";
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
import { skillFileQuery } from "@/features/skills/api/queries";
import { FileList } from "@/features/skills/components/file-list";
import { useShell } from "@/hooks/use-shell";

export interface Version {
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

export const NotText = () => (
  <p className="text-sm text-muted-foreground">
    This file is not text, so it cannot be shown here. Agents see only its name.
  </p>
);

export function SavedText({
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

export function FileDialog({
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
