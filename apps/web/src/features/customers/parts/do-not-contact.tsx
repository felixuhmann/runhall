import { MessageSquareOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export const DoNotContactBadge = () => (
  <Badge variant="destructive">
    <MessageSquareOff aria-hidden />
    Do not contact
  </Badge>
);
