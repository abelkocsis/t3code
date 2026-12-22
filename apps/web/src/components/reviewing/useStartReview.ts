import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  DEFAULT_SERVER_SETTINGS,
  type EnvironmentId,
  type FactoryInput,
  type FactoryReviewKind,
  type FactoryReviewLevel,
  type ModelSelection,
} from "@t3tools/contracts";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { msg } from "gt-react";

import { m } from "../../i18n/messages";
import { usePullRequestLinking } from "../../hooks/usePullRequestLinking";
import { useScratchProject } from "../../hooks/useScratchProject";
import { newMessageId, newThreadId } from "../../lib/utils";
import { useProjects, useServerConfigs } from "../../state/entities";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useSetThreadFactory } from "../../state/fork";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { readableFailure } from "../pullRequest/pullRequestDetail.logic";
import { resolveFactoryProject } from "../factory/factory.logic";
import { useReviewPrompt } from "./useReviewingMembership";

export type StartReviewResult = { ok: true } | { ok: false; title: string; detail?: string };

/**
 * Starts one review: a thread on the project whose repository the link names, or on the
 * Scratch project when no project matches. No worktree either way: the agent reads the pull
 * request through gh and the pull request tools, and checks nothing out.
 */
export function useStartReview(): (
  environmentId: EnvironmentId,
  input: FactoryInput,
  kind: FactoryReviewKind,
  options?: {
    readonly modelSelection?: ModelSelection | null;
    /** A peer review level chosen up front; without one the agent recommends a level first. */
    readonly level?: FactoryReviewLevel;
  },
) => Promise<StartReviewResult> {
  const configs = useServerConfigs();
  const projects = useProjects();
  const startTurn = useAtomCommand(threadEnvironment.startTurn, { reportFailure: false });
  const setFactory = useSetThreadFactory();
  const prompt = useReviewPrompt();
  const { openScratchProject } = useScratchProject();
  const environmentId = usePrimaryEnvironmentId();
  const linking = usePullRequestLinking(environmentId);

  return async (environmentId, input, kind, options) => {
    const resolution = resolveFactoryProject(
      input,
      projects.filter((project) => project.environmentId === environmentId),
    );
    const project: EnvironmentProject | null =
      input.kind === "pull-request" && resolution.kind === "resolved"
        ? resolution.project
        : await openScratchProject(environmentId, m(msg("Could not start the review")));
    if (!project) {
      return { ok: false, title: m(msg("Could not start the review")) };
    }
    const settings = resolveProjectSettings(
      configs.get(project.environmentId)?.settings ?? DEFAULT_SERVER_SETTINGS,
      project.id,
      project,
    ).settings;
    const modelSelection =
      options?.modelSelection ?? settings.defaultModelSelection ?? project.defaultModelSelection;
    if (!modelSelection) {
      return { ok: false, title: m(msg("Pick a default model first")) };
    }
    const createdAt = new Date().toISOString();
    const threadId = newThreadId();
    const title = input.value.slice(0, 80);
    const result = await startTurn({
      environmentId: project.environmentId,
      input: {
        threadId,
        message: {
          messageId: newMessageId(),
          role: "user",
          text: prompt(project.environmentId, kind, input, options?.level),
          attachments: [],
        },
        modelSelection,
        titleSeed: title,
        runtimeMode: settings.defaultRuntimeMode,
        interactionMode: "default",
        bootstrap: {
          createThread: {
            projectId: project.id,
            title,
            modelSelection,
            runtimeMode: settings.defaultRuntimeMode,
            interactionMode: "default",
            branch: null,
            worktreePath: null,
            createdAt,
          },
        },
      },
    });
    const flag = (summary: string | null) =>
      setFactory(project.environmentId, threadId, {
        input,
        phase: "review",
        summary,
        startedAt: createdAt,
        updatedAt: createdAt,
        reviewKind: kind,
        ...(options?.level === undefined ? {} : { reviewLevel: options.level }),
      });
    if (result._tag === "Failure") {
      const detail = readableFailure(
        squashAtomCommandFailure(result),
        m(msg("Check the default model.")),
      );
      await flag(detail);
      return { ok: false, title: m(msg("Could not start the review")), detail };
    }
    // The server watches the review through this link: the end of the pull request, and
    // pushes after findings were posted. A Slack input links later, from the agent.
    if (input.kind === "pull-request" && linking.canLink(input.value)) {
      await linking
        .changeLink({ environmentId: project.environmentId, threadId }, input.value, true)
        .catch(() => undefined);
    }
    const flagged = await flag(null);
    if (flagged._tag === "Failure") {
      return {
        ok: false,
        title: m(msg("The review started but is not listed here")),
        detail: m(msg("Find it in the sidebar.")),
      };
    }
    return { ok: true };
  };
}
