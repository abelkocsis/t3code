/**
 * The server's view of incident.io: open pages, open and recent incidents. It is read through
 * the incident.io connector of a Claude account on this server (see `ClaudeIncidentIo`), so the
 * poll is a Claude run and costs tokens. The loop sleeps five minutes while nothing is open and
 * one minute while something is; the page and the Acknowledge button refresh on demand.
 */
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import type * as Scope from "effect/Scope";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";

import {
  EMPTY_INCIDENT_SNAPSHOT,
  INCIDENT_PAGE_URGENCY,
  IncidentError,
  IncidentEscalation,
  IncidentRecord,
  incidentAttention,
  type IncidentSnapshot,
} from "@t3tools/contracts";

import * as ProviderInstanceRegistry from "../provider/ProviderInstanceRegistry.ts";
import { forkParked } from "../serverActivation.ts";

const IDLE_POLL_MS = 5 * 60_000;
const HOT_POLL_MS = 60_000;
/** Enough history for the "Past incidents" list without paging. */
const INCIDENT_PAGE_SIZE = 25;

const ESCALATION_LIST_TOOL = "mcp__claude_ai_incident_io__escalation_list";
const INCIDENT_LIST_TOOL = "mcp__claude_ai_incident_io__incident_list";
const ESCALATION_RESPOND_TOOL = "mcp__claude_ai_incident_io__escalation_respond";
const IDENTITY_TOOL = "mcp__claude_ai_incident_io__identity_show";
const INCIDENT_UPDATE_TOOL = "mcp__claude_ai_incident_io__incident_update";

const ReadAnswer = Schema.Struct({
  connected: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
  escalations: Schema.Array(IncidentEscalation),
  incidents: Schema.Array(IncidentRecord),
});
const decodeReadAnswer = Schema.decodeUnknownEffect(ReadAnswer);

const READ_JSON_SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    connected: { type: "boolean" },
    error: { type: ["string", "null"] },
    escalations: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          title: { type: "string" },
          status: { type: "string", enum: ["pending", "triggered", "acked"] },
          urgency: { type: "string" },
          createdAt: { type: "string" },
          ackedBy: { type: ["string", "null"] },
          incidentReference: { type: ["string", "null"] },
        },
        required: ["id", "title", "status", "urgency", "createdAt", "ackedBy", "incidentReference"],
        additionalProperties: false,
      },
    },
    incidents: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          reference: { type: "string" },
          name: { type: "string" },
          statusCategory: {
            type: "string",
            enum: ["triage", "active", "paused", "post-incident", "closed"],
          },
          statusName: { type: "string" },
          severity: { type: ["string", "null"] },
          summary: { type: ["string", "null"] },
          lead: { type: ["string", "null"] },
          createdAt: { type: "string" },
          updatedAt: { type: "string" },
          permalink: { type: "string" },
          slackChannelUrl: { type: ["string", "null"] },
        },
        required: [
          "id",
          "reference",
          "name",
          "statusCategory",
          "statusName",
          "severity",
          "summary",
          "lead",
          "createdAt",
          "updatedAt",
          "permalink",
          "slackChannelUrl",
        ],
        additionalProperties: false,
      },
    },
  },
  required: ["connected", "error", "escalations", "incidents"],
  additionalProperties: false,
});

const READ_PROMPT = [
  "Read the current state of incident.io and answer with the JSON shape you were given. Change nothing.",
  `1. Call ${ESCALATION_LIST_TOOL} once with status ["pending","triggered","acked"] and page_size 50.`,
  `2. Call ${INCIDENT_LIST_TOOL} once with mode ["standard"], status_category ["triage","active","paused","post-incident","closed"], include ["summary","roles"], page_size ${INCIDENT_PAGE_SIZE}, include_total_count false.`,
  "If either tool does not exist or you are not allowed to call it, answer with connected false and say why in error. Otherwise connected is true and error is null.",
  "escalations: one entry per result of step 1. id, title, status, urgency is the urgency name, createdAt is created_at, ackedBy is the acker's name or null, incidentReference is the linked incident reference such as INC-12 or null.",
  "incidents: one entry per result of step 2, newest first. id, reference, name, statusCategory is status.category, statusName is status.name, severity is the severity name or null, summary or null, lead is the Incident Lead's name or null, createdAt, updatedAt, permalink, slackChannelUrl is chat_channel_url or null.",
  "Copy values exactly. Do not invent entries. Do not call any other tool.",
].join("\n");

const MuteRow = Schema.Struct({ incident_id: Schema.String });
const decodeMuteRows = Schema.decodeUnknownEffect(Schema.Array(MuteRow));

const WriteAnswer = Schema.Struct({
  done: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
});
const decodeWriteAnswer = Schema.decodeUnknownEffect(WriteAnswer);
const WRITE_JSON_SCHEMA = JSON.stringify({
  type: "object",
  properties: { done: { type: "boolean" }, error: { type: ["string", "null"] } },
  required: ["done", "error"],
  additionalProperties: false,
});

export class IncidentService extends Context.Service<
  IncidentService,
  {
    /** The current snapshot first, then every change, for as long as the stream is read. */
    readonly subscribe: Stream.Stream<IncidentSnapshot, IncidentError>;
    readonly refresh: () => Effect.Effect<IncidentSnapshot, IncidentError>;
    readonly acknowledge: (escalationId: string) => Effect.Effect<IncidentSnapshot, IncidentError>;
    readonly assignLead: (incidentId: string) => Effect.Effect<IncidentSnapshot, IncidentError>;
    /** Mutes or unmutes one incident in T3 Code only; incident.io is not told. */
    readonly setMuted: (
      incidentId: string,
      muted: boolean,
    ) => Effect.Effect<IncidentSnapshot, IncidentError>;
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
  }
>()("t3/incident/IncidentService") {}

const make = Effect.gen(function* () {
  const registry = yield* ProviderInstanceRegistry.ProviderInstanceRegistry;
  const sql = yield* SqlClient.SqlClient;
  const mutedIncidentIds = yield* sql`SELECT incident_id FROM fork_incident_mute`.pipe(
    Effect.flatMap(decodeMuteRows),
    Effect.map((rows) => rows.map((row) => row.incident_id)),
    Effect.orDie,
  );
  const state = yield* Ref.make<IncidentSnapshot>({
    ...EMPTY_INCIDENT_SNAPSHOT,
    mutedIncidentIds,
  });
  const changes = yield* PubSub.unbounded<IncidentSnapshot>();
  // One Claude run at a time: a refresh during a refresh waits and then reads the fresh state.
  const gate = yield* Semaphore.make(1);

  const publish = (snapshot: IncidentSnapshot) =>
    Ref.set(state, snapshot).pipe(Effect.andThen(PubSub.publish(changes, snapshot)));

  const connector = Effect.gen(function* () {
    const instances = yield* registry.listInstances;
    const instance = instances.find(
      (candidate) => candidate.enabled && candidate.queryIncidentIo !== undefined,
    );
    if (instance?.queryIncidentIo === undefined) {
      return yield* new IncidentError({
        reason: "unavailable",
        detail: "No enabled Claude provider on this server can reach incident.io.",
      });
    }
    return instance.queryIncidentIo;
  });

  const read = Effect.fn("IncidentService.read")(function* () {
    const query = yield* connector;
    const answer = yield* query({
      prompt: READ_PROMPT,
      allowedTools: [ESCALATION_LIST_TOOL, INCIDENT_LIST_TOOL],
      jsonSchema: READ_JSON_SCHEMA,
    }).pipe(
      Effect.flatMap(decodeReadAnswer),
      Effect.mapError(
        (cause) =>
          new IncidentError({
            reason: "failed",
            detail: cause instanceof Error ? cause.message : String(cause),
          }),
      ),
    );
    const fetchedAt = DateTime.formatIso(yield* DateTime.now);
    const previous = yield* Ref.get(state);
    if (!answer.connected) {
      return {
        ...EMPTY_INCIDENT_SNAPSHOT,
        status: "not_connected" as const,
        detail: answer.error,
        fetchedAt,
        mutedIncidentIds: previous.mutedIncidentIds,
      };
    }
    return {
      status: "ok" as const,
      detail: null,
      fetchedAt,
      // Only P1 pages count for this team; see INCIDENT_PAGE_URGENCY.
      escalations: answer.escalations.filter(
        (escalation) => escalation.urgency === INCIDENT_PAGE_URGENCY,
      ),
      incidents: answer.incidents,
      mutedIncidentIds: previous.mutedIncidentIds,
    } satisfies IncidentSnapshot;
  });

  // A failed read keeps the last rows on screen and only changes the status line.
  const refresh: IncidentService["Service"]["refresh"] = Effect.fn("IncidentService.refresh")(
    function* () {
      const snapshot = yield* read().pipe(
        Effect.catchTags({
          IncidentError: (error) =>
            Ref.get(state).pipe(
              Effect.map((previous): IncidentSnapshot => ({
                ...previous,
                status: "error",
                detail: error.detail,
              })),
            ),
        }),
      );
      yield* publish(snapshot);
      return snapshot;
    },
    gate.withPermits(1),
  );

  const write = Effect.fn("IncidentService.write")(function* (
    prompt: string,
    tools: ReadonlyArray<string>,
  ) {
    const query = yield* connector;
    const answer = yield* query({
      prompt,
      allowedTools: tools,
      jsonSchema: WRITE_JSON_SCHEMA,
    }).pipe(
      Effect.flatMap(decodeWriteAnswer),
      Effect.mapError(
        (cause) =>
          new IncidentError({
            reason: "failed",
            detail: cause instanceof Error ? cause.message : String(cause),
          }),
      ),
    );
    if (!answer.done) {
      return yield* new IncidentError({
        reason: "failed",
        detail: answer.error ?? "incident.io did not confirm the change.",
      });
    }
  });

  const acknowledge: IncidentService["Service"]["acknowledge"] = Effect.fn(
    "IncidentService.acknowledge",
  )(function* (escalationId) {
    yield* write(
      [
        `Acknowledge one incident.io page by calling ${ESCALATION_RESPOND_TOOL} exactly once with id "${escalationId}" and response "ack".`,
        "Then answer with done true when the returned escalation status is acked, otherwise done false and the reason in error. Do not call any other tool.",
      ].join("\n"),
      [ESCALATION_RESPOND_TOOL],
    );
    return yield* refresh();
  });

  const assignLead: IncidentService["Service"]["assignLead"] = Effect.fn(
    "IncidentService.assignLead",
  )(function* (incidentId) {
    yield* write(
      [
        `Make the signed-in user the Incident Lead of one incident.io incident.`,
        `1. Call ${IDENTITY_TOOL} once and take user.id.`,
        `2. Call ${INCIDENT_UPDATE_TOOL} exactly once with incident_id "${incidentId}" and role_assignments [{"role":"Incident Lead","user_id":"<that id>"}]. Set nothing else.`,
        'Answer with done true when the result carries "incident", otherwise done false and the reason in error. Do not call any other tool.',
      ].join("\n"),
      [IDENTITY_TOOL, INCIDENT_UPDATE_TOOL],
    );
    return yield* refresh();
  });

  const setMuted: IncidentService["Service"]["setMuted"] = Effect.fn("IncidentService.setMuted")(
    function* (incidentId, muted) {
      const mutedAt = DateTime.formatIso(yield* DateTime.now);
      yield* (
        muted
          ? sql`INSERT OR IGNORE INTO fork_incident_mute (incident_id, muted_at) VALUES (${incidentId}, ${mutedAt})`
          : sql`DELETE FROM fork_incident_mute WHERE incident_id = ${incidentId}`
      ).pipe(
        Effect.mapError((cause) => new IncidentError({ reason: "failed", detail: cause.message })),
      );
      const previous = yield* Ref.get(state);
      const rest = previous.mutedIncidentIds.filter((id) => id !== incidentId);
      const snapshot: IncidentSnapshot = {
        ...previous,
        mutedIncidentIds: muted ? [...rest, incidentId] : rest,
      };
      yield* publish(snapshot);
      return snapshot;
    },
  );

  // Subscribe before reading the state so a refresh between the two still arrives.
  const subscribe = Stream.unwrap(
    PubSub.subscribe(changes).pipe(
      Effect.map((subscription) =>
        Stream.concat(Stream.fromEffect(Ref.get(state)), Stream.fromSubscription(subscription)),
      ),
    ),
  );

  const start: IncidentService["Service"]["start"] = Effect.fn("IncidentService.start")(
    function* () {
      yield* forkParked(
        Effect.gen(function* () {
          while (true) {
            const snapshot = yield* refresh().pipe(
              Effect.catchCause((cause) =>
                Effect.logWarning("incident poll failed", { cause: Cause.pretty(cause) }).pipe(
                  Effect.andThen(Ref.get(state)),
                ),
              ),
            );
            const hot = incidentAttention(snapshot) !== "none";
            yield* Effect.sleep(hot ? HOT_POLL_MS : IDLE_POLL_MS);
          }
        }),
      );
    },
  );

  return IncidentService.of({ subscribe, refresh, acknowledge, assignLead, setMuted, start });
});

export const layer = Layer.effect(IncidentService, make);
