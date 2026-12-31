import { Suspense } from "react";
import type { ComponentProps } from "react";
import { Outlet, useLocation } from "react-router";
import { useShell } from "@/hooks/use-shell";
import { Boundary } from "./boundary.tsx";
import { Broken, Loaded, Unavailable } from "./feedback.tsx";
import { Screen } from "./screen.tsx";

/** The screen of the address. If it breaks, everything around it stays. */
export function ShellOutlet() {
  const { pathname } = useLocation();
  return (
    <Boundary
      resetKey={pathname}
      fallback={(retry) => (
        <Screen>
          <Broken retry={retry} />
        </Screen>
      )}
    >
      <Suspense fallback={<Screen>{null}</Screen>}>
        <Outlet />
      </Suspense>
    </Boundary>
  );
}

/** `Loaded` for a whole screen. The bar above stays while there is nothing to show. */
export function LoadedScreen<Data>(
  props: Omit<ComponentProps<typeof Loaded<Data>>, "frame" | "workspace">,
) {
  const { workspace } = useShell();
  return <Loaded {...props} workspace={workspace} frame={(state) => <Screen>{state}</Screen>} />;
}

export function UnknownScreen() {
  const { workspace } = useShell();
  return (
    <Screen>
      <Unavailable workspace={workspace} />
    </Screen>
  );
}
