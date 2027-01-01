import { CircleAlert, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import type { ComponentType, ReactNode } from "react";
import { PendingButton } from "@/components/common/buttons";
import { EmptyState } from "@/components/common/feedback";
import { Heading } from "@/components/common/heading";
import { Screen } from "@/components/common/screen";

/**
 * A screen in a workspace whose file loads when someone opens it. Until it is here, `title` stands in
 * the bar and the tab.
 */
export function lateScreen<Props extends object>(
  title: string,
  load: () => Promise<ComponentType<Props>>,
) {
  type Draw = (props: Props) => ReactNode;
  let known: Draw | undefined;
  const begin = async (): Promise<Draw> => {
    try {
      const Loaded = await load();
      known = (props) => <Loaded {...props} />;
      return known;
    } catch {
      return NotLoaded;
    }
  };

  return function LateScreen(props: Props) {
    const [draw, setDraw] = useState(() => known);
    // Not with Suspense, which keeps a title on the screen for 300 ms also when the file is here sooner.
    useEffect(() => {
      // Each visit asks for the file again, unless it is here.
      if (!draw) {
        void begin().then((loaded) => {
          setDraw(() => loaded);
        });
      }
    }, [draw]);
    return draw ? draw(props) : <Screen title={title}>{null}</Screen>;
  };
}

/** After a release the file is gone, and some browsers never ask twice. So the window loads again. */
const NotLoaded = () => (
  <Screen>
    <EmptyState
      icon={CircleAlert}
      title={<Heading title="This did not load" />}
      body="Your connection broke off, or Runhall has a new version. Trying again loads the window again."
    >
      <PendingButton
        icon={RotateCcw}
        pending={false}
        onClick={() => {
          location.reload();
        }}
      >
        Try again
      </PendingButton>
    </EmptyState>
  </Screen>
);
