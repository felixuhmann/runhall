import type { SkillFile } from "@company/shared";
import { ExternalLink, File as FileIcon, FileTerminal } from "lucide-react";
import type { ReactNode } from "react";
import { Hint } from "@/components/common/hint";
import { Badge } from "@/components/ui/badge";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { formatSize } from "@/lib/format/numbers";

export type Shown = Pick<SkillFile, "path" | "size" | "isScript">;

export function FileList({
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
