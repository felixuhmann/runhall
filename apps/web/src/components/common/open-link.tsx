import { ArrowUpRight } from "lucide-react";
import { IconLink } from "@/components/common/icon-button";

export const OpenLink = ({ name, to }: { name: string; to: string }) => (
  <IconLink icon={ArrowUpRight} label={`Open ${name}`} to={to} />
);
