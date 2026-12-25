import type { LucideIcon } from "lucide-react";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";

export function BackLink({ to, children }: { to: string; children: string }) {
  return (
    <Link
      to={to}
      className="mb-6 inline-flex items-center gap-2.5 rounded-sm text-nav text-muted hover:text-foreground"
    >
      <ArrowLeft aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </Link>
  );
}

export function Panel({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="mt-8 flex gap-4 rounded-xl bg-panel p-5 md:pb-8">
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-accent" />
      <div className="min-w-0">
        <h2 className="text-heading wrap-anywhere">{title}</h2>
        <p className="mt-1 text-nav text-secondary wrap-anywhere">{children}</p>
      </div>
    </section>
  );
}

/** One thing a person can do here: what it is on the left, its control on the right. */
export function ActionRow({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children?: ReactNode;
}) {
  return (
    <section className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2 border-b border-border py-6">
      <div className="min-w-0">
        <h2 className="text-heading wrap-anywhere">{title}</h2>
        <p className="mt-0.5 text-sm text-muted wrap-anywhere">{text}</p>
      </div>
      {children}
    </section>
  );
}
