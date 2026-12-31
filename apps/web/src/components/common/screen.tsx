import { createContext, Fragment, use } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Heading } from "@/components/common/heading";
import { Hint } from "@/components/common/hint";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { useShell } from "@/hooks/use-shell";

/** What stands last in the bar of every screen. The frame of the app says what it is. */
export const ScreenEnd = createContext<ReactNode>(null);

const NO_TRAIL: Array<{ label: string; to: string }> = [];

/**
 * Every screen in a workspace. The bar says where it is on the left and holds what can be done here
 * on the right. With `isDocument` the title stands large above the content too.
 */
export function Screen({
  title,
  mark,
  trail = NO_TRAIL,
  actions,
  isDocument = false,
  isFilled = false,
  description,
  tools,
  children,
}: {
  /** Absent while it is not known, or when the content has its own heading. */
  title?: string;
  /** Stands before the title in the bar. */
  mark?: ReactNode;
  trail?: Array<{ label: string; to: string }>;
  actions?: ReactNode;
  isDocument?: boolean;
  /** The content takes all the room and scrolls by itself. */
  isFilled?: boolean;
  description?: ReactNode;
  /** Stays between the bar and the content, across the whole width. */
  tools?: ReactNode;
  children: ReactNode;
}) {
  const { workspace } = useShell();
  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-2 px-4">
        <Hint label="Toggle Sidebar">
          <SidebarTrigger className="-ml-1" />
        </Hint>
        <Separator
          orientation="vertical"
          className="mr-2 data-vertical:h-4 data-vertical:self-auto"
        />
        <Breadcrumb className="min-w-0 flex-1">
          <BreadcrumbList className="flex-nowrap">
            {trail.map(({ label, to }) => (
              <Fragment key={label + to}>
                <BreadcrumbItem className="hidden min-w-0 first:max-w-40 first:shrink-0 md:flex">
                  <BreadcrumbLink className="truncate" render={<Link to={to}>{label}</Link>} />
                </BreadcrumbItem>
                <BreadcrumbSeparator className="hidden md:block" />
              </Fragment>
            ))}
            {title ? (
              <BreadcrumbItem className="min-w-0">
                {mark}
                {isDocument ? (
                  <BreadcrumbPage className="truncate">{title}</BreadcrumbPage>
                ) : (
                  <span className="min-w-0 text-foreground">
                    <Heading title={title} workspace={workspace.name} />
                  </span>
                )}
              </BreadcrumbItem>
            ) : null}
          </BreadcrumbList>
        </Breadcrumb>
        <div className="flex shrink-0 items-center gap-2">
          {actions}
          {use(ScreenEnd)}
        </div>
      </header>
      {tools}
      {isFilled ? (
        <div className="min-h-0 flex-1">{children}</div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-6 px-4 pt-4 pb-16 md:px-8 md:pt-8">
            {isDocument && title ? (
              <div className="grid min-w-0 gap-1">
                <div className="text-3xl font-semibold tracking-tight">
                  <Heading title={title} workspace={workspace.name} isWrapping />
                </div>
                {description ? (
                  <p className="text-sm wrap-anywhere text-muted-foreground">{description}</p>
                ) : null}
              </div>
            ) : null}
            {children}
          </div>
        </div>
      )}
    </>
  );
}
