import { useEffect, useRef } from "react";

import { observeResize } from "../lib/observeResize";

/**
 * Publishes the width of the fixed titlebar controls as `--workspace-controls-inset`
 * on the document, so anything sharing that row keeps clear of them.
 */
export function useTitlebarControlsInset(): (node: HTMLElement | null) => void {
  const unobserveRef = useRef<(() => void) | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- removes the resize observer and the document CSS variable on unmount
  useEffect(
    () => () => {
      unobserveRef.current?.();
      document.documentElement.style.removeProperty("--workspace-controls-inset");
    },
    [],
  );

  return (node: HTMLElement | null) => {
    unobserveRef.current?.();
    unobserveRef.current = null;
    if (node === null) {
      document.documentElement.style.removeProperty("--workspace-controls-inset");
      return;
    }
    const publish = () => {
      const rect = node.getBoundingClientRect();
      // From the cluster's left edge to the viewport edge, so the gap the
      // cluster is anchored by counts too.
      const inset = Math.max(0, Math.round(window.innerWidth - rect.left));
      document.documentElement.style.setProperty("--workspace-controls-inset", `${inset}px`);
    };
    publish();
    unobserveRef.current = observeResize(node, publish);
  };
}
