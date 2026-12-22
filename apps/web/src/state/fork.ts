import type {
  EnvironmentId,
  ForkThreadState,
  ThreadFactory,
  ScopedThreadRef,
  SlackThreadRef,
  ThreadFolderId,
  ThreadId,
  ThreadIncident,
} from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { createForkEnvironmentAtoms } from "@t3tools/client-runtime/state/fork";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { parseThreadKey } from "@t3tools/client-runtime/state/entities";
import { Atom } from "effect/reactivity";

import { connectionAtomRuntime } from "../connection/runtime";
import { environmentAtomList, environmentIdsKey } from "./environmentAtomList";
import { environmentSummaries } from "./presentation";
import { useAtomCommand } from "./use-atom-command";

export const forkEnvironment = createForkEnvironmentAtoms(connectionAtomRuntime);

const forkThreadStatesAtom = environmentAtomList("web-fork-thread-states", (environmentId) =>
  forkEnvironment.threadStates({ environmentId, input: {} }),
);

const EMPTY: ReadonlyMap<string, ForkThreadState> = new Map();

/** The fork's row for one thread, for code that runs outside React. */
export const forkThreadStateAtom = Atom.family((key: string) => {
  const ref = parseThreadKey(key);
  return Atom.make((get) => {
    const result = get(
      forkEnvironment.threadStates({ environmentId: ref.environmentId, input: {} }),
    );
    return result._tag === "Success" ? (result.value.get(ref.threadId) ?? null) : null;
  }).pipe(Atom.withLabel(`fork-thread-state:${key}`));
});

/**
 * The fork's row for every thread on every connected environment, keyed by
 * the scoped thread key so a sidebar row can look its own up directly.
 * Environments that have not answered yet contribute nothing.
 */
export function useForkThreadStates(): ReadonlyMap<string, ForkThreadState> {
  const environmentIds = useAtomValue(environmentSummaries.environmentIdsAtom);
  const results = useAtomValue(forkThreadStatesAtom(environmentIdsKey(environmentIds)));
  let merged: Map<string, ForkThreadState> | null = null;
  results.forEach((result, index) => {
    if (result._tag !== "Success") return;
    const environmentId = environmentIds[index]!;
    result.value.forEach((state, threadId) => {
      if (merged === null) merged = new Map();
      merged.set(scopedThreadKey(scopeThreadRef(environmentId, threadId)), state);
    });
  });
  return merged ?? EMPTY;
}

export function useSetThreadFolder() {
  const setThreadFolder = useAtomCommand(forkEnvironment.setThreadFolder);
  return (environmentId: EnvironmentId, threadId: ThreadId, folderId: ThreadFolderId | null) =>
    setThreadFolder({ environmentId, input: { threadId, folderId } });
}

/** Flags a thread as a code-factory task, or takes it off the Factory page with null. */
export function useSetThreadFactory() {
  const setThreadFactory = useAtomCommand(forkEnvironment.setThreadFactory, {
    reportFailure: false,
  });
  return (environmentId: EnvironmentId, threadId: ThreadId, factory: ThreadFactory | null) =>
    setThreadFactory({ environmentId, input: { threadId, factory } });
}

/** The fork's row for one thread, or null when the fork has not touched it. */
export function useForkThreadState(threadRef: ScopedThreadRef | null): ForkThreadState | null {
  const states = useForkThreadStates();
  return threadRef === null ? null : (states.get(scopedThreadKey(threadRef)) ?? null);
}

export function useSetThreadSlackThread() {
  const setThreadSlackThread = useAtomCommand(forkEnvironment.setThreadSlackThread, {
    reportFailure: false,
  });
  return (environmentId: EnvironmentId, threadId: ThreadId, slackThread: SlackThreadRef | null) =>
    setThreadSlackThread({ environmentId, input: { threadId, slackThread } });
}

/** Links a thread to the incident it responds to, or unlinks it with null. */
export function useSetThreadIncident() {
  const setThreadIncident = useAtomCommand(forkEnvironment.setThreadIncident, {
    reportFailure: false,
  });
  return (environmentId: EnvironmentId, threadId: ThreadId, incident: ThreadIncident | null) =>
    setThreadIncident({ environmentId, input: { threadId, incident } });
}
