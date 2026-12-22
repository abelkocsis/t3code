import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  DEFAULT_INCIDENT_PROMPT_TEMPLATE,
  DEFAULT_SERVER_SETTINGS,
  renderIncidentPrompt,
  type EnvironmentId,
  type IncidentRecord,
  type ModelSelection,
  type ThreadId,
} from "@t3tools/contracts";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { msg } from "gt-react";

import { m } from "../../i18n/messages";
import { useScratchProject } from "../../hooks/useScratchProject";
import { newMessageId, newThreadId } from "../../lib/utils";
import { useServerConfigs } from "../../state/entities";
import { useSetThreadIncident } from "../../state/fork";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { readableFailure } from "../pullRequest/pullRequestDetail.logic";

export type StartIncidentThreadResult =
  | { ok: true; threadId: ThreadId }
  | { ok: false; title: string; detail?: string };

/**
 * Opens the thread that responds to one incident, on the Scratch project with no worktree:
 * the agent reads incident.io, Slack and the clusters, and checks nothing out. The thread is
 * linked to the incident in the fork's thread state, so the page finds it again.
 */
export function useStartIncidentThread(): (
  environmentId: EnvironmentId,
  incident: IncidentRecord,
  modelSelection: ModelSelection | null,
) => Promise<StartIncidentThreadResult> {
  const configs = useServerConfigs();
  const startTurn = useAtomCommand(threadEnvironment.startTurn, { reportFailure: false });
  const setIncident = useSetThreadIncident();
  const { openScratchProject } = useScratchProject();

  return async (environmentId, incident, picked) => {
    const project: EnvironmentProject | null = await openScratchProject(
      environmentId,
      m(msg("Could not open the incident thread")),
    );
    if (!project) {
      return { ok: false, title: m(msg("Could not open the incident thread")) };
    }
    const serverSettings = configs.get(project.environmentId)?.settings ?? DEFAULT_SERVER_SETTINGS;
    const settings = resolveProjectSettings(serverSettings, project.id, project).settings;
    const modelSelection =
      picked ?? settings.defaultModelSelection ?? project.defaultModelSelection;
    if (!modelSelection) {
      return { ok: false, title: m(msg("Pick a model first")) };
    }
    const createdAt = new Date().toISOString();
    const threadId = newThreadId();
    const title = `${incident.reference} ${incident.name}`.slice(0, 80);
    const template = serverSettings.incidentPromptTemplate ?? DEFAULT_INCIDENT_PROMPT_TEMPLATE;
    const result = await startTurn({
      environmentId: project.environmentId,
      input: {
        threadId,
        message: {
          messageId: newMessageId(),
          role: "user",
          text: renderIncidentPrompt(template, incident),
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
    if (result._tag === "Failure") {
      return {
        ok: false,
        title: m(msg("Could not open the incident thread")),
        detail: readableFailure(squashAtomCommandFailure(result), m(msg("Check the model."))),
      };
    }
    const linked = await setIncident(project.environmentId, threadId, {
      incidentId: incident.id,
      reference: incident.reference,
      name: incident.name,
      permalink: incident.permalink,
      slackChannelUrl: incident.slackChannelUrl,
      startedAt: createdAt,
    });
    if (linked._tag === "Failure") {
      return {
        ok: false,
        title: m(msg("The thread opened but is not linked to the incident")),
        detail: m(msg("Find it in the sidebar.")),
      };
    }
    return { ok: true, threadId };
  };
}
