import {
  FACTORY_PHASE_LABELS,
  FACTORY_PHASE_MARKER,
  type FactoryPhase,
  type FactoryReviewFinding,
  type FactoryReviewSeverity,
  type FactoryReviewVerdict,
} from "@t3tools/contracts";
import { msg } from "gt-react";

import type { FactoryTask } from "../factory/factory.logic";

/** The review stages in the words of a reviewer; other phases keep the factory label. */
const REVIEW_PHASE_LABELS: Partial<Record<FactoryPhase, string>> = {
  review: msg("Reviewing"),
  "human-gate": msg("Your turn"),
  "under-review": msg("Author's turn"),
  done: msg("Closed"),
  merged: msg("Merged"),
};

export function reviewPhaseLabel(phase: FactoryPhase): string {
  return REVIEW_PHASE_LABELS[phase] ?? FACTORY_PHASE_LABELS[phase];
}

/** The message that has the agent post the ticked findings on the pull request. */
export function buildPostFindingsMessage(findings: ReadonlyArray<FactoryReviewFinding>): string {
  return [
    "Post these findings on the pull request as review comments, one comment each, at the file and line they name when they name one. Post nothing else.",
    ...findings.map((finding) => {
      const where = finding.location ? ` (${finding.location})` : "";
      const detail = finding.detail ? `\n  ${finding.detail}` : "";
      return `- ${finding.text}${where}${detail}`;
    }),
    `Then, if the review came from a Slack message, reply in that Slack thread with only "<@author> Commented <pull request URL|PR#XY>", where the author is the person who wrote the Slack message. Use the mention syntax <@U…> only with the real Slack user id from the Slack tool; without that id write the plain name. No summary. Print the report block again: keep "posted": true and add "url": the link of the review comment you posted for each finding. Print "${FACTORY_PHASE_MARKER} under-review".`,
  ].join("\n");
}

export const MERGE_MESSAGE = `Merge the pull request now with the repository's usual merge method. Change nothing else, and print "${FACTORY_PHASE_MARKER} done".`;

/**
 * The message that approves the pull request. An approval also accepts every posted finding
 * the author has not addressed, so their review threads close and the host can merge.
 */
export function buildApproveMessage(findings: ReadonlyArray<FactoryReviewFinding>): string {
  const open = findings.filter((finding) => finding.posted === true && finding.resolved !== true);
  return [
    ...(open.length === 0
      ? []
      : [
          "Resolve the review thread of each finding below on the pull request without a reply; the human accepts them as they stand.",
          ...open.map(
            (finding) => `- ${finding.text}${finding.location ? ` (${finding.location})` : ""}`,
          ),
        ]),
    `Approve the pull request now. Then do the Slack step from the rules if the review came from a Slack message, and print "${FACTORY_PHASE_MARKER} done".`,
  ].join("\n");
}

/** The approval stands on the open pull request and the host says it can merge now. */
export function isReviewReadyToMerge(task: FactoryTask): boolean {
  const snapshot = task.pullRequest?.snapshot;
  return (
    task.factory.phase === "done" &&
    snapshot?.state === "open" &&
    snapshot.reviewDecision === "approved" &&
    (snapshot.mergeState === "clean" || snapshot.mergeState === "has-hooks") &&
    snapshot.mergeability !== "conflicting"
  );
}

/** The verdict words of a report, for the badge. */
export const VERDICT_LABELS: Record<FactoryReviewVerdict, string> = {
  approve: msg("Approve"),
  hold: msg("Hold"),
  "send-back": msg("Send back"),
};

export const SEVERITY_LABELS: Record<FactoryReviewSeverity, string> = {
  block: msg("Blocking"),
  should: msg("Should fix"),
  nit: msg("Nit"),
};
