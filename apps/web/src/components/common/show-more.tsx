import { ChevronsDown } from "lucide-react";
import { useEffect, useEffectEvent, useRef } from "react";
import { Button } from "@/components/ui/button";

/**
 * Draws more when it comes near, or when someone who cannot scroll presses it. `within` is what
 * scrolls it there.
 */
export function ShowMore({
  within = "[data-scroller]",
  onMore,
}: {
  within?: string;
  onMore: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const more = useEffectEvent(onMore);
  useEffect(() => {
    const { current } = button;
    if (!current) {
      return undefined;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          more();
        }
      },
      { root: current.closest(within), rootMargin: "800px" },
    );
    observer.observe(current);
    return () => {
      observer.disconnect();
    };
  }, [within]);
  return (
    <div className="flex justify-center p-2">
      <Button ref={button} variant="ghost" size="sm" onClick={onMore}>
        <ChevronsDown aria-hidden data-icon="inline-start" />
        Show more
      </Button>
    </div>
  );
}
