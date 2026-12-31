import { ArrowUpRight } from "lucide-react";
import { LinkButton } from "@/components/common/buttons";

export const OpenLink = ({ name, to }: { name: string; to: string }) => (
  <LinkButton icon={ArrowUpRight} variant="ghost" size="icon-sm" title={`Open ${name}`} to={to}>
    <span className="sr-only">Open {name}</span>
  </LinkButton>
);
