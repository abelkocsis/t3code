import { useAtomMount } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { parseThreadKey, threadKey } from "@t3tools/client-runtime/state/entities";
import { createThreadVisitTracker } from "@t3tools/client-runtime/state/thread-visits";
import { type ScopedThreadRef } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

import { environmentCatalog } from "../../connection/catalog";
import { getDocumentActivity, subscribeDocumentActivity } from "../../lib/documentActivity";
import { useUiStateStore } from "../../uiStateStore";
import { forkThreadStateAtom } from "../../state/fork";
import { environmentThreadShells, threadEnvironment } from "../../state/threads";

const isDocumentViewed = () => {
  const activity = getDocumentActivity();
  return activity.visible && activity.focused;
};

const documentViewedAtom = Atom.make((get) => {
  get.addFinalizer(subscribeDocumentActivity(() => get.setSelf(isDocumentViewed())));
  return isDocumentViewed();
}).pipe(Atom.withLabel("document-viewed"));

// Fork: a factory task at a gate asks for attention from its stage change, which lives in
// the fork's row and moves no thread field. The visit stamps the later of the two, or
// opening the task would never clear its highlight.
const visitedShellAtom = Atom.family((key: string) =>
  Atom.make((get) => {
    const shell = get(environmentThreadShells.threadShellAtom(parseThreadKey(key)));
    if (shell === null) return null;
    const factoryUpdatedAt = get(forkThreadStateAtom(key))?.factory?.updatedAt ?? null;
    return factoryUpdatedAt !== null && Date.parse(factoryUpdatedAt) > Date.parse(shell.updatedAt)
      ? { ...shell, updatedAt: factoryUpdatedAt }
      : shell;
  }).pipe(Atom.withLabel(`visited-shell:${key}`)),
);

const threadVisitTracker = createThreadVisitTracker({
  threadShellAtom: (ref) => visitedShellAtom(threadKey(ref)),
  sessionGenerationAtom: environmentCatalog.sessionGenerationAtom,
  visit: threadEnvironment.visit,
  markLocalVisit: (ref, visitedAt) =>
    useUiStateStore.getState().markThreadVisited(scopedThreadKey(ref), visitedAt),
  viewingAtom: documentViewedAtom,
});

// The visit watermark is the one part of the chat view that follows the
// shell's updatedAt, which ticks while a run streams. The tracker subscribes to
// it outside React, so ChatView keeps reading the quiet shell.
export function ThreadVisitWatermark(props: { readonly threadRef: ScopedThreadRef }) {
  useAtomMount(threadVisitTracker(props.threadRef));
  return null;
}
