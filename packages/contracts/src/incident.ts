/**
 * incident.io, read through the Claude account's incident.io connector. T3 holds no
 * incident.io credentials: a headless Claude run on the server calls the connector's tools and
 * hands back the rows below. Only P1 pages ("Urgent") count; the rest is noise for this team.
 */
import * as Schema from "effect/Schema";

import { ThreadId } from "./baseSchemas.ts";

/** A page (incident.io "escalation") that still needs a human or was just acked. */
export const IncidentEscalation = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  /** pending and triggered need an ack; acked is handled. */
  status: Schema.Literals(["pending", "triggered", "acked"]),
  urgency: Schema.String,
  createdAt: Schema.String,
  ackedBy: Schema.NullOr(Schema.String),
  /** The incident the page belongs to, when one exists; a bare alert page has none. */
  incidentReference: Schema.NullOr(Schema.String),
});
export type IncidentEscalation = typeof IncidentEscalation.Type;

export const IncidentStatusCategory = Schema.Literals([
  "triage",
  "active",
  "paused",
  "post-incident",
  "closed",
]);
export type IncidentStatusCategory = typeof IncidentStatusCategory.Type;

export const IncidentRecord = Schema.Struct({
  id: Schema.String,
  /** INC-12 */
  reference: Schema.String,
  name: Schema.String,
  statusCategory: IncidentStatusCategory,
  statusName: Schema.String,
  severity: Schema.NullOr(Schema.String),
  summary: Schema.NullOr(Schema.String),
  lead: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  updatedAt: Schema.String,
  permalink: Schema.String,
  /** The incident's Slack channel, as incident.io reports it. */
  slackChannelUrl: Schema.NullOr(Schema.String),
});
export type IncidentRecord = typeof IncidentRecord.Type;

/**
 * What the server knows right now. `not_connected` means the Claude account has no incident.io
 * connector; the page then tells the user how to turn one on.
 */
export const IncidentSnapshot = Schema.Struct({
  status: Schema.Literals(["idle", "loading", "ok", "not_connected", "error"]),
  detail: Schema.NullOr(Schema.String),
  fetchedAt: Schema.NullOr(Schema.String),
  escalations: Schema.Array(IncidentEscalation),
  incidents: Schema.Array(IncidentRecord),
  /** Incidents the user muted in T3 Code: listed, but never highlighted or announced. */
  mutedIncidentIds: Schema.Array(Schema.String),
});
export type IncidentSnapshot = typeof IncidentSnapshot.Type;

export const EMPTY_INCIDENT_SNAPSHOT: IncidentSnapshot = {
  status: "idle",
  detail: null,
  fetchedAt: null,
  escalations: [],
  incidents: [],
  mutedIncidentIds: [],
};

export const IncidentSubscribeInput = Schema.Struct({});
export const IncidentRefreshInput = Schema.Struct({});
export const IncidentAcknowledgeInput = Schema.Struct({ escalationId: Schema.String });
export type IncidentAcknowledgeInput = typeof IncidentAcknowledgeInput.Type;
export const IncidentAssignLeadInput = Schema.Struct({ incidentId: Schema.String });
export type IncidentAssignLeadInput = typeof IncidentAssignLeadInput.Type;
export const IncidentSetMutedInput = Schema.Struct({
  incidentId: Schema.String,
  muted: Schema.Boolean,
});
export type IncidentSetMutedInput = typeof IncidentSetMutedInput.Type;

export class IncidentError extends Schema.TaggedError<IncidentError>()("IncidentError", {
  reason: Schema.Literals(["unavailable", "not_connected", "failed"]),
  detail: Schema.String,
}) {}

/** The incident a thread works on, stored in the fork's thread state. */
export const ThreadIncident = Schema.Struct({
  incidentId: Schema.String,
  reference: Schema.String,
  name: Schema.String,
  permalink: Schema.String,
  slackChannelUrl: Schema.NullOr(Schema.String),
  startedAt: Schema.String,
});
export type ThreadIncident = typeof ThreadIncident.Type;

export const ForkThreadSetIncidentInput = Schema.Struct({
  threadId: ThreadId,
  /** Null unlinks the thread from its incident. */
  incident: Schema.NullOr(ThreadIncident),
});
export type ForkThreadSetIncidentInput = typeof ForkThreadSetIncidentInput.Type;

/** Only pages at this incident.io urgency count. BitSafe maps SigNoz P1 to it. */
export const INCIDENT_PAGE_URGENCY = "Urgent";

const OPEN_INCIDENT_CATEGORIES: ReadonlyArray<IncidentStatusCategory> = [
  "triage",
  "active",
  "paused",
];

export function isOpenIncident(incident: IncidentRecord): boolean {
  return OPEN_INCIDENT_CATEGORIES.includes(incident.statusCategory);
}

export function isMutedIncident(snapshot: IncidentSnapshot, incident: IncidentRecord): boolean {
  return snapshot.mutedIncidentIds.includes(incident.id);
}

/** The pages that still deserve attention: a page of a muted incident does not. */
export function attentionEscalations(
  snapshot: IncidentSnapshot,
): ReadonlyArray<IncidentEscalation> {
  const mutedReferences = new Set(
    snapshot.incidents
      .filter((incident) => isMutedIncident(snapshot, incident))
      .map((incident) => incident.reference),
  );
  return snapshot.escalations.filter(
    (escalation) =>
      escalation.incidentReference === null || !mutedReferences.has(escalation.incidentReference),
  );
}

export type IncidentAttention = "none" | "ongoing" | "unacknowledged";

/** Red for a page nobody acked, orange for anything still open, none otherwise. */
export function incidentAttention(snapshot: IncidentSnapshot): IncidentAttention {
  const escalations = attentionEscalations(snapshot);
  if (escalations.some((escalation) => escalation.status !== "acked")) {
    return "unacknowledged";
  }
  if (
    escalations.length > 0 ||
    snapshot.incidents.some(
      (incident) => isOpenIncident(incident) && !isMutedIncident(snapshot, incident),
    )
  ) {
    return "ongoing";
  }
  return "none";
}

/**
 * The first message of an incident thread. `{{incident}}` is replaced with the incident facts
 * and `{{slack}}` with the Slack channel link, or "none" when incident.io reports no channel.
 */
export const DEFAULT_INCIDENT_PROMPT_TEMPLATE = `You are helping me respond to a live incident.

Incident:
{{incident}}
Slack channel: {{slack}}

Rules:
- Load the bitsafe on-call-runbook skill and follow its three rules: never apply a destructive fix, restore the service another way, record every change and every false alarm.
- Load the incident.io "incidents" skill through the incident.io connector (skill_list, then skill_show) before the first incident.io tool call.
- Read the incident with incident_show and its timeline. Read the Slack channel with the Slack connector before you act, so you know what the team already did.
- Investigate with the SigNoz, Kubernetes and database MCP servers. Run read-only commands only; show me each state-changing command with its reason and undo, and let me run it.
- Post a short update to the Slack channel and as an incident update (incident_update with a message) whenever you learn something the team needs: a cause, a fix, a false alarm. Write in plain sentences.
- Do not resolve or close the incident yourself. Tell me when you think it is time.`;

export function renderIncidentPrompt(template: string, incident: IncidentRecord): string {
  const facts = [
    `${incident.reference}: ${incident.name}`,
    `Status: ${incident.statusName}`,
    incident.severity === null ? null : `Severity: ${incident.severity}`,
    incident.lead === null ? null : `Incident lead: ${incident.lead}`,
    incident.summary === null ? null : `Summary: ${incident.summary}`,
    `Link: ${incident.permalink}`,
  ]
    .filter((line) => line !== null)
    .join("\n");
  return template
    .replaceAll("{{incident}}", facts)
    .replaceAll("{{slack}}", incident.slackChannelUrl ?? "none");
}
