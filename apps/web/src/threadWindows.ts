import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  DesktopThreadWindowTarget,
  EnvironmentId,
  ScopedThreadRef,
  ThreadId,
} from "@t3tools/contracts";
import { useSyncExternalStore } from "react";

import type { StateStorage } from "./lib/storage";

const bridge = typeof window !== "undefined" ? window.desktopBridge?.threadWindows : undefined;

function toThreadRef(target: DesktopThreadWindowTarget): ScopedThreadRef {
  return scopeThreadRef(target.environmentId as EnvironmentId, target.threadId as ThreadId);
}

/** The thread this window shows, or null in the main window and on the web. */
export const threadWindowRef: ScopedThreadRef | null = (() => {
  const target = bridge?.current() ?? null;
  return target === null ? null : toThreadRef(target);
})();

export const isThreadWindow = threadWindowRef !== null;

const mainWindowBridge = isThreadWindow ? undefined : bridge;

/** True in the desktop main window, which can open threads in their own windows. */
export const canOpenThreadWindows = mainWindowBridge !== undefined;

let poppedOutThreadKeys: ReadonlySet<string> = new Set(
  mainWindowBridge?.list().map((target) => scopedThreadKey(toThreadRef(target))) ?? [],
);
const poppedOutListeners = new Set<() => void>();

mainWindowBridge?.onChange((targets) => {
  poppedOutThreadKeys = new Set(targets.map((target) => scopedThreadKey(toThreadRef(target))));
  for (const listener of poppedOutListeners) listener();
});

function subscribePoppedOutThreads(listener: () => void): () => void {
  poppedOutListeners.add(listener);
  return () => poppedOutListeners.delete(listener);
}

export function usePoppedOutThreadKeys(): ReadonlySet<string> {
  return useSyncExternalStore(subscribePoppedOutThreads, () => poppedOutThreadKeys);
}

/** Focuses the thread's own window, creating it when the thread has none. */
export function focusThreadWindow(threadRef: ScopedThreadRef): void {
  void bridge?.open({ environmentId: threadRef.environmentId, threadId: threadRef.threadId });
}

/** Closes this thread window and shows its thread in the main window. */
export function popBackThreadWindow(): void {
  void bridge?.popBack();
}

/** Shows an app route in the main window. */
export function showInMainWindow(href: string): void {
  void bridge?.showInMain(href);
}

/** Runs in the main window when another window asks it to show a route. */
export function onShowInMainWindow(listener: (href: string) => void): () => void {
  return mainWindowBridge?.onShowInMain(listener) ?? (() => {});
}

/** Saved state as this window may use it: a thread window reads it, but never writes it. */
export function windowStateStorage(storage: StateStorage): StateStorage {
  if (!isThreadWindow) return storage;
  return { getItem: (name) => storage.getItem(name), setItem: () => {}, removeItem: () => {} };
}
