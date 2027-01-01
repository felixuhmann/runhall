import type { ReactNode } from "react";

export const ImportTitle = ({ file, children }: { file: string; children: ReactNode }) => (
  <div className="grid min-w-0 gap-1">
    <h2 className="text-3xl font-semibold tracking-tight wrap-anywhere">{file}</h2>
    <p className="text-sm wrap-anywhere text-muted-foreground">{children}</p>
  </div>
);
