import { EnvironmentId, PullRequestRef } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { create } from "zustand";

import { readLocalStorageValue, writeLocalStorageValue } from "~/hooks/useLocalStorage";

import { pullRequestReviewKey } from "./pullRequestReviewStore";

const PullRequestChecksAlarm = Schema.Struct({
  environmentId: EnvironmentId,
  reference: PullRequestRef,
  title: Schema.NullOr(Schema.String),
  since: Schema.Number,
});
export type PullRequestChecksAlarm = typeof PullRequestChecksAlarm.Type;
const StoredAlarms = Schema.Record(Schema.String, PullRequestChecksAlarm);

interface PullRequestChecksAlarmStoreState {
  readonly alarms: Readonly<Record<string, PullRequestChecksAlarm>>;
  readonly arm: (alarm: PullRequestChecksAlarm) => void;
  readonly disarm: (key: string) => void;
}

const STORAGE_KEY = "t3code:pull-request-checks-alarms:v1";
const NO_ALARMS: Record<string, PullRequestChecksAlarm> = {};

export function pullRequestChecksAlarmKey(
  environmentId: EnvironmentId,
  reference: PullRequestRef,
): string {
  return `${environmentId}:${pullRequestReviewKey(reference)}`;
}

function readAlarms(): Record<string, PullRequestChecksAlarm> {
  if (typeof window === "undefined") return NO_ALARMS;
  return readLocalStorageValue(STORAGE_KEY, NO_ALARMS, StoredAlarms);
}

// Reloading the app must keep an armed alarm: the alarm exists so the user can look away.
export const usePullRequestChecksAlarmStore = create<PullRequestChecksAlarmStoreState>()((set) => ({
  alarms: readAlarms(),
  arm: (alarm) =>
    set((state) => {
      const key = pullRequestChecksAlarmKey(alarm.environmentId, alarm.reference);
      if (state.alarms[key] !== undefined) return state;
      const alarms = { ...state.alarms, [key]: alarm };
      writeLocalStorageValue(STORAGE_KEY, alarms, NO_ALARMS, StoredAlarms);
      return { alarms };
    }),
  disarm: (key) =>
    set((state) => {
      if (state.alarms[key] === undefined) return state;
      const { [key]: _disarmed, ...alarms } = state.alarms;
      writeLocalStorageValue(STORAGE_KEY, alarms, NO_ALARMS, StoredAlarms);
      return { alarms };
    }),
}));
