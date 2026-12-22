import type { EnvironmentId, IncidentSnapshot } from "@t3tools/contracts";
import { EMPTY_INCIDENT_SNAPSHOT } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { createIncidentEnvironmentAtoms } from "@t3tools/client-runtime/state/incident";
import { Atom } from "effect/reactivity";

import { connectionAtomRuntime } from "../connection/runtime";
import { usePrimaryEnvironmentId } from "./environments";
import { useAtomCommand } from "./use-atom-command";

const incidentEnvironment = createIncidentEnvironmentAtoms(connectionAtomRuntime);

/** The server's incident.io snapshot, for code that runs outside React. */
export const incidentSnapshotAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get): IncidentSnapshot => {
    const result = get(incidentEnvironment.snapshot({ environmentId, input: {} }));
    return result._tag === "Success" ? result.value : EMPTY_INCIDENT_SNAPSHOT;
  }).pipe(Atom.withLabel(`incident-snapshot:${environmentId}`)),
);

const EMPTY_ATOM = Atom.make((): IncidentSnapshot => EMPTY_INCIDENT_SNAPSHOT);

/** The incident.io view of the primary environment; the empty snapshot before it answers. */
export function useIncidentSnapshot(): IncidentSnapshot {
  const environmentId = usePrimaryEnvironmentId();
  return useAtomValue(environmentId === null ? EMPTY_ATOM : incidentSnapshotAtom(environmentId));
}

export function useIncidentCommands() {
  const refresh = useAtomCommand(incidentEnvironment.refresh, { reportFailure: false });
  const acknowledge = useAtomCommand(incidentEnvironment.acknowledge, { reportFailure: false });
  const assignLead = useAtomCommand(incidentEnvironment.assignLead, { reportFailure: false });
  const setMuted = useAtomCommand(incidentEnvironment.setMuted, { reportFailure: false });
  return {
    refresh: (environmentId: EnvironmentId) => refresh({ environmentId, input: {} }),
    acknowledge: (environmentId: EnvironmentId, escalationId: string) =>
      acknowledge({ environmentId, input: { escalationId } }),
    assignLead: (environmentId: EnvironmentId, incidentId: string) =>
      assignLead({ environmentId, input: { incidentId } }),
    setMuted: (environmentId: EnvironmentId, incidentId: string, muted: boolean) =>
      setMuted({ environmentId, input: { incidentId, muted } }),
  };
}
