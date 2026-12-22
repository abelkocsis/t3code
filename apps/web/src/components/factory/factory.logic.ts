import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import type { AttentionSourceStatus } from "@t3tools/client-runtime/state/thread-attention";
import type {
  FactoryInput,
  ForkThreadState,
  ThreadFactory,
  ThreadPullRequestLink,
  ThreadPullRequestSnapshot,
} from "@t3tools/contracts";
import {
  FACTORY_COMPLETED_PHASES,
  FACTORY_PHASE_LABELS,
  factoryInputRepository,
  isReviewFindingOpen,
} from "@t3tools/contracts";
import { visibleThreadPullRequests } from "@t3tools/shared/threadPullRequests";
import { msg } from "gt-react";

export type FactoryTaskState = "waiting" | "working" | "idle" | "snoozed" | "error" | "done";

const FACTORY_TASK_STATE_LABELS: Record<FactoryTaskState, string> = {
  waiting: msg("Waiting on you"),
  working: msg("Working"),
  idle: msg("Idle"),
  snoozed: msg("Snoozed"),
  error: msg("Error"),
  done: msg("Done"),
};

/** A snoozed task is parked on purpose, so it never counts as waiting on the human. */
function isFactoryTaskSnoozed(thread: EnvironmentThreadShell, now: number): boolean {
  if (thread.snoozedUntil == null) return false;
  const wakeAt = Date.parse(thread.snoozedUntil);
  return !Number.isNaN(wakeAt) && wakeAt > now;
}

export interface FactoryTask {
  readonly thread: EnvironmentThreadShell;
  readonly factory: ThreadFactory;
  readonly state: FactoryTaskState;
  readonly pullRequest:
    | (ThreadPullRequestLink & { readonly snapshot: ThreadPullRequestSnapshot | null })
    | null;
}

export function factoryTaskStateLabel(task: FactoryTask): string {
  if (task.factory.phase === "human-gate") {
    if (task.state === "working") return msg("Agent running");
    if (task.state === "waiting") return msg("Waiting for you");
  }
  return FACTORY_TASK_STATE_LABELS[task.state];
}

/**
 * The human can send the pull request to reviewers and mark the task under review: the task
 * reached ready for review, or the agent stopped in a build stage with an open pull request
 * and nothing else to ask. CI still running does not hold the request back.
 */
export function awaitsReviewRequest(task: FactoryTask): boolean {
  if (task.factory.phase === "ready-for-review") return true;
  return (
    task.state === "waiting" &&
    task.factory.pendingWork == null &&
    !task.thread.hasPendingApprovals &&
    !task.thread.hasPendingUserInput &&
    task.factory.phase !== "human-gate" &&
    task.factory.phase !== "done" &&
    task.factory.phase !== "ready-to-merge" &&
    task.pullRequest?.snapshot?.state === "open"
  );
}

/** The pull request a task follows: an open one first, then the newest linked one. */
function factoryTaskPullRequest(thread: EnvironmentThreadShell): FactoryTask["pullRequest"] {
  const links = visibleThreadPullRequests(thread.pullRequests);
  return links.find((link) => link.snapshot?.state === "open") ?? links.at(-1) ?? null;
}

/** The agent is mid-turn, or about to be. */
export function isFactoryAgentRunning(thread: EnvironmentThreadShell): boolean {
  const status = thread.runtime?.status;
  return (
    status === "preparing" ||
    status === "queued" ||
    status === "starting" ||
    status === "running" ||
    status === "waiting"
  );
}

export function factoryTaskState(
  thread: EnvironmentThreadShell,
  factory: ThreadFactory,
  now: number = Date.now(),
): FactoryTaskState {
  if (isFactoryTaskSnoozed(thread, now)) return "snoozed";
  const phase = factory.phase;
  const pullRequest = factoryTaskPullRequest(thread);
  // A merged or closed pull request ends the task; leftover prompts or held work no longer
  // wait on the human.
  if (FACTORY_COMPLETED_PHASES.includes(phase) && pullRequest?.snapshot?.state !== "open") {
    return "done";
  }
  if (thread.hasPendingApprovals || thread.hasPendingUserInput) return "waiting";
  // A running agent is working at every stage, also when the user messaged it at a gate.
  if (isFactoryAgentRunning(thread)) return "working";
  // Background work such as a CI watch is not the agent working: the task shows what it
  // waits for instead, so a finished fix with an open pull request asks for its review.
  // Token saving held review work back; it waits for the human to start it.
  if (factory.pendingWork != null) return "waiting";
  // "done" with an open pull request is the moment before the server moves the task to
  // ready for review, so it already waits on the human rather than looking finished.
  if (
    phase === "done" &&
    factory.reviewKind === undefined &&
    pullRequest?.snapshot?.state === "open"
  ) {
    return "waiting";
  }
  // An approved review stays listed until the pull request merges or closes.
  if (
    phase === "done" &&
    factory.reviewKind !== undefined &&
    pullRequest?.snapshot?.state === "open"
  ) {
    return "idle";
  }
  if (FACTORY_COMPLETED_PHASES.includes(phase)) return "done";
  // A review at its gate waits on CI, not on the human, while the checks still run, unless
  // it already has findings to send, or a level to pick: those are the human's at once.
  if (
    factory.reviewKind !== undefined &&
    phase === "human-gate" &&
    pullRequest?.snapshot?.checksState === "pending" &&
    !(factory.findings ?? []).some(isReviewFindingOpen) &&
    !(factory.reviewLevel === undefined && factory.levelAdvice !== undefined)
  ) {
    return "idle";
  }
  if (phase === "ready-for-review" || phase === "ready-to-merge" || phase === "human-gate") {
    return "waiting";
  }
  if (thread.latestRun?.status === "failed" || thread.runtime?.status === "failed") return "error";
  if (phase === "under-review") return "idle";
  // The agent stopped in a build stage: with an open pull request the human marks it under
  // review; without one nothing runs, so it is idle rather than working.
  return pullRequest?.snapshot?.state === "open" ? "waiting" : "idle";
}

export interface FactoryAttention {
  readonly status: AttentionSourceStatus;

  readonly gateAt: string | null;
}

export function factoryAttention(
  thread: EnvironmentThreadShell,
  factory: ThreadFactory,
  now: number = Date.now(),
): FactoryAttention {
  // The agent's own question or approval request is a real wait, read the usual way.
  if (thread.hasPendingApprovals) return { status: "approval", gateAt: null };
  if (thread.hasPendingUserInput) return { status: "input", gateAt: null };
  switch (factoryTaskState(thread, factory, now)) {
    case "waiting": {
      const turnAt = thread.latestRun?.completedAt ?? null;
      const gateAt =
        turnAt !== null && Date.parse(turnAt) > Date.parse(factory.updatedAt)
          ? turnAt
          : factory.updatedAt;
      return { status: "ready", gateAt };
    }
    case "working":
      return { status: "working", gateAt: null };
    case "idle":
    case "snoozed":
      return { status: "waiting", gateAt: null };
    case "error":
      return { status: "failed", gateAt: null };
    case "done":
      return { status: "ready", gateAt: null };
  }
}

/**
 * Whether the user has opened the task since its gate opened. A task nobody opened yet still
 * counts: it was started from the Factory page and waits on someone all the same.
 */
export function isFactoryGateUnseen(
  gateAt: string,
  lastVisitedAt: string | null | undefined,
): boolean {
  if (lastVisitedAt == null) return true;
  const gateAtMs = Date.parse(gateAt);
  const lastVisitedAtMs = Date.parse(lastVisitedAt);
  if (Number.isNaN(gateAtMs)) return false;
  if (Number.isNaN(lastVisitedAtMs)) return true;
  return gateAtMs > lastVisitedAtMs;
}

/**
 * What the overlay says about a factory task that asks for attention. A task waiting on the
 * human says so; otherwise the stage name is more useful than "Finished".
 */
export function factoryAttentionLabel(
  thread: EnvironmentThreadShell,
  factory: ThreadFactory,
  now: number = Date.now(),
): { readonly label: string; readonly waiting: boolean } {
  const state = factoryTaskState(thread, factory, now);
  if (state === "waiting") return { label: FACTORY_TASK_STATE_LABELS.waiting, waiting: true };
  if (state === "error") return { label: FACTORY_TASK_STATE_LABELS.error, waiting: false };
  return { label: FACTORY_PHASE_LABELS[factory.phase], waiting: false };
}

/** The stages of the progress bar under each task. */
export const FACTORY_PROGRESS_STAGES = [
  "Spec",
  "Build",
  "Agent review",
  "Pull request ready",
  "Human review",
  "Merge",
] as const;

function progressStage(
  phase: ThreadFactory["phase"],
  factory: ThreadFactory,
  hasPullRequest: boolean,
): number | null {
  switch (phase) {
    case "requirements":
    case "product-spec":
    case "implementation-spec":
      return 0;
    case "implementation":
      return 1;
    case "review":
    case "converged":
      return 2;
    case "fix":
      // A fix belongs to the review it answers.
      if ((factory.reviewRound ?? 0) > 0) return 4;
      return hasPullRequest ? 3 : 2;
    case "done":
    case "ready-for-review":
      return 3;
    case "under-review":
      return 4;
    case "ready-to-merge":
    case "merged":
      return 5;
    case "human-gate":
      return factory.gatedFrom && factory.gatedFrom !== "human-gate"
        ? progressStage(factory.gatedFrom, factory, hasPullRequest)
        : null;
  }
}

/**
 * Where a task stands on the progress bar. A human gate keeps the stage it interrupted; a gate
 * recorded before the stage was stored has no position.
 */
export function factoryProgress(task: Pick<FactoryTask, "factory" | "pullRequest">): {
  readonly stage: number | null;
  readonly gated: boolean;
  readonly complete: boolean;
} {
  const { factory } = task;
  return {
    stage: progressStage(factory.phase, factory, task.pullRequest !== null),
    gated: factory.phase === "human-gate",
    complete: factory.phase === "merged",
  };
}

export function factoryJoinState(
  thread: EnvironmentThreadShell,
  now: string,
): { readonly factory: ThreadFactory; readonly askAgent: boolean } {
  const pullRequest = factoryTaskPullRequest(thread);
  if (pullRequest) {
    const state = pullRequest.snapshot?.state;
    return {
      factory: {
        input: { kind: "pull-request", value: pullRequest.url },
        phase: state === "merged" ? "merged" : state === "closed" ? "done" : "ready-for-review",
        summary: pullRequest.snapshot?.title ?? null,
        startedAt: now,
        updatedAt: now,
      },
      askAgent: false,
    };
  }
  return {
    factory: {
      input: { kind: "free-text", value: thread.title },
      phase: "requirements",
      // oxlint-disable-next-line t3code/no-untranslated-copy -- summary stored on the server
      summary: "Working out which phase this task is in.",
      startedAt: now,
      updatedAt: now,
    },
    askAgent: true,
  };
}

/** The factory state of one thread, from the fork rows keyed by scoped thread key. */
export function factoryOf(
  thread: Pick<EnvironmentThreadShell, "environmentId" | "id">,
  states: ReadonlyMap<string, ForkThreadState>,
): ThreadFactory | null {
  return (
    states.get(scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)))?.factory ?? null
  );
}

/** Which page a factory row belongs to: review threads live on the Reviewing page. */
export type FactoryScope = "factory" | "reviewing";

/**
 * Every unarchived factory thread of the page, the ones that wait on a human first, then
 * newest first. Done tasks sort last; the page lists them in their own section.
 */
export function collectFactoryTasks(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  states: ReadonlyMap<string, ForkThreadState>,
  now: number = Date.now(),
  scope: FactoryScope = "factory",
): ReadonlyArray<FactoryTask> {
  const tasks: FactoryTask[] = [];
  for (const thread of threads) {
    if (thread.archivedAt !== null) continue;
    const factory = factoryOf(thread, states);
    if (factory === null) continue;
    if ((factory.reviewKind !== undefined) !== (scope === "reviewing")) continue;
    tasks.push({
      thread,
      factory,
      state: factoryTaskState(thread, factory, now),
      pullRequest: factoryTaskPullRequest(thread),
    });
  }
  // Newest first, and nothing else: a state change must not move a row under the user.
  return tasks.sort((a, b) => b.factory.startedAt.localeCompare(a.factory.startedAt));
}

export function factoryTaskKey(task: FactoryTask): string {
  return `${task.thread.environmentId}:${task.thread.id}`;
}

/** Puts the tasks the user dragged into place first, in that order; the rest keep their sort. */
export function orderFactoryTasks(
  tasks: ReadonlyArray<FactoryTask>,
  order: ReadonlyArray<string>,
): ReadonlyArray<FactoryTask> {
  const position = new Map(order.map((key, index) => [key, index] as const));
  return tasks
    .map((task, index) => ({ task, index, position: position.get(factoryTaskKey(task)) }))
    .sort((a, b) => {
      if (a.position !== undefined && b.position !== undefined) return a.position - b.position;
      if (a.position !== undefined) return -1;
      if (b.position !== undefined) return 1;
      return a.index - b.index;
    })
    .map((entry) => entry.task);
}

/** The order after dragging one task onto another's slot, written over the whole list. */
export function moveFactoryTask(
  tasks: ReadonlyArray<FactoryTask>,
  fromKey: string,
  toKey: string,
): ReadonlyArray<string> {
  const keys = tasks.map(factoryTaskKey);
  const from = keys.indexOf(fromKey);
  const to = keys.indexOf(toKey);
  if (from === -1 || to === -1 || from === to) return keys;
  const next = [...keys];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved!);
  return next;
}

export function countFactoryTasksWaiting(tasks: ReadonlyArray<FactoryTask>): number {
  return tasks.filter((task) => task.state === "waiting").length;
}

/** The `owner/repo` a project's git remote points at, or null when the remote is not GitHub-like. */
export function projectRepositorySlug(project: EnvironmentProject): string | null {
  const identity = project.repositoryIdentity;
  if (!identity) return null;
  // The canonical key is `host/owner/repo`, already lower-cased and without `.git`.
  const canonical = identity.canonicalKey.split("/").slice(1).join("/");
  if (canonical.split("/").length === 2) return canonical.toLowerCase();
  const url = identity.locator.remoteUrl;
  const match = /[/:]([^/:]+)\/([^/]+?)(?:\.git)?\/?$/.exec(url);
  if (!match) return null;
  return `${match[1]}/${match[2]}`.toLowerCase();
}

/**
 * Picks the project a task belongs to. A GitHub issue maps by repository. Other inputs map when
 * exactly one project's repository name or title appears in the text. Anything else asks.
 */
export function resolveFactoryProject(
  input: FactoryInput,
  projects: ReadonlyArray<EnvironmentProject>,
):
  | { kind: "resolved"; project: EnvironmentProject }
  | { kind: "ask"; candidates: ReadonlyArray<EnvironmentProject> } {
  const repository = factoryInputRepository(input);
  if (repository) {
    const matches = projects.filter((project) => projectRepositorySlug(project) === repository);
    if (matches.length === 1) return { kind: "resolved", project: matches[0]! };
    return { kind: "ask", candidates: matches.length > 0 ? matches : projects };
  }
  const text = input.value.toLowerCase();
  const matches = projects.filter((project) => {
    const slug = projectRepositorySlug(project);
    const repoName = slug?.split("/")[1];
    const title = project.title.toLowerCase();
    return (
      (slug !== null && text.includes(slug)) ||
      (repoName !== undefined && repoName.length >= 3 && text.includes(repoName)) ||
      (title.length >= 3 && text.includes(title))
    );
  });
  if (matches.length === 1) return { kind: "resolved", project: matches[0]! };
  // A word in free text is only a hint, so the guesses lead but every project stays pickable.
  return {
    kind: "ask",
    candidates: [...matches, ...projects.filter((project) => !matches.includes(project))],
  };
}

export function formatElapsed(fromIso: string, now: number): string {
  const started = Date.parse(fromIso);
  if (!Number.isFinite(started)) return "";
  const minutes = Math.max(0, Math.floor((now - started) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

/** The review request text. A second round says the fixes are in, so reviewers look again. */
export function buildReviewRequestMessage(
  urls: ReadonlyArray<string>,
  options: { readonly reReview?: boolean } = {},
): string {
  const lead = options.reReview
    ? "Fixed following PRs, please, review again:"
    : "Please, review following PRs:";
  return [lead, ...urls.map((url) => `- ${url}`)].join("\n");
}

/** True when every task has been through review before, so the request is a re-review. */
export function isReReviewRequest(tasks: ReadonlyArray<FactoryTask>): boolean {
  // Under review, "Mark under review" already counted the round the request went out for.
  return (
    tasks.length > 0 &&
    tasks.every(
      (task) =>
        (task.factory.reviewRound ?? 0) - (task.factory.phase === "under-review" ? 1 : 0) > 0,
    )
  );
}
