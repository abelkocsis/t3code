import * as Schema from "effect/Schema";

import {
  IsoDateTime,
  NonNegativeInt,
  TrimmedNonEmptyString,
  TrimmedString,
} from "./baseSchemas.ts";
import { parseSlackThreadUrl } from "./slack.ts";

export const FACTORY_PHASES = [
  "requirements",
  "product-spec",
  "implementation-spec",
  "implementation",
  "review",
  "fix",
  "converged",
  "human-gate",
  "done",
  "ready-for-review",
  "under-review",
  "ready-to-merge",
  "merged",
] as const;
export const FactoryPhase = Schema.Literals(FACTORY_PHASES);
export type FactoryPhase = typeof FactoryPhase.Type;

export const FACTORY_PHASE_LABELS: Record<FactoryPhase, string> = {
  requirements: "Requirements",
  "product-spec": "Product spec",
  "implementation-spec": "Implementation spec",
  implementation: "Implementation",
  review: "Review",
  fix: "Fix",
  converged: "Converged",
  "human-gate": "Human gate",
  done: "Done",
  "ready-for-review": "Ready for review",
  "under-review": "Under review",
  "ready-to-merge": "Ready to merge",
  merged: "Merged",
};

/** Stages the server drives from the pull request, after the agent's own flow ends. */
export const FACTORY_REVIEW_PHASES: ReadonlyArray<FactoryPhase> = [
  "ready-for-review",
  "under-review",
  "ready-to-merge",
];

/** Stages where the task is over. The page lists these as completed. */
export const FACTORY_COMPLETED_PHASES: ReadonlyArray<FactoryPhase> = ["done", "merged"];

export const FactoryInputKind = Schema.Literals([
  "github-issue",
  "notion-page",
  "free-text",
  /** An existing thread added to the factory by hand, with its pull request as the input. */
  "pull-request",
]);
export type FactoryInputKind = typeof FactoryInputKind.Type;

export const FactoryInput = Schema.Struct({
  kind: FactoryInputKind,
  /** The issue URL, the Notion page URL, or the text as typed. */
  value: TrimmedNonEmptyString,
});
export type FactoryInput = typeof FactoryInput.Type;

/**
 * What the review stages last reacted to, so the same comment, failed check, or stale base
 * is handled once. Reset when the human marks the task under review.
 */
export const FactoryReviewMemo = Schema.Struct({
  seenUpdatedAt: Schema.NullOr(IsoDateTime),
  seenUnresolved: NonNegativeInt,
  seenChecksState: Schema.NullOr(TrimmedString),
  seenMergeState: Schema.NullOr(TrimmedString),
  /**
   * The newest human review the agent was sent, by the host's review id. Null: none yet.
   * Absent on a memo written before this existed.
   */
  seenReviewId: Schema.optional(Schema.NullOr(TrimmedNonEmptyString)),
  /**
   * The newest conversation comment by someone else the agent was sent, by the host's comment
   * id. Null: none yet. Absent on a memo written before this existed.
   */
  seenCommentId: Schema.optional(Schema.NullOr(TrimmedNonEmptyString)),
});
export type FactoryReviewMemo = typeof FactoryReviewMemo.Type;

/** A folder on the Factory page. Lives in server settings so it outlives its tasks. */
export const FactoryFolder = Schema.Struct({
  id: TrimmedNonEmptyString,
  name: TrimmedNonEmptyString,
});
export type FactoryFolder = typeof FactoryFolder.Type;

export const FactoryBlockingPullRequest = Schema.Struct({
  url: TrimmedNonEmptyString,
  host: TrimmedNonEmptyString,
  repository: TrimmedNonEmptyString,
  number: NonNegativeInt,
});
export type FactoryBlockingPullRequest = typeof FactoryBlockingPullRequest.Type;

/** How far ahead a task snoozes while it waits on another pull request: a year is "until woken". */
export const FACTORY_BLOCKED_SNOOZE_MS = 365 * 24 * 60 * 60 * 1000;

/**
 * Review work the server found but did not start, because token saving is on. The human
 * starts it from the Factory page, which sends `message` to the agent.
 */
/** Why the review sweep found work: a failed check, a stale base, or reviewer feedback. */
export const FactoryWorkCause = Schema.Literals(["ci", "stale-base", "comments"]);
export type FactoryWorkCause = typeof FactoryWorkCause.Type;

export const FactoryPendingWorkPart = Schema.Struct({
  cause: FactoryWorkCause,
  summary: TrimmedNonEmptyString,
  message: TrimmedNonEmptyString,
});
export type FactoryPendingWorkPart = typeof FactoryPendingWorkPart.Type;

export const FactoryPendingWork = Schema.Struct({
  /** What needs doing, in one sentence for the task row. */
  summary: TrimmedNonEmptyString,
  /** The message the agent gets when the work starts. */
  message: TrimmedNonEmptyString,
  /**
   * The causes `message` is made of, so a cause that clears on its own can leave the held
   * work. Absent on work held before parts existed.
   */
  parts: Schema.optional(Schema.Array(FactoryPendingWorkPart)),
});
export type FactoryPendingWork = typeof FactoryPendingWork.Type;

export const FACTORY_IGNORE_CI_RULE =
  "Ignore CI is active for this Code Factory task. Do not fix, wait for, or move the task to a human gate because of CI results. Continue handling review feedback and merge conflicts. This overrides CI requirements in the task instructions.";

/**
 * The message that starts held work. The work waited, so the pull request may have moved on
 * since: the agent also checks it whole and handles everything else in the same turn.
 */
export function factoryHeldWorkMessage(pending: FactoryPendingWork, ignoreCi = false): string {
  return [
    pending.message,
    `This work waited before it started, so check the whole pull request before you print the phase marker. Rebase onto the base branch if it conflicts. ${ignoreCi ? FACTORY_IGNORE_CI_RULE : "Fix CI if it fails."} Read every review, open review thread, and conversation comment you have not answered yet, and handle each one: fix it or push back with a reason, reply on the pull request, and resolve the conversations you fixed. If you changed code, post a short report under the pull request. Print one "${FACTORY_PHASE_MARKER}" line for the whole set.`,
  ].join("\n\n");
}

/**
 * Which review flow a thread on the Reviewing page runs. "deep-review" is no longer offered:
 * the full level of a peer review replaced it, and only old threads still carry it.
 */
export const FactoryReviewKind = Schema.Literals(["pr-review", "deep-review", "quick-review"]);
export type FactoryReviewKind = typeof FactoryReviewKind.Type;

/** The depth of a peer review, in the words of the code-review skill. */
export const FactoryReviewLevel = Schema.Literals(["light", "medium", "full"]);
export type FactoryReviewLevel = typeof FactoryReviewLevel.Type;
export const FACTORY_REVIEW_LEVELS: ReadonlyArray<FactoryReviewLevel> = ["light", "medium", "full"];

/** The level the agent recommends after its first look at the pull request, and why. */
export const FactoryReviewLevelAdvice = Schema.Struct({
  level: FactoryReviewLevel,
  reason: Schema.optional(TrimmedString),
  /** What the pull request does, its size and risk, and the quality of its self-review. */
  summary: Schema.optional(TrimmedString),
});
export type FactoryReviewLevelAdvice = typeof FactoryReviewLevelAdvice.Type;

export const FactoryReviewSeverity = Schema.Literals(["block", "should", "nit"]);
export type FactoryReviewSeverity = typeof FactoryReviewSeverity.Type;

/** One finding from the review report, plus what the human decided about it. */
export const FactoryReviewFinding = Schema.Struct({
  text: TrimmedNonEmptyString,
  detail: Schema.optional(TrimmedString),
  severity: Schema.optional(FactoryReviewSeverity),
  /** The file and line, in the agent's words. */
  location: Schema.optional(TrimmedString),
  posted: Schema.optional(Schema.Boolean),
  /** The human rejected it; it stays listed but is never posted. */
  dismissed: Schema.optional(Schema.Boolean),
  /** The author addressed it, as the agent found on a re-check. */
  resolved: Schema.optional(Schema.Boolean),
  /** The author pushed back and the pushback stands: the agent or the human accepted it. */
  accepted: Schema.optional(Schema.Boolean),
  /** The author pushed back and the agent still disagrees, so the human decides. */
  disputed: Schema.optional(Schema.Boolean),
  /** The link of the review comment on the host, once posted. */
  url: Schema.optional(TrimmedString),
});
export type FactoryReviewFinding = typeof FactoryReviewFinding.Type;

export const FactoryReviewVerdict = Schema.Literals(["approve", "hold", "send-back"]);
export type FactoryReviewVerdict = typeof FactoryReviewVerdict.Type;

export const FactoryReviewCategory = Schema.Struct({
  name: TrimmedNonEmptyString,
  /** Null when the agent could not score the category, so one gap does not drop the report. */
  score: Schema.NullOr(Schema.Number),
  max: Schema.Number,
  evidence: Schema.optional(TrimmedString),
});
export type FactoryReviewCategory = typeof FactoryReviewCategory.Type;

export const FactoryReviewSection = Schema.Struct({
  title: TrimmedNonEmptyString,
  body: TrimmedString,
});
export type FactoryReviewSection = typeof FactoryReviewSection.Type;

/** The scored summary the review agent printed, without the findings. */
export const FactoryReviewReport = Schema.Struct({
  verdict: FactoryReviewVerdict,
  /** Out of 100, when the review scores. */
  score: Schema.optional(Schema.Number),
  headline: Schema.optional(TrimmedString),
  summary: Schema.optional(TrimmedString),
  sections: Schema.optional(Schema.Array(FactoryReviewSection)),
  categories: Schema.optional(Schema.Array(FactoryReviewCategory)),
});
export type FactoryReviewReport = typeof FactoryReviewReport.Type;

export const ThreadFactory = Schema.Struct({
  input: FactoryInput,
  phase: FactoryPhase,
  /** The sentence the agent put after the phase word, or null. */
  summary: Schema.NullOr(TrimmedString),
  startedAt: IsoDateTime,
  /** When the phase last changed. */
  updatedAt: IsoDateTime,
  /** The phase the task was in when it last stopped at a human gate. */
  gatedFrom: Schema.optional(FactoryPhase),
  review: Schema.optional(Schema.NullOr(FactoryReviewMemo)),
  /** The Factory page folder, or null when the task sits below the folders. */
  folderId: Schema.optional(Schema.NullOr(TrimmedNonEmptyString)),
  /** How many times the human sent it to reviewers. Zero until the first review request. */
  reviewRound: Schema.optional(NonNegativeInt),
  /** Also list the thread in the sidebar. Off by default: the Factory page is its home. */
  showInSidebar: Schema.optional(Schema.Boolean),
  /**
   * The pull request this task sleeps behind. The thread is snoozed far ahead while this is
   * set; the server wakes it when that pull request merges.
   */
  blockedBy: Schema.optional(Schema.NullOr(FactoryBlockingPullRequest)),
  /** Review work waiting for the human to start it. Set only while token saving is on. */
  pendingWork: Schema.optional(Schema.NullOr(FactoryPendingWork)),
  /** The human told this task once to ignore CI; the sweep never raises CI on it again. */
  ignoreCi: Schema.optional(Schema.Boolean),
  /**
   * Set when the thread reviews someone else's pull request. It then lives on the Reviewing
   * page instead of the Factory page, and the server only watches its pull request for the end.
   */
  reviewKind: Schema.optional(FactoryReviewKind),
  /**
   * The level a peer review runs at. Absent while the human has not picked one: the agent then
   * recommends one first and waits.
   */
  reviewLevel: Schema.optional(FactoryReviewLevel),
  /** The agent's recommended level, from its first look. Cleared once the level is picked. */
  levelAdvice: Schema.optional(FactoryReviewLevelAdvice),
  /** The findings from the last review report, in order. */
  findings: Schema.optional(Schema.Array(FactoryReviewFinding)),
  /** The last review report the agent printed. */
  report: Schema.optional(FactoryReviewReport),
  /**
   * The pull request head the posted findings were last checked against. The server sends a
   * re-check when the head moves past it. Absent until the first sweep after posting.
   */
  recheckedHeadSha: Schema.optional(TrimmedNonEmptyString),
  /** The pull request activity time the author replies were last checked against. */
  recheckedUpdatedAt: Schema.optional(TrimmedNonEmptyString),
  /**
   * The Slack message a review came from when the input itself is not that message: the
   * server starts one thread per pull request the message names, and these share the origin.
   */
  slackOrigin: Schema.optional(TrimmedNonEmptyString),
  /** The server already started the sibling threads this review listed. */
  siblingsStarted: Schema.optional(Schema.Boolean),
  /** The Slack message was marked approved, so no sibling marks it again. */
  slackApproved: Schema.optional(Schema.Boolean),
});
export type ThreadFactory = typeof ThreadFactory.Type;

/** The fence label of the JSON block a review agent prints. Only that block is parsed. */
const REVIEW_REPORT_FENCE = "review-report";

const ReviewReportBlock = Schema.Struct({
  ...FactoryReviewReport.fields,
  findings: Schema.optional(
    Schema.Array(
      Schema.Struct({
        text: TrimmedNonEmptyString,
        detail: Schema.optional(TrimmedString),
        severity: Schema.optional(FactoryReviewSeverity),
        location: Schema.optional(TrimmedString),
        /** True when the agent already posted it under the auto-post rule. */
        posted: Schema.optional(Schema.Boolean),
        /** True when a re-check found the author addressed it. */
        resolved: Schema.optional(Schema.Boolean),
        accepted: Schema.optional(Schema.Boolean),
        disputed: Schema.optional(Schema.Boolean),
        /** The link of the review comment on the host, once posted. */
        url: Schema.optional(TrimmedString),
      }),
    ),
  ),
});
export type ReviewReportBlock = typeof ReviewReportBlock.Type;

const decodeReviewReportBlock = Schema.decodeUnknownOption(ReviewReportBlock);

const REPORT_BLOCK = /```review-report[^\n]*\n([\s\S]*?)```/gi;

/**
 * Reads the last review report block in an assistant message. Returns null when the message
 * holds none, or none that parses, so a message about something else leaves the stored report
 * alone.
 */
export function parseReviewReport(text: string): ReviewReportBlock | null {
  let found: ReviewReportBlock | null = null;
  for (const match of text.matchAll(REPORT_BLOCK)) {
    let json: unknown;
    try {
      json = JSON.parse(match[1] ?? "");
    } catch {
      continue;
    }
    const decoded = decodeReviewReportBlock(json);
    if (decoded._tag === "Some") found = decoded.value;
  }
  return found;
}

/** The fence label of the JSON block a review agent prints with its level recommendation. */
const REVIEW_LEVEL_FENCE = "review-level";

const decodeReviewLevelAdvice = Schema.decodeUnknownOption(FactoryReviewLevelAdvice);

const LEVEL_BLOCK = /```review-level[^\n]*\n([\s\S]*?)```/gi;

/** Reads the last level recommendation block in an assistant message, or null. */
export function parseReviewLevelAdvice(text: string): FactoryReviewLevelAdvice | null {
  let found: FactoryReviewLevelAdvice | null = null;
  for (const match of text.matchAll(LEVEL_BLOCK)) {
    let json: unknown;
    try {
      json = JSON.parse(match[1] ?? "");
    } catch {
      continue;
    }
    const decoded = decodeReviewLevelAdvice(json);
    if (decoded._tag === "Some") found = decoded.value;
  }
  return found;
}

/** The message that picks the level of a peer review the agent recommended one for. */
export function buildReviewLevelMessage(level: FactoryReviewLevel): string {
  return `I pick the ${level} level. Run the peer review at that level now, with the reviewers the skill names for it, and ask no more about the level. Then follow the rules of my first message: end with the ${REVIEW_REPORT_FENCE} block and print "${FACTORY_PHASE_MARKER} human-gate".`;
}

/** The new list, keeping the marks of every finding whose text did not change. */
export function mergeReviewFindings(
  current: ReadonlyArray<FactoryReviewFinding> | undefined,
  next: ReadonlyArray<Omit<FactoryReviewFinding, "dismissed">>,
): ReadonlyArray<FactoryReviewFinding> {
  const marks = new Map((current ?? []).map((f) => [f.text, f]));
  return next.map(({ posted, resolved, accepted, disputed, url, ...finding }) => {
    const mark = marks.get(finding.text);
    const link = url ?? mark?.url;
    return {
      ...finding,
      ...(posted === true || mark?.posted === true ? { posted: true } : {}),
      ...(mark?.dismissed === true ? { dismissed: true } : {}),
      ...(resolved === true || mark?.resolved === true ? { resolved: true } : {}),
      ...(accepted === true || mark?.accepted === true ? { accepted: true } : {}),
      ...(disputed === true || (disputed === undefined && mark?.disputed === true)
        ? { disputed: true }
        : {}),
      ...(link === undefined ? {} : { url: link }),
    };
  });
}

/** A finding nobody has acted on yet: not posted, not dismissed, not addressed. */
export function isReviewFindingOpen(finding: FactoryReviewFinding): boolean {
  return finding.posted !== true && finding.dismissed !== true && finding.resolved !== true;
}

/** A posted finding the author still has to address. */
export function isReviewFindingWithAuthor(finding: FactoryReviewFinding): boolean {
  return (
    finding.posted === true &&
    finding.dismissed !== true &&
    finding.resolved !== true &&
    finding.accepted !== true &&
    finding.disputed !== true
  );
}

/**
 * The phase of a review after the human acted on findings: with the author while a posted
 * finding is unaddressed, else back with the human.
 */
export function reviewPhaseAfterFindings(
  findings: ReadonlyArray<FactoryReviewFinding>,
): "under-review" | "human-gate" {
  return findings.some(isReviewFindingWithAuthor) ? "under-review" : "human-gate";
}

/**
 * The message the server sends when the author pushed, or replied without a push, after
 * findings were posted.
 */
export function buildReviewRecheckMessage(
  findings: ReadonlyArray<FactoryReviewFinding>,
  reason: "push" | "replies" = "push",
): string {
  return [
    reason === "push"
      ? "The author pushed new commits. Re-check each posted finding below against the new head and the author's replies."
      : "The author replied on the pull request without a push. Read the author's replies on each posted finding below.",
    ...findings.map(
      (finding) => `- ${finding.text}${finding.location ? ` (${finding.location})` : ""}`,
    ),
    "For each finding the author addressed, reply on its review thread that it is resolved and resolve the thread.",
    "For each finding the author pushed back on: when the pushback is fair, resolve the thread without a reply; when you still disagree, reply nothing and leave the thread open, the human decides.",
    "For each finding with no fix and no pushback, reply with what is still missing.",
    `Print the report block again: keep "posted": true, add "url": the link of each finding's review comment, add "resolved": true on the addressed findings, "accepted": true on the fair pushbacks, "disputed": true on the pushbacks you still disagree with, and add any new finding new commits introduced. If no posted finding waits on the author any more, print "${FACTORY_PHASE_MARKER} human-gate"; otherwise print "${FACTORY_PHASE_MARKER} under-review".`,
  ].join("\n");
}

/** The message that closes the review threads of findings the human accepted a pushback on. */
export function buildReviewAcceptMessage(findings: ReadonlyArray<FactoryReviewFinding>): string {
  return [
    "The human accepted the author's pushback on these findings. Resolve the review thread of each one on the pull request without a reply. Change nothing else and print no phase marker.",
    ...findings.map(
      (finding) => `- ${finding.text}${finding.location ? ` (${finding.location})` : ""}`,
    ),
  ].join("\n");
}

/** Which findings the review agent posts on its own, right after the report. */
export const ReviewAutoPost = Schema.Literals(["off", "block", "should", "all"]);
export type ReviewAutoPost = typeof ReviewAutoPost.Type;

/** The severities the auto-post setting covers, or null when it is off. */
function autoPostSeverities(mode: ReviewAutoPost): ReadonlyArray<FactoryReviewSeverity> | null {
  switch (mode) {
    case "off":
      return null;
    case "block":
      return ["block"];
    case "should":
      return ["block", "should"];
    case "all":
      return ["block", "should", "nit"];
  }
}

/** The rule added to a review prompt when auto-post is on. */
function reviewAutoPostRule(mode: ReviewAutoPost): string | null {
  const severities = autoPostSeverities(mode);
  if (severities === null) return null;
  return `- Auto-post rule: right after you print the report block, post every finding with severity ${severities.map((s) => `"${s}"`).join(" or ")} as a review comment on the pull request without asking me, and do the Slack step for posted findings. Print the report block once more with "posted": true on each finding you posted, then print "${FACTORY_PHASE_MARKER} under-review" instead of human-gate. Leave the other findings unposted. If nothing matched, post nothing and print human-gate as usual.`;
}

/**
 * The rule that settles the level of a peer review. Without a chosen level the agent does only
 * the skill's first step, recommends one, and stops for the human.
 */
function reviewLevelRule(level: FactoryReviewLevel | undefined): string {
  if (level !== undefined) {
    return `- Level rule: run the peer review at the ${level} level. I chose it, so skip the level question and launch the reviewers the skill names for that level.`;
  }
  return `- Level rule: before any reviewer starts, do only the skill's "Pick the level" step: what the pull request does, its size and risk, the quality of its self-review, and the level you recommend. Print it as one fenced code block labelled ${REVIEW_LEVEL_FENCE} that holds one JSON object: {"level": "light" | "medium" | "full", "reason": one sentence, "summary": that summary as short markdown}. Then print "${FACTORY_PHASE_MARKER} human-gate" on its own line and stop. I pick the level on the page and tell you; run the review at that level then.`;
}

/**
 * The first message of a review: the template with the input, the level rule for a peer
 * review, plus the auto-post rule when on.
 */
export function renderReviewPrompt(
  template: string,
  input: FactoryInput,
  autoPost: ReviewAutoPost,
  options: {
    readonly slackOrigin?: string;
    /** Only a peer review has a level; a quick review passes nothing. */
    readonly level?: FactoryReviewLevel | "auto";
  } = {},
): string {
  const rule = reviewAutoPostRule(autoPost);
  const rendered = renderFactoryPrompt(template, input);
  return [
    rendered,
    options.level === undefined
      ? null
      : reviewLevelRule(options.level === "auto" ? undefined : options.level),
    rule,
    options.slackOrigin === undefined ? null : reviewSiblingNote(options.slackOrigin),
  ]
    .filter((part) => part !== null)
    .join("\n");
}

/** The line an agent prints when it enters a phase. Only this line is parsed. */
export const FACTORY_PHASE_MARKER = "FACTORY PHASE:";

/** The line a review agent prints when its Slack message names more than one pull request. */
const REVIEW_PULL_REQUESTS_MARKER = "REVIEW PULL REQUESTS:";

/** The line a factory agent prints when the human tells it to ignore CI for the whole task. */
export const FACTORY_IGNORE_CI_MARKER = "FACTORY IGNORE CI";

const IGNORE_CI_LINE = /^\s*(?:[*_`#>\-\s]*)FACTORY IGNORE CI\b/i;

/** Whether the message carries the ignore-CI marker line. */
export function hasFactoryIgnoreCiMarker(text: string): boolean {
  return text.split(/\r?\n/).some((line) => IGNORE_CI_LINE.test(line));
}

/**
 * Commit signing fails only on the developer's machine, and only they can fix it. A partial
 * push would leave the pull request half updated, so the agent pushes nothing and stops.
 */
export const FACTORY_SIGNING_RULE = `If a commit fails to sign, push nothing from this round, not even the commits that signed. The cause is always local, and only I can fix it. Do not turn signing off or work around it. Leave the changes in place, print "${FACTORY_PHASE_MARKER} human-gate", and ask me to fix commit signing.`;

const MARKER_LINE = /^\s*(?:[*_`#>\-\s]*)FACTORY PHASE:\s*([a-z-]+)\b[\s:*_`–-]*(.*?)[\s*_`]*$/i;

/**
 * Reads the last phase marker in an assistant message. Markdown emphasis and list markers
 * around the line are ignored. Returns null when no line names a known phase.
 */
export function parseFactoryPhaseMarker(
  text: string,
): { phase: FactoryPhase; summary: string | null } | null {
  let found: { phase: FactoryPhase; summary: string | null } | null = null;
  for (const line of text.split(/\r?\n/)) {
    const match = MARKER_LINE.exec(line);
    if (!match) continue;
    const word = match[1]?.toLowerCase();
    const phase = FACTORY_PHASES.find((candidate) => candidate === word);
    if (!phase) continue;
    const summary = match[2]?.trim() ?? "";
    found = { phase, summary: summary.length > 0 ? summary : null };
  }
  return found;
}

/** Reads the kind of a factory input from the text the user typed. */
export function classifyFactoryInput(text: string): FactoryInput | null {
  const value = text.trim();
  if (value.length === 0) return null;
  let url: URL | null = null;
  try {
    url = new URL(value);
  } catch {
    url = null;
  }
  if (url && url.protocol === "https:") {
    if (url.hostname === "github.com" && /^\/[^/]+\/[^/]+\/issues\/\d+/.test(url.pathname)) {
      return { kind: "github-issue", value };
    }
    if (url.hostname === "github.com" && /^\/[^/]+\/[^/]+\/pull\/\d+/.test(url.pathname)) {
      return { kind: "pull-request", value };
    }
    if (url.hostname === "www.notion.so" || url.hostname.endsWith(".notion.site")) {
      return { kind: "notion-page", value };
    }
  }
  return { kind: "free-text", value };
}

/**
 * The GitHub `owner/repo` the input points at, or null. Issue and pull request URLs name it
 * outright; free text that starts with any GitHub URL, such as a file link, names it too.
 */
export function factoryInputRepository(input: FactoryInput): string | null {
  if (input.kind === "notion-page") return null;
  const match = /^https:\/\/github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:[/?#\s]|$)/.exec(
    input.value,
  );
  if (!match) return null;
  return `${match[1]}/${match[2]}`.toLowerCase();
}

/**
 * The first message of a factory task. `{{input}}` is replaced with the task input. Stored in
 * server settings so the text can be tuned without a release.
 */
export const DEFAULT_FACTORY_PROMPT_TEMPLATE = `Run the code-factory flow on this task without waiting for me between phases.

Task:
{{input}}

Rules:
- Load the darkfactory skill and follow it. Size the task first. A small and easy task may skip the product spec and the implementation spec.
- Work on a branch in this worktree. Open a pull request when the implementation is ready.
- At the end of each phase, write a short report: what was done, what was considered and rejected, which agents and models ran, and at what effort. Choose the format yourself. Post the report as a comment under the pull request once one exists. Earlier reports go under the pull request as soon as it opens.
- Each time you enter a phase, print one line on its own that starts with "${FACTORY_PHASE_MARKER}" followed by the phase word and one sentence. The phase words are: ${FACTORY_PHASES.join(", ")}. Example: "${FACTORY_PHASE_MARKER} review Three reviewers read the diff."
- Ask me a question only when the flow needs a human decision. Print "${FACTORY_PHASE_MARKER} human-gate" before you ask.
- ${FACTORY_SIGNING_RULE}
- Print "${FACTORY_PHASE_MARKER} done" with the pull request link as the last line when the flow ends.`;

/**
 * The task text for an existing thread added to the factory by hand, rendered into the
 * prompt template. The agent works out where the thread stands instead of starting over.
 */
export const FACTORY_JOIN_TASK = `The work already done in this thread. Do not start over.
First decide which phase the work is in: read this conversation, the branch, and any pull request. Print the marker line for that phase with one sentence.
If the phase is unclear, print "${FACTORY_PHASE_MARKER} human-gate" and ask me.
Then continue the flow from that phase.`;

const REVIEW_COMMON_RULES = `Rules:
- Use the Slack connector, not a web app. If the input is a Slack link, read the message, react to it with :eyes:, and take the pull request link from it. If that message names more than one pull request, print one line "${REVIEW_PULL_REQUESTS_MARKER} <url> <url> ..." with every pull request URL in it, then review only the first one here; the others get their own threads. If the input is a pull request link, skip every Slack step unless a note below names a Slack message.
- Do not check out the repository. Read the pull request with gh and the pull request tools.
- Post nothing on the pull request until I tell you to.
- End the review with one fenced code block labelled ${REVIEW_REPORT_FENCE} that holds one JSON object: {"verdict": "approve" | "hold" | "send-back", "score": 0-100 or omit, "headline": one sentence, "summary": one short paragraph, "sections": [{"title", "body"}] for the rest of the report such as the business rationale, "categories": [{"name", "score", "max", "evidence"}] when the review scores categories, "findings": [{"text": one or two sentences, "detail": the longer explanation, "severity": "block" | "should" | "nit", "location": "file:line" when it applies}]}. Put every finding you would post in "findings". The page reads only this block, so put the whole report in it. Then print "${FACTORY_PHASE_MARKER} human-gate" on its own line and stop.
- When I tell you to post findings, post the ones I name as review comments on the pull request. If the input was a Slack link, reply in that Slack thread with only "<@author> Commented <pull request URL|PR#XY>", where the author is the person who wrote the Slack message. Use the mention syntax <@U…> only with the real Slack user id from the Slack tool; without that id write the plain name. No summary. Then print "${FACTORY_PHASE_MARKER} under-review": the pull request now waits on its author. I will tell you when to re-check.
- When I tell you to approve, approve the pull request. If the input was a Slack link, reply in that Slack thread with only "<@author> Approved <pull request URL|PR#XY>", same syntax. Do not react on the original message yet: I tell you when every pull request in it is approved. Then print "${FACTORY_PHASE_MARKER} done".
- Once you know the pull request, link it to this thread with the link_pull_request tool, and regenerate the title of this thread. The link is how the page follows the pull request.`;

/** The first message of a peer review. `{{input}}` is the pull request or Slack link. */
export const DEFAULT_REVIEW_PROMPT_TEMPLATE = `Review the pull request below for me. Print "${FACTORY_PHASE_MARKER} review" first.

Input:
{{input}}

Load the bitsafe code-review skill and run its peer review flow, the Factory Review, on the pull request, at the level the rules below settle. Do not build an HTML page; put every code finding into the report block instead. If the pull request description shows that no self-review ran, say so in the report. Apart from the skill, answer this question too: does this change have a business rationale, such as a Notion task, or a strong technical gain? Take a step back: does this change make sense to do at all? Include the answer in the review. In the report block, put the goal score in "categories" as {"name": "Goal", "score", "max": 10} next to the five factory categories, and keep "score" the overall factory score.

${REVIEW_COMMON_RULES}`;

/** The first message of a quick review. `{{input}}` is the pull request or Slack link. */
export const DEFAULT_QUICK_REVIEW_PROMPT_TEMPLATE = `Do a quick review of the pull request below for me. Print "${FACTORY_PHASE_MARKER} review" first.

Input:
{{input}}

No skill is needed. Check that the pull request does what its description claims, look for anything malicious or weird, and look for clear issues.

${REVIEW_COMMON_RULES}`;

export function renderFactoryPrompt(template: string, input: FactoryInput): string {
  return template.replace(/\{\{\s*input\s*\}\}/g, input.value);
}

/** The Slack message a review answers to, whether as its input or through its siblings. */
export function reviewSlackOrigin(factory: ThreadFactory): string | null {
  if (factory.slackOrigin !== undefined) return factory.slackOrigin;
  return parseSlackThreadUrl(factory.input.value) === null ? null : factory.input.value;
}

/** Every pull request URL on the marker line, in the order printed; null without the line. */
export function parseReviewPullRequests(text: string): ReadonlyArray<string> | null {
  const line = text
    .split("\n")
    .map((candidate) => candidate.trim())
    .reverse()
    .find((candidate) => candidate.startsWith(REVIEW_PULL_REQUESTS_MARKER));
  if (line === undefined) return null;
  const urls = line
    .slice(REVIEW_PULL_REQUESTS_MARKER.length)
    .split(/[\s,]+/)
    .map((url) => url.replace(/^<|[>.,;]+$/g, ""))
    .filter((url) => /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+/.test(url));
  return [...new Set(urls)];
}

/** Tells a review thread its pull request came from a Slack message another thread opened. */
function reviewSiblingNote(slackOrigin: string): string {
  return `This pull request is one of several in the Slack message ${slackOrigin}. Do the Slack steps in that message's thread, but do not react with :eyes: on it; the first review already did.`;
}

/** Tells the last approving thread that the whole Slack message is approved. */
export function buildReviewAllApprovedMessage(slackOrigin: string): string {
  return `Every pull request in the Slack message ${slackOrigin} is approved now. React on that original message with :white_check_mark:. Then print "${FACTORY_PHASE_MARKER} done" again.`;
}
