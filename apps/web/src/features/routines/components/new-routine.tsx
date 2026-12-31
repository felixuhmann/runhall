import { createRoutineInput } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Lock, Users } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { FormField } from "@/components/common/form-field";
import { FormSheet } from "@/components/common/form-sheet";
import { OptionSelect } from "@/components/common/option-select";
import { localTimeZone } from "@/components/common/time-zone";
import { agentQuery, agentsQuery } from "@/features/agents/api/queries";
import { AgentFace } from "@/features/people/parts/names";
import { useCreateRoutine } from "@/features/routines/api/mutations";
import { FixedField } from "@/features/routines/components/fixed-field";
import { RoutineForm } from "@/features/routines/components/routine-form";
import { useInChat } from "@/features/routines/hooks/use-in-chat";
import { changedIn, fitting, newValues, sentOf } from "@/features/routines/model/form";
import { routinePath } from "@/features/routines/model/routines";
import { useShell } from "@/hooks/use-shell";
import { codeOf } from "@/lib/api/refusal";

const FOREVER = "Each run opens a new thread for the same people. Neither can change later.";

export function NewRoutine({ onClose }: { onClose: () => void }) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const openChat = useInChat();
  // The same ID for every try, so that sending again after a lost answer adds one.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [start] = useState(() => newValues(localTimeZone));
  const [values, setValues] = useState(start);
  const [picked, setPicked] = useState<string | null>(null);
  const [isForAll, setIsForAll] = useState(false);
  const agents = (useQuery(agentsQuery(workspace.id)).data ?? []).filter(({ canUse }) => canUse);
  const [only] = agents;
  const agent = agents.find((it) => it.id === picked) ?? (agents.length === 1 ? only : undefined);
  const agentId = agent?.id ?? null;
  const isPublic = agent?.access.kind === "public";
  const isShared = isPublic && isForAll;
  const create = useCreateRoutine();
  const fits = fitting(values, isShared);
  return (
    <FormSheet
      title="New routine"
      description="Work that an agent does on its own."
      onClose={onClose}
    >
      <RoutineForm
        routine={null}
        agentId={agentId}
        isShared={isShared}
        values={values}
        written={changedIn(start, fits)}
        agent={(isTried) => (
          <AgentField
            agents={agents}
            value={agentId}
            isMissing={isTried && agentId === null}
            isOnComputer={fits.computer !== null}
            onChange={setPicked}
          />
        )}
        audience={
          isPublic ? (
            <FormField label="Who can use it" hint={FOREVER}>
              {(control) => (
                <OptionSelect
                  {...control}
                  className="w-full"
                  icon={isShared ? <Users aria-hidden /> : <Lock aria-hidden />}
                  value={isShared ? "everyone" : "me"}
                  options={[
                    { value: "me", label: "Only me" },
                    { value: "everyone", label: `Everyone with access to ${agent.name}` },
                  ]}
                  onChange={(who) => {
                    setIsForAll(who === "everyone");
                  }}
                />
              )}
            </FormField>
          ) : (
            <FixedField label="Who can use it" icon={Lock} hint={FOREVER}>
              Only me
            </FixedField>
          )
        }
        save={create}
        chat={{
          label: "Create in chat",
          begin: "Create a routine.",
          open: (text) => {
            if (agentId !== null) {
              onClose();
              openChat({ agentId, isShared }, text);
            }
          },
        }}
        onChange={(change) => {
          setValues({ ...values, ...change });
          create.reset();
        }}
        onSave={() => {
          create.mutate(createRoutineInput.parse({ id, agentId, isShared, ...sentOf(fits) }), {
            onSuccess: () => {
              onClose();
              void navigate(routinePath(workspace.id, id));
              toast.success("Routine created");
            },
            onError: (error) => {
              if (codeOf(error) === "already_created") {
                setId(crypto.randomUUID());
              }
            },
          });
        }}
      />
    </FormSheet>
  );
}

function AgentField({
  agents,
  value,
  isMissing,
  isOnComputer,
  onChange,
}: {
  agents: Array<{ id: string; name: string; face: string }>;
  value: string | null;
  isMissing: boolean;
  isOnComputer: boolean;
  onChange: (agentId: string) => void;
}) {
  const { workspace } = useShell();
  const { data } = useQuery({ ...agentQuery(workspace.id, value ?? ""), enabled: value !== null });
  const hasNoModel = data?.id === value && data?.yours?.model === null && !isOnComputer;
  return (
    <FormField
      label="Agent"
      hint={
        hasNoModel
          ? `${data.name} has no model, so its runs fail until someone chooses one in its settings.`
          : undefined
      }
      error={isMissing ? "Choose an agent." : undefined}
    >
      {(control) => (
        <OptionSelect
          {...control}
          className="w-full"
          placeholder="Choose an agent"
          value={value}
          options={agents.map(({ id, name, face }) => ({
            value: id,
            name,
            label: (
              <span className="flex min-w-0 items-center gap-2">
                <AgentFace face={face} />
                <span className="truncate">{name}</span>
              </span>
            ),
          }))}
          onChange={onChange}
        />
      )}
    </FormField>
  );
}
