import type { ScopedThreadRef } from "@t3tools/contracts";

import { focusThreadWindow } from "../threadWindows";

/** Opens the thread in its own window. Drafts reach it through the shared draft storage. */
export function openThreadInWindow(threadRef: ScopedThreadRef): void {
  focusThreadWindow(threadRef);
}
