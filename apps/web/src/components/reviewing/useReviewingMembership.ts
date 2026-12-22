import { visibleThreadPullRequests } from "@t3tools/shared/threadPullRequests";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  DEFAULT_QUICK_REVIEW_PROMPT_TEMPLATE,
  DEFAULT_REVIEW_PROMPT_TEMPLATE,
  renderReviewPrompt,
  type FactoryInput,
  type FactoryReviewKind,
  type FactoryReviewLevel,
  type ReviewAutoPost,
} from "@t3tools/contracts";
import { msg } from "gt-react";

import { m } from "../../i18n/messages";
import { newMessageId } from "../../lib/utils";
import { useServerConfigs } from "../../state/entities";
import { useSetThreadFactory } from "../../state/fork";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { readableFailure } from "../pullRequest/pullRequestDetail.logic";
import { toastManager } from "../ui/toast";

/**
 * The first review message of a kind, from the server settings of the environment. A peer
 * review without a level asks the agent to recommend one first.
 */
export function useReviewPrompt() {
  const configs = useServerConfigs();
  return (
    environmentId: EnvironmentThreadShell["environmentId"],
    kind: FactoryReviewKind,
    input: FactoryInput,
    level?: FactoryReviewLevel,
  ) => {
    const settings = configs.get(environmentId)?.settings;
    const template =
      kind === "quick-review"
        ? (settings?.quickReviewPromptTemplate ?? DEFAULT_QUICK_REVIEW_PROMPT_TEMPLATE)
        : (settings?.reviewPromptTemplate ?? DEFAULT_REVIEW_PROMPT_TEMPLATE);
    const autoPost: ReviewAutoPost = settings?.reviewAutoPost ?? "off";
    return renderReviewPrompt(
      template,
      input,
      autoPost,
      kind === "quick-review" ? {} : { level: level ?? "auto" },
    );
  };
}

/**
 * Adds an existing thread to the Reviewing page, or takes it off. The thread's linked pull
 * request is the input when it has one; otherwise the agent reviews what the thread discusses.
 */
export function useReviewingMembership(): {
  readonly addToReviewing: (
    thread: EnvironmentThreadShell,
    kind: FactoryReviewKind,
  ) => Promise<void>;
  readonly removeFromReviewing: (thread: EnvironmentThreadShell) => Promise<void>;
} {
  const setFactory = useSetThreadFactory();
  const startTurn = useAtomCommand(threadEnvironment.startTurn, { reportFailure: false });
  const prompt = useReviewPrompt();

  const addToReviewing = async (thread: EnvironmentThreadShell, kind: FactoryReviewKind) => {
    const link = visibleThreadPullRequests(thread.pullRequests).find(
      (candidate) => candidate.snapshot?.state === "open",
    );
    const input: FactoryInput = link
      ? { kind: "pull-request", value: link.url }
      : { kind: "free-text", value: "the pull request this thread is about" };
    const now = new Date().toISOString();
    const flagged = await setFactory(thread.environmentId, thread.id, {
      input,
      phase: "review",
      summary: null,
      startedAt: now,
      updatedAt: now,
      reviewKind: kind,
    });
    if (flagged._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: m(msg("Could not add the thread to Reviewing")),
        description: readableFailure(squashAtomCommandFailure(flagged), m(msg("Try again."))),
      });
      return;
    }
    const sent = await startTurn({
      environmentId: thread.environmentId,
      input: {
        threadId: thread.id,
        message: {
          messageId: newMessageId(),
          role: "user",
          text: prompt(thread.environmentId, kind, input),
          attachments: [],
        },
        runtimeMode: thread.runtimeMode,
        interactionMode: thread.interactionMode,
      },
    });
    if (sent._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: m(msg("Added to Reviewing, but the agent did not get the message")),
        description: readableFailure(
          squashAtomCommandFailure(sent),
          m(msg("Send the review prompt from the thread.")),
        ),
      });
      return;
    }
    toastManager.add({ type: "success", title: m(msg("Added to Reviewing")) });
  };

  const removeFromReviewing = async (thread: EnvironmentThreadShell) => {
    const cleared = await setFactory(thread.environmentId, thread.id, null);
    if (cleared._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: m(msg("Could not remove the thread from Reviewing")),
        description: readableFailure(squashAtomCommandFailure(cleared), m(msg("Try again."))),
      });
      return;
    }
    toastManager.add({
      type: "success",
      title: m(msg("Removed from Reviewing")),
      description: m(msg("The thread stays in the sidebar.")),
    });
  };

  return { addToReviewing, removeFromReviewing };
}
