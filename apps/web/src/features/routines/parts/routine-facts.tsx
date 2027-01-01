import { inputInWords, isTimed, runsInWords, whenInWords, zoneInWords } from "@company/shared";
import type { Routine } from "@company/shared";
import { Bell, Clock, Eye, Laptop, Lock, MessageSquare, Users, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { conversationPath } from "@/features/chat/model/address";
import { canRun, nextText, stateText } from "@/features/routines/model/routines";
import { RoutineSwitch } from "@/features/routines/parts/routine-switch";
import { useShell } from "@/hooks/use-shell";
import { formatNames } from "@/lib/format/names";

export function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid content-start gap-1.5">
      <h3 className="text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function Fact({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <div className="flex gap-2">
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 wrap-anywhere">{children}</div>
    </div>
  );
}

/** Its switch, whether it is on, and when it runs next. */
export function RoutineStanding({ routine }: { routine: Routine }) {
  const { me } = useShell();
  const next = nextText(routine);
  return (
    <div className="flex items-center gap-3 text-sm">
      {canRun(routine) ? <RoutineSwitch routine={routine} /> : null}
      <div>
        <p>{stateText(routine, me.user.id)}</p>
        {next ? <p className="text-muted-foreground">Next run {next}</p> : null}
      </div>
    </div>
  );
}

const LONG = 300;

/** What its agent does each time. On a phone a long one leaves room for what stands below it. */
export function Instruction({ text }: { text: string }) {
  const [isWhole, setIsWhole] = useState(text.length <= LONG);
  return (
    <Part title="Instruction">
      <p className={`wrap-anywhere whitespace-pre-wrap ${isWhole ? "" : "max-md:line-clamp-6"}`}>
        {text}
      </p>
      {isWhole ? null : (
        <Button
          variant="outline"
          size="sm"
          className="justify-self-start md:hidden"
          onClick={() => {
            setIsWhole(true);
          }}
        >
          Show more
        </Button>
      )}
    </Part>
  );
}

const startIcons = { time: Clock, once: Clock, event: Zap, change: Eye };

/** All that is known about it besides its instruction and its runs. */
export function RoutineFacts({ routine }: { routine: Routine }) {
  const { me, workspace } = useShell();
  const { agent, when, runsLeft, answersIn, isShared, owners, computer } = routine;
  return (
    <>
      <Part title="When to run">
        {when.map((start, index) => (
          <Fact key={index} icon={startIcons[start.on]}>
            <p>{whenInWords(start)}</p>
            {isTimed(start) ? (
              <p className="text-muted-foreground">{zoneInWords(start.timeZone)}</p>
            ) : null}
            {start.on === "change" ? (
              <p className="text-muted-foreground">{inputInWords(start)}</p>
            ) : null}
          </Fact>
        ))}
        {runsLeft ? <p className="text-muted-foreground">{runsInWords(runsLeft)}</p> : null}
      </Part>
      {answersIn ? (
        <Part title="Answers in">
          <Fact icon={MessageSquare}>
            <Link
              to={conversationPath(workspace.id, agent.id, answersIn)}
              className="underline underline-offset-4"
            >
              The thread where someone asked for it
            </Link>
          </Fact>
        </Part>
      ) : null}
      <Part title="Who can use it">
        <Fact icon={isShared ? Users : Lock}>
          {isShared ? `Everyone with access to ${agent.name}` : "Only me"}
        </Fact>
        <p className="text-xs text-muted-foreground">
          This never changes. For other people, add a new routine.
        </p>
      </Part>
      <Part title="Hears about it">
        <Fact icon={Bell}>
          {formatNames(owners.map(({ id, name }) => (id === me.user.id ? "You" : name)))}
        </Fact>
      </Part>
      {computer ? (
        <Part title="Where it runs">
          <Fact icon={Laptop}>
            {computer.name ?? "On a computer that was disconnected, so its runs fail"}
          </Fact>
        </Part>
      ) : null}
    </>
  );
}
