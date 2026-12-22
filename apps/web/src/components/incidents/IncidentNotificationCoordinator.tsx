import { attentionEscalations } from "@t3tools/contracts";
import { msg } from "gt-react";
import type { AnyRouter } from "@tanstack/react-router";
import { SirenIcon } from "lucide-react";
import type { AtomRegistry } from "effect/reactivity";

import { getClientSettings } from "~/hooks/useSettings";
import { m } from "~/i18n/messages";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { incidentSnapshotAtom } from "~/state/incident";
import {
  hasDesktopNotifications,
  hasNotificationSound,
  playNotificationSound,
} from "~/threadNotifications";

import { toastManager } from "../ui/toast";

/**
 * Announces each page nobody acknowledged, once per page. A page the user already saw this
 * session stays quiet when the server reads it again. App-lifetime.
 */
export function startIncidentNotifications(
  registry: AtomRegistry.AtomRegistry,
  router: AnyRouter,
): () => void {
  const announced = new Set<string>();
  let unsubscribeSnapshot: (() => void) | null = null;

  const watch = () => {
    unsubscribeSnapshot?.();
    unsubscribeSnapshot = null;
    const environmentId = registry.get(primaryEnvironmentIdAtom);
    if (environmentId === null) return;
    unsubscribeSnapshot = registry.subscribe(
      incidentSnapshotAtom(environmentId),
      (snapshot) => {
        for (const escalation of attentionEscalations(snapshot)) {
          if (escalation.status === "acked" || announced.has(escalation.id)) continue;
          announced.add(escalation.id);
          announce(router, escalation.title, escalation.incidentReference);
        }
      },
      { immediate: true },
    );
  };
  const unsubscribePrimary = registry.subscribe(primaryEnvironmentIdAtom, watch, {
    immediate: true,
  });
  return () => {
    unsubscribePrimary();
    unsubscribeSnapshot?.();
  };
}

function announce(router: AnyRouter, pageTitle: string, reference: string | null) {
  const title = m(msg("Page waits for an acknowledgement"));
  const body = reference === null ? pageTitle : `${reference}: ${pageTitle}`;
  const open = () => void router.navigate({ to: "/incidents" });
  const mode = getClientSettings().notificationMode;
  if (hasNotificationSound(mode)) {
    void playNotificationSound("input", () =>
      hasNotificationSound(getClientSettings().notificationMode),
    );
  }
  const looking = document.visibilityState === "visible" && document.hasFocus();
  if (looking) {
    const toastId = toastManager.add({
      type: "error",
      title,
      description: body,
      data: {
        hideCopyButton: true,
        leadingIcon: <SirenIcon aria-hidden className="size-4 text-destructive-foreground" />,
      },
      actionProps: {
        children: m(msg("Open incidents")),
        onClick: () => {
          toastManager.close(toastId);
          open();
        },
      },
    });
    return;
  }
  if (
    !hasDesktopNotifications(mode) ||
    typeof Notification === "undefined" ||
    Notification.permission !== "granted"
  )
    return;
  try {
    const notification = new Notification(title, { body, tag: "incident-page", silent: true });
    notification.addEventListener("click", () => {
      notification.close();
      window.focus();
      window.desktopBridge?.revealWindow();
      open();
    });
  } catch {
    // Some browsers expose Notification but reject desktop presentation.
  }
}
