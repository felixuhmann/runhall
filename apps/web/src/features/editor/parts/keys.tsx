import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { keyNames } from "@/lib/keys";

export function Keys({ keys }: { keys: string }) {
  return (
    <KbdGroup>
      {keyNames(keys).map((key) => (
        <Kbd key={key}>{key}</Kbd>
      ))}
    </KbdGroup>
  );
}
