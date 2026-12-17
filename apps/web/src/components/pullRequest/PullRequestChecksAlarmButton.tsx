import type { EnvironmentId, PullRequestChecksState, PullRequestRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { BellIcon, BellRingIcon } from "lucide-react";

import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  pullRequestChecksAlarmKey,
  usePullRequestChecksAlarmStore,
} from "./pullRequestChecksAlarmStore";

/** Arms an alarm that rings once every CI check of the pull request has finished. */
export function PullRequestChecksAlarmButton({
  environmentId,
  reference,
  title,
  checksState,
}: {
  readonly environmentId: EnvironmentId;
  readonly reference: PullRequestRef;
  readonly title: string | null;
  readonly checksState: PullRequestChecksState | null;
}) {
  const gt = useGT();
  const key = pullRequestChecksAlarmKey(environmentId, reference);
  const armed = usePullRequestChecksAlarmStore((state) => state.alarms[key] !== undefined);
  const pending = checksState === "pending";
  const label = armed
    ? gt`Stop waiting for CI checks`
    : pending
      ? gt`Notify me when all CI checks finish`
      : gt`No CI checks running`;
  const toggle = () => {
    const store = usePullRequestChecksAlarmStore.getState();
    if (armed) {
      store.disarm(key);
      return;
    }
    if (typeof Notification !== "undefined" && Notification.permission === "default") {
      void Notification.requestPermission().catch(() => undefined);
    }
    store.arm({ environmentId, reference, title, since: Date.now() });
  };
  return (
    <SharedTooltipTrigger
      label={label}
      render={
        <Button
          aria-label={label}
          aria-pressed={armed}
          size="icon-xs"
          variant={armed ? "secondary" : "ghost-muted"}
          disabled={!armed && !pending}
          onClick={toggle}
        />
      }
    >
      {armed ? (
        <BellRingIcon className="size-4 text-warning-foreground" />
      ) : (
        <BellIcon className="size-4" />
      )}
    </SharedTooltipTrigger>
  );
}
