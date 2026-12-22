/**
 * Client atoms for the fork's incident.io view (see `@t3tools/contracts` incident.ts). The
 * server streams its whole snapshot on every change, so the atom holds the latest one as is.
 */
import { WS_METHODS } from "@t3tools/contracts";
import type { Atom } from "effect/reactivity";

import type * as EnvironmentRegistry from "../connection/registry.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

export function createIncidentEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry.EnvironmentRegistry | R, E>,
) {
  return {
    snapshot: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:incident:snapshot",
      tag: WS_METHODS.incidentSubscribe,
      idleTtlMs: 0,
    }),
    // Each of these is a Claude run on the server; a second click joins the first.
    refresh: createEnvironmentRpcCommand(runtime, {
      label: "incident:refresh",
      tag: WS_METHODS.incidentRefresh,
      concurrency: { mode: "singleFlight", key: ({ environmentId }) => environmentId },
    }),
    acknowledge: createEnvironmentRpcCommand(runtime, {
      label: "incident:acknowledge",
      tag: WS_METHODS.incidentAcknowledge,
      concurrency: {
        mode: "singleFlight",
        key: ({ environmentId, input }) => `${environmentId}:${input.escalationId}`,
      },
    }),
    assignLead: createEnvironmentRpcCommand(runtime, {
      label: "incident:assign-lead",
      tag: WS_METHODS.incidentAssignLead,
      concurrency: {
        mode: "singleFlight",
        key: ({ environmentId, input }) => `${environmentId}:${input.incidentId}`,
      },
    }),
    setMuted: createEnvironmentRpcCommand(runtime, {
      label: "incident:set-muted",
      tag: WS_METHODS.incidentSetMuted,
      concurrency: {
        mode: "singleFlight",
        key: ({ environmentId, input }) => `${environmentId}:${input.incidentId}`,
      },
    }),
  };
}
