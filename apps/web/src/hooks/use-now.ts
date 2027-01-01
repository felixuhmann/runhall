import { useEffect, useState } from "react";

/** The time, as often as `everyMs`. It stands still with null. */
export function useNow(everyMs: number | null) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (everyMs === null) {
      return;
    }
    const tick = setInterval(() => {
      setNow(Date.now());
    }, everyMs);
    return () => {
      clearInterval(tick);
    };
  }, [everyMs]);
  return now;
}
