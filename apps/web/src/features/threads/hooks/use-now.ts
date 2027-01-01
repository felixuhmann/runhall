import { useEffect, useState } from "react";

const TICK_MS = 30_000;

/** Goes on between two loads of the list, which change nothing while nothing happens. */
export function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = setInterval(() => {
      setNow(Date.now());
    }, TICK_MS);
    return () => {
      clearInterval(tick);
    };
  }, []);
  return now;
}
