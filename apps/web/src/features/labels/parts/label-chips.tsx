import { Tag } from "lucide-react";
import { Badge } from "@/components/ui/badge";

/** The first ones by name, and how many more there are. */
export function LabelChips({ names, most }: { names: Array<string>; most: number }) {
  const rest = names.slice(most);
  return (
    <>
      {names.slice(0, most).map((name) => (
        <Badge key={name} variant="outline" className="max-w-32 min-w-0 shrink" title={name}>
          <span className="truncate">{name}</span>
        </Badge>
      ))}
      {rest.length > 0 ? (
        <Badge variant="outline" title={rest.join(", ")}>
          +{rest.length}
          <span className="sr-only"> more labels: {rest.join(", ")}</span>
        </Badge>
      ) : null}
    </>
  );
}

/** For a place without room for the names. */
export const LabelCount = ({ names }: { names: Array<string> }) => (
  <Badge variant="outline" title={names.join(", ")}>
    <Tag aria-hidden />
    <span aria-hidden>{names.length}</span>
    <span className="sr-only">Labels: {names.join(", ")}</span>
  </Badge>
);
