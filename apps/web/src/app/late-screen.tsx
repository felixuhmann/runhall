import { CircleAlert, RotateCcw } from "lucide-react";
import { Suspense, use, useState } from "react";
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
  const begin = async () => {
    try {
      const Loaded = await load();
      known = (props) => <Loaded {...props} />;
      return known;
    } catch {
      return NotLoaded;
    }
  };
  const Late = ({ file, props }: { file: Promise<Draw>; props: Props }) => use(file)(props);

  return function LateScreen(props: Props) {
    // Each visit asks for the file again, unless it is here. Then nothing has to wait for it.
    const [{ draw, file }] = useState(() =>
      known ? { draw: known, file: null } : { draw: null, file: begin() },
    );
    return draw ? (
      draw(props)
    ) : (
      <Suspense fallback={<Screen title={title}>{null}</Screen>}>
        <Late file={file} props={props} />
      </Suspense>
    );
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
