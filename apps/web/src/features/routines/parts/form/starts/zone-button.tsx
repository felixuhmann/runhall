import { zoneInWords } from "@company/shared";
import { Globe } from "lucide-react";
import { useState } from "react";
import { TimeZonePicker } from "@/components/common/time-zone";
import { Button } from "@/components/ui/button";

/** Hardly anyone needs another time zone, so this only says which one it is until they do. */
export function ZoneButton({
  value,
  onChange,
}: {
  value: string;
  onChange: (zone: string) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  return isOpen ? (
    <TimeZonePicker autoFocus aria-label="Time zone" value={value} onChange={onChange} />
  ) : (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => {
        setIsOpen(true);
      }}
    >
      <Globe aria-hidden data-icon="inline-start" />
      <span className="sr-only">Time zone: </span>
      {zoneInWords(value)}
    </Button>
  );
}
