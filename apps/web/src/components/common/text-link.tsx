import { cn } from "cn";
import type { ComponentProps } from "react";
import { Link } from "react-router";

const look =
  "rounded-md outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50";

/** A link that looks like the text around it until someone points at it. */
export const TextLink = ({
  className,
  ...props
}: Omit<ComponentProps<typeof Link>, "className"> & { className?: string }) => (
  <Link {...props} className={cn(look, className)} />
);

/** The same for an address outside Runhall. One in the web opens beside it. */
export const OutsideLink = ({
  href,
  className,
  children,
  ...props
}: ComponentProps<"a"> & { href: string }) => (
  <a
    {...props}
    href={href}
    {...(href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : null)}
    className={cn(look, className)}
  >
    {children}
  </a>
);
