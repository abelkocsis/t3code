import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  ProviderDriverKind,
  incidentAttention,
  isMutedIncident,
  isOpenIncident,
  type EnvironmentId,
  type IncidentEscalation,
  type IncidentRecord,
  type ModelSelection,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import {
  BellIcon,
  BellOffIcon,
  CircleAlertIcon,
  ExternalLinkIcon,
  MessageSquareIcon,
  RefreshCwIcon,
  UserRoundCheckIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { isElectron } from "../../env";
import { useEscapeToGoBack } from "../../hooks/useNavigateBack";
import { cn } from "../../lib/utils";
import { useVisibleThreadShells } from "../../state/entities";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useForkThreadStates } from "../../state/fork";
import { useIncidentCommands, useIncidentSnapshot } from "../../state/incident";
import { buildThreadRouteParams } from "../../threadRoutes";
import { formatRelativeTimeLabel } from "../../timestampFormat";
import { TaskModelPicker, useTaskModelSelection } from "../factory/TaskModelPicker";
import { readableFailure } from "../pullRequest/pullRequestDetail.logic";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import { SidebarInset } from "../ui/sidebar";
import { toastManager } from "../ui/toast";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { useStartIncidentThread } from "./useStartIncidentThread";

/** Only Claude accounts carry the incident.io and Slack connectors the thread needs. */
const CLAUDE_DRIVER = ProviderDriverKind.make("claudeAgent");
const CONNECTOR_SETTINGS_URL = "https://claude.ai/settings/connectors";

export function IncidentsPage() {
  const gt = useGT();
  useEscapeToGoBack();
  const environmentId = usePrimaryEnvironmentId();
  const snapshot = useIncidentSnapshot();
  const { refresh } = useIncidentCommands();
  const [modelSelection, setModelSelection] = useState<ModelSelection | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const refreshNow = async () => {
    if (environmentId === null) return;
    setRefreshing(true);
    await refresh(environmentId);
    setRefreshing(false);
  };
  const openIncidents = snapshot.incidents.filter(isOpenIncident);
  const pastIncidents = snapshot.incidents.filter((incident) => !isOpenIncident(incident));
  const attention = incidentAttention(snapshot);

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none isolate">
      <div className="flex min-h-0 min-w-0 flex-1 bg-background text-foreground">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <WorkspacePageHeader electron={isElectron}>
            <div className="flex w-full min-w-0 items-center gap-3">
              <WorkspaceBreadcrumb ariaLabel={gt`Incidents breadcrumb`} className="min-w-0 flex-1">
                <WorkspaceBreadcrumbItem current>
                  <h1>
                    <T>Incidents</T>
                  </h1>
                </WorkspaceBreadcrumbItem>
              </WorkspaceBreadcrumb>
              {environmentId !== null && snapshot.status === "ok" ? (
                <TaskModelPicker
                  environmentId={environmentId}
                  project={null}
                  value={modelSelection}
                  onChange={setModelSelection}
                  lockedProvider={CLAUDE_DRIVER}
                />
              ) : null}
              <Button
                size="xs"
                variant="ghost"
                disabled={environmentId === null || refreshing}
                onClick={() => void refreshNow()}
              >
                <RefreshCwIcon
                  aria-hidden
                  className={cn("size-3.5", refreshing && "animate-spin")}
                />
                <T>Refresh</T>
              </Button>
            </div>
          </WorkspacePageHeader>

          <ScrollArea className="min-h-0 flex-1">
            <WorkspacePageContainer>
              <div className="flex flex-col gap-6">
                <StatusLine snapshot={snapshot} refreshing={refreshing} />
                {snapshot.status === "not_connected" || snapshot.status === "error" ? (
                  <ConnectCard status={snapshot.status} detail={snapshot.detail} />
                ) : null}
                {environmentId !== null && snapshot.status !== "not_connected" ? (
                  <>
                    <Section
                      title={gt`Pages`}
                      empty={
                        snapshot.status === "ok" ? gt`No page waits for an acknowledgement.` : null
                      }
                      count={snapshot.escalations.length}
                    >
                      {snapshot.escalations.map((escalation) => (
                        <EscalationRow
                          key={escalation.id}
                          environmentId={environmentId}
                          escalation={escalation}
                        />
                      ))}
                    </Section>
                    <Section
                      title={gt`Open incidents`}
                      empty={
                        snapshot.status === "ok"
                          ? attention === "none"
                            ? gt`All quiet. No incident is open.`
                            : gt`No open incident.`
                          : null
                      }
                      count={openIncidents.length}
                    >
                      {openIncidents.map((incident) => (
                        <IncidentRow
                          key={incident.id}
                          environmentId={environmentId}
                          incident={incident}
                          muted={isMutedIncident(snapshot, incident)}
                          modelSelection={modelSelection}
                        />
                      ))}
                    </Section>
                    <Section
                      title={gt`Past incidents`}
                      empty={snapshot.status === "ok" ? gt`No past incident yet.` : null}
                      count={pastIncidents.length}
                    >
                      {pastIncidents.map((incident) => (
                        <IncidentRow
                          key={incident.id}
                          environmentId={environmentId}
                          incident={incident}
                          muted={isMutedIncident(snapshot, incident)}
                          modelSelection={modelSelection}
                        />
                      ))}
                    </Section>
                  </>
                ) : null}
              </div>
            </WorkspacePageContainer>
          </ScrollArea>
        </div>
      </div>
    </SidebarInset>
  );
}

function StatusLine({
  snapshot,
  refreshing,
}: {
  snapshot: ReturnType<typeof useIncidentSnapshot>;
  refreshing: boolean;
}) {
  const gt = useGT();
  if (refreshing || snapshot.status === "loading" || snapshot.status === "idle") {
    return (
      <p className="text-sm text-muted-foreground">
        <T>Reading incident.io through your Claude account…</T>
      </p>
    );
  }
  if (snapshot.fetchedAt === null) return null;
  const when = formatRelativeTimeLabel(snapshot.fetchedAt);
  return (
    <p className="text-sm text-muted-foreground">
      {gt`Last read ${{ when }}. The server reads again every minute while something is open, otherwise every five minutes.`}
    </p>
  );
}

/** What to do when the Claude account has no incident.io connector, or the read failed. */
function ConnectCard({
  status,
  detail,
}: {
  status: "not_connected" | "error";
  detail: string | null;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 text-sm">
      <div className="flex items-center gap-2 font-medium">
        <CircleAlertIcon aria-hidden className="size-4 text-warning-foreground" />
        {status === "not_connected" ? (
          <T>incident.io is not connected</T>
        ) : (
          <T>incident.io could not be read</T>
        )}
      </div>
      {status === "not_connected" ? (
        <>
          <p className="text-muted-foreground">
            <T>
              T3 Code reads incident.io through the incident.io connector of the Claude account this
              server is signed in with. Turn it on once, then refresh this page.
            </T>
          </p>
          <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
            <li>
              <T>
                Open{" "}
                <a
                  className="underline underline-offset-2"
                  href={CONNECTOR_SETTINGS_URL}
                  target="_blank"
                  rel="noreferrer"
                >
                  claude.ai → Settings → Connectors
                </a>{" "}
                with the account that Claude Code on this server uses.
              </T>
            </li>
            <li>
              <T>
                Add the incident.io connector and sign in to BitSafe with read and write access.
              </T>
            </li>
            <li>
              <T>Add the Slack connector too, so incident threads can post updates.</T>
            </li>
            <li>
              <T>Come back here and press Refresh.</T>
            </li>
          </ol>
        </>
      ) : null}
      {detail ? <p className="text-xs text-muted-foreground">{detail}</p> : null}
    </div>
  );
}

function Section({
  title,
  count,
  empty,
  children,
}: {
  title: string;
  count: number;
  empty: string | null;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {title}
        {count > 0 ? <span className="ml-1.5 tabular-nums">{count}</span> : null}
      </h2>
      {count === 0 ? (
        empty === null ? null : (
          <p className="text-sm text-muted-foreground">{empty}</p>
        )
      ) : (
        <ul className="flex flex-col gap-2">{children}</ul>
      )}
    </section>
  );
}

function EscalationRow({
  environmentId,
  escalation,
}: {
  environmentId: EnvironmentId;
  escalation: IncidentEscalation;
}) {
  const gt = useGT();
  const { acknowledge } = useIncidentCommands();
  const [busy, setBusy] = useState(false);
  const open = escalation.status !== "acked";
  const ack = async () => {
    setBusy(true);
    const result = await acknowledge(environmentId, escalation.id);
    setBusy(false);
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: gt`Could not acknowledge the page`,
        description: readableFailure(squashAtomCommandFailure(result), gt`Try again.`),
      });
    }
  };
  return (
    <li
      className={cn(
        "flex flex-wrap items-center gap-3 rounded-lg border p-3",
        open ? "border-destructive/40 bg-destructive/5" : "border-border bg-card",
      )}
    >
      <span
        aria-hidden
        className={cn("size-2 shrink-0 rounded-full", open ? "bg-destructive" : "bg-warning")}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-2 text-sm font-medium">
          <span className="truncate">{escalation.title}</span>
          {escalation.incidentReference ? (
            <Badge size="sm" variant="outline">
              {escalation.incidentReference}
            </Badge>
          ) : null}
          <Badge size="sm" variant={open ? "error" : "warning"}>
            {escalation.urgency}
          </Badge>
        </div>
        <span className="text-xs text-muted-foreground">
          {open ? (
            <T>
              Paged <Var>{formatRelativeTimeLabel(escalation.createdAt)}</Var>. Nobody acknowledged
              it yet.
            </T>
          ) : (
            <T>
              Acknowledged by <Var>{escalation.ackedBy ?? gt`someone`}</Var>.
            </T>
          )}
        </span>
      </div>
      {open ? (
        <Button size="sm" variant="destructive" disabled={busy} onClick={() => void ack()}>
          <UserRoundCheckIcon aria-hidden className="size-3.5" />
          {busy ? <T>Acknowledging…</T> : <T>Acknowledge</T>}
        </Button>
      ) : null}
    </li>
  );
}

function IncidentRow({
  environmentId,
  incident,
  muted,
  modelSelection,
}: {
  environmentId: EnvironmentId;
  incident: IncidentRecord;
  muted: boolean;
  modelSelection: ModelSelection | null;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const { assignLead, setMuted } = useIncidentCommands();
  const startThread = useStartIncidentThread();
  const threads = useVisibleThreadShells();
  const states = useForkThreadStates();
  // The same answer the header picker shows, so an untouched picker still starts a thread.
  const { selection } = useTaskModelSelection({
    environmentId,
    project: null,
    value: modelSelection,
    lockedProvider: CLAUDE_DRIVER,
  });
  const [busy, setBusy] = useState<"thread" | "lead" | "mute" | null>(null);
  const linked = threads.find((thread) => {
    const state = states.get(scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)));
    return state?.incident?.incidentId === incident.id;
  });
  const open = isOpenIncident(incident);

  const openThread = async () => {
    if (linked) {
      await navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(scopeThreadRef(linked.environmentId, linked.id)),
      });
      return;
    }
    setBusy("thread");
    const result = await startThread(environmentId, incident, selection);
    setBusy(null);
    if (!result.ok) {
      toastManager.add({
        type: "error",
        title: result.title,
        ...(result.detail === undefined ? {} : { description: result.detail }),
      });
      return;
    }
    await navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(environmentId, result.threadId)),
    });
  };

  const takeLead = async () => {
    setBusy("lead");
    const result = await assignLead(environmentId, incident.id);
    setBusy(null);
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: gt`Could not assign you as Incident Lead`,
        description: readableFailure(squashAtomCommandFailure(result), gt`Try again.`),
      });
    }
  };

  const toggleMute = async () => {
    setBusy("mute");
    const result = await setMuted(environmentId, incident.id, !muted);
    setBusy(null);
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: muted ? gt`Could not unmute the incident` : gt`Could not mute the incident`,
        description: readableFailure(squashAtomCommandFailure(result), gt`Try again.`),
      });
    }
  };

  const highlighted = open && !muted;
  return (
    <li
      className={cn(
        "flex flex-col gap-2 rounded-lg border p-3",
        highlighted ? "border-warning/40 bg-warning/5" : "border-border bg-card",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge size="sm" variant="outline">
          {incident.reference}
        </Badge>
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{incident.name}</span>
        {muted ? (
          <Badge size="sm" variant="secondary">
            <BellOffIcon aria-hidden className="size-3" />
            <T>Muted</T>
          </Badge>
        ) : null}
        {incident.severity ? (
          <Badge size="sm" variant={highlighted ? "error" : "secondary"}>
            {incident.severity}
          </Badge>
        ) : null}
        <Badge size="sm" variant={highlighted ? "warning" : "secondary"}>
          {incident.statusName}
        </Badge>
      </div>
      {incident.summary ? (
        <p className="line-clamp-2 text-sm text-muted-foreground">{incident.summary}</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>
          {open ? (
            <T>
              Declared <Var>{formatRelativeTimeLabel(incident.createdAt)}</Var>
            </T>
          ) : (
            <T>
              Updated <Var>{formatRelativeTimeLabel(incident.updatedAt)}</Var>
            </T>
          )}
        </span>
        <span>
          {incident.lead ? (
            <T>
              Lead: <Var>{incident.lead}</Var>
            </T>
          ) : (
            <T>No lead yet</T>
          )}
        </span>
        <a
          className="inline-flex items-center gap-1 underline-offset-2 hover:underline"
          href={incident.permalink}
          target="_blank"
          rel="noreferrer"
        >
          <ExternalLinkIcon aria-hidden className="size-3" />
          {"incident.io"}
        </a>
        {incident.slackChannelUrl ? (
          <a
            className="inline-flex items-center gap-1 underline-offset-2 hover:underline"
            href={incident.slackChannelUrl}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLinkIcon aria-hidden className="size-3" />
            {gt({ context: "the Slack product name" })`Slack`}
          </a>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant={linked ? "secondary" : "default"}
          disabled={busy !== null}
          onClick={() => void openThread()}
        >
          <MessageSquareIcon aria-hidden className="size-3.5" />
          {linked ? <T>Open thread</T> : busy === "thread" ? <T>Opening…</T> : <T>Start thread</T>}
        </Button>
        {open ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy !== null}
            onClick={() => void takeLead()}
          >
            <UserRoundCheckIcon aria-hidden className="size-3.5" />
            {busy === "lead" ? <T>Assigning…</T> : <T>Assign me as Incident Lead</T>}
          </Button>
        ) : null}
        {open || muted ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy !== null}
            onClick={() => void toggleMute()}
          >
            {muted ? (
              <BellIcon aria-hidden className="size-3.5" />
            ) : (
              <BellOffIcon aria-hidden className="size-3.5" />
            )}
            {muted ? <T>Unmute</T> : <T>Mute</T>}
          </Button>
        ) : null}
      </div>
    </li>
  );
}
