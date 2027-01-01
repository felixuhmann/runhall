import { useLocation, useNavigate } from "react-router";
import type { NavigateOptions } from "react-router";

/**
 * Opens the next screen after a save, but only for someone who is still where they asked for it. The
 * address says so and not whether the component is there, because what was saved can take it away.
 */
export function useGoOn() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return (to: string, options?: NavigateOptions) => {
    if (location.pathname === pathname) {
      void navigate(to, options);
    }
  };
}
