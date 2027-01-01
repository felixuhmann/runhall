import { loggedKind, loggedKindName } from "@company/shared";
import type { LoggedKind } from "@company/shared";
import { Mail, MessageSquare, Phone, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type Kind = "comment" | LoggedKind;
export const kinds: Record<Kind, { name: string; icon: LucideIcon }> = {
  comment: { name: "Comment", icon: MessageSquare },
  call: { name: loggedKindName.call, icon: Phone },
  meeting: { name: loggedKindName.meeting, icon: Users },
  email: { name: loggedKindName.email, icon: Mail },
};
export const allKinds: Array<Kind> = ["comment", ...loggedKind.options];
