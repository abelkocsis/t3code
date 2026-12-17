import { msg } from "gt-react";
import type { AnyRouter } from "@tanstack/react-router";
import { resolvePullRequestDetailChecks } from "@t3tools/client-runtime/pull-request-checks";
import type { PullRequestChecks, PullRequestDetail } from "@t3tools/contracts";
import { CircleAlertIcon, CircleCheckIcon } from "lucide-react";
import { AsyncResult, type AtomRegistry } from "effect/reactivity";

import { getClientSettings } from "~/hooks/useSettings";
import { m } from "~/i18n/messages";
import { observedPullRequestTitle, pullRequestEnvironment } from "~/state/pullRequests";
import { hasNotificationSound, playNotificationSound } from "~/threadNotifications";

import { toastManager } from "../ui/toast";
import { readPullRequestListPreferences } from "./pullRequestListPreferences";
import { pullRequestChecksState } from "./pullRequestPresentation";
import {
  usePullRequestChecksAlarmStore,
  type PullRequestChecksAlarm,
} from "./pullRequestChecksAlarmStore";

const CHECKS_POLL_MS = 30_000;

/** Polls every armed pull request and rings once all of its checks have finished. App-lifetime. */
export function startPullRequestChecksAlarms(
  registry: AtomRegistry.AtomRegistry,
  router: AnyRouter,
): () => void {
  const running = new Map<string, () => void>();
  const sync = (alarms: Readonly<Record<string, PullRequestChecksAlarm>>) => {
    for (const [key, stop] of running) {
      if (alarms[key] !== undefined) continue;
      running.delete(key);
      stop();
    }
    for (const [key, alarm] of Object.entries(alarms)) {
      if (running.has(key)) continue;
      const stop = watchChecks(registry, router, key, alarm);
      // The first read can ring the alarm before it is recorded as running.
      if (usePullRequestChecksAlarmStore.getState().alarms[key] === alarm) running.set(key, stop);
      else stop();
    }
  };
  sync(usePullRequestChecksAlarmStore.getState().alarms);
  const unsubscribe = usePullRequestChecksAlarmStore.subscribe((state, previous) => {
    if (state.alarms !== previous.alarms) sync(state.alarms);
  });
  return () => {
    unsubscribe();
    for (const stop of running.values()) stop();
    running.clear();
  };
}

function watchChecks(
  registry: AtomRegistry.AtomRegistry,
  router: AnyRouter,
  key: string,
  alarm: PullRequestChecksAlarm,
): () => void {
  const detailAtom = pullRequestEnvironment.detail({
    environmentId: alarm.environmentId,
    input: { ...alarm.reference, allowStale: false },
  });
  const checksAtom = pullRequestEnvironment.checks({
    environmentId: alarm.environmentId,
    input: alarm.reference,
  });
  let detail: PullRequestDetail | null = null;
  let checks: PullRequestChecks | null = null;
  const evaluate = () => {
    if (detail === null) return;
    // Only what was read after the alarm was armed counts; a cached answer may predate the push.
    if ((detail.observedAt ?? 0) < alarm.since && (checks?.observedAt ?? 0) < alarm.since) return;
    const resolved = resolvePullRequestDetailChecks(detail, checks, true);
    if (resolved === null) return;
    if (resolved.state !== "open") {
      usePullRequestChecksAlarmStore.getState().disarm(key);
      return;
    }
    const state = pullRequestChecksState(resolved.checks);
    if (state === null || state === "pending") return;
    usePullRequestChecksAlarmStore.getState().disarm(key);
    ring(registry, router, alarm, state);
  };
  const unsubscribeDetail = registry.subscribe(
    detailAtom,
    (result) => {
      const next = AsyncResult.getOrElse(result, () => null);
      if (next === null || next === detail) return;
      detail = next;
      evaluate();
    },
    { immediate: true },
  );
  const unsubscribeChecks = registry.subscribe(
    checksAtom,
    (result) => {
      const next = AsyncResult.getOrElse(result, () => null);
      if (next === null || next === checks) return;
      checks = next;
      evaluate();
    },
    { immediate: true },
  );
  const refresh = () => {
    registry.refresh(detailAtom);
    registry.refresh(checksAtom);
  };
  refresh();
  const timer = setInterval(refresh, CHECKS_POLL_MS);
  return () => {
    clearInterval(timer);
    unsubscribeDetail();
    unsubscribeChecks();
  };
}

function ring(
  registry: AtomRegistry.AtomRegistry,
  router: AnyRouter,
  alarm: PullRequestChecksAlarm,
  state: "passing" | "failing",
) {
  const passed = state === "passing";
  const title = passed ? m(msg("CI checks passed")) : m(msg("CI checks failed"));
  const body =
    alarm.title ??
    observedPullRequestTitle(registry, alarm.environmentId, alarm.reference) ??
    `${alarm.reference.repository} #${alarm.reference.number}`;
  const open = () => {
    void router.navigate({
      to: "/pull-requests",
      search: {
        ...readPullRequestListPreferences(),
        repository: alarm.reference.repository,
        number: alarm.reference.number,
        selectedProjectId: alarm.reference.projectId,
        selectedEnvironmentId: alarm.environmentId,
        ...(alarm.reference.host === undefined ? {} : { selectedHost: alarm.reference.host }),
      },
    });
  };
  if (hasNotificationSound(getClientSettings().notificationMode)) {
    void playNotificationSound(passed ? "completion" : "input", () =>
      hasNotificationSound(getClientSettings().notificationMode),
    );
  }
  // The user armed this alarm by hand, so it rings whatever the notification settings say.
  const looking = document.visibilityState === "visible" && document.hasFocus();
  if (looking || typeof Notification === "undefined" || Notification.permission !== "granted") {
    const toastId = toastManager.add({
      type: passed ? "success" : "error",
      title,
      description: body,
      data: {
        hideCopyButton: true,
        leadingIcon: passed ? (
          <CircleCheckIcon aria-hidden className="size-4 text-success-foreground" />
        ) : (
          <CircleAlertIcon aria-hidden className="size-4 text-destructive-foreground" />
        ),
      },
      actionProps: {
        children: m(msg("Open pull request")),
        onClick: () => {
          toastManager.close(toastId);
          open();
        },
      },
    });
    return;
  }
  try {
    const notification = new Notification(title, {
      body,
      tag: `pr-checks:${alarm.environmentId}:${alarm.reference.repository}#${alarm.reference.number}`,
      silent: true,
    });
    notification.addEventListener("click", () => {
      notification.close();
      window.focus();
      void window.desktopBridge?.revealWindow().catch(() => undefined);
      open();
    });
  } catch {
    // Some browsers expose Notification but reject desktop presentation.
  }
}
