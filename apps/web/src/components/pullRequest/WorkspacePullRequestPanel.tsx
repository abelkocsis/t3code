import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ProjectId, ScopedThreadRef } from "@t3tools/contracts";
import { useEffect, useEffectEvent, useRef } from "react";

import { isCommandPaletteOpen } from "~/commandPaletteBus";
import { TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR } from "~/components/chat/composerFocusRedirect";
import { RightPanelTabs, type RightPanelTabsHandle } from "~/components/RightPanelTabs";
import { isElectron } from "~/env";
import { resolveShortcutCommand } from "~/keybindings";
import { isTerminalFocused } from "~/lib/terminalFocus";
import { usePanelAnimationSettings, usePanelPresence } from "~/panelAnimations";
import {
  selectSelectedRightPanelSurface,
  selectThreadRightPanelState,
  useRightPanelStore,
  type PullRequestSurface,
  type RightPanelSurface,
} from "~/rightPanelStore";
import { isRightPanelShortcutBlockedByContextMenu } from "~/shortcuts/rightPanelShortcuts";
import { primaryServerKeybindingsAtom } from "~/state/server";

import { PullRequestDetailPanel } from "./PullRequestDetailPanel";
import { PullRequestMarkdownPanelContext } from "./PullRequestMarkdown";

const EMPTY_SET: ReadonlySet<string> = new Set();
const EMPTY_RECORD = {} as const;
const EMPTY_MAP = new Map<string, string>();

function getShortcutContext() {
  return {
    terminalFocus: isTerminalFocused(),
    terminalOpen: false,
    previewFocus: false,
    previewOpen: false,
    modelPickerOpen: false,
    isWeb: !isElectron,
    isDesktop: isElectron,
  };
}

/**
 * A page's own pull-request panel, beside its list, keyed by a fixed sentinel ref. Rows open a
 * pull request into it with `useRightPanelStore.getState().openPullRequest(panelRef, …)`.
 */
export function WorkspacePullRequestPanel({
  panelRef,
  widthStorageKey,
}: {
  readonly panelRef: ScopedThreadRef;
  readonly widthStorageKey: string;
}) {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const rightPanelState = useRightPanelStore((state) =>
    selectThreadRightPanelState(state.byThreadKey, panelRef),
  );
  const selectedSurface = useRightPanelStore((state) =>
    selectSelectedRightPanelSurface(state.byThreadKey, panelRef),
  );
  const panelSurface = selectedSurface?.kind === "pull-request" ? selectedSurface : null;
  const { active: panelAnimationsActive, durationMs } = usePanelAnimationSettings();
  const presenceValue = { activeSurface: panelSurface, surfaces: rightPanelState.surfaces };
  const presence = usePanelPresence(
    rightPanelState.isOpen && panelSurface !== null,
    presenceValue,
    panelAnimationsActive,
    panelRef.threadId,
    durationMs,
  );
  const renderedSurface = presence.value?.activeSurface ?? null;
  const panelEnvironmentId = (renderedSurface?.environmentId as EnvironmentId | undefined) ?? null;

  const closeSurfaces = (surfaces: readonly RightPanelSurface[]) => {
    useRightPanelStore.getState().closeSurfaces(
      panelRef,
      surfaces.map((surface) => surface.id),
    );
  };
  const rightPanelTabsRef = useRef<RightPanelTabsHandle>(null);
  const onRightPanelKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || isCommandPaletteOpen() || panelSurface === null) return;
    const command = resolveShortcutCommand(event, keybindings, {
      context: { ...getShortcutContext(), rightPanelOpen: rightPanelState.isOpen },
    });
    if (command === "rightPanel.close" && !rightPanelState.isOpen) return;
    if (command !== "rightPanel.toggle" && command !== "rightPanel.close") return;
    if (isRightPanelShortcutBlockedByContextMenu(command)) return;
    if (document.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR) !== null) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    if (command === "rightPanel.close") {
      if (!rightPanelTabsRef.current?.closeSelectedTabs()) closeSurfaces([panelSurface]);
      return;
    }
    const store = useRightPanelStore.getState();
    if (rightPanelState.isOpen) store.close(panelRef);
    else store.show(panelRef);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to the document right panel shortcut
  useEffect(() => {
    document.addEventListener("keydown", onRightPanelKeyDown);
    return () => document.removeEventListener("keydown", onRightPanelKeyDown);
  }, []);

  if (!presence.present || renderedSurface === null || panelEnvironmentId === null) return null;
  const surface = renderedSurface as PullRequestSurface;
  return (
    <RightPanelTabs
      ref={rightPanelTabsRef}
      mode="inline"
      open={rightPanelState.isOpen}
      keybindings={keybindings}
      getShortcutContext={getShortcutContext}
      widthStorageKey={widthStorageKey}
      defaultWidth={typeof window === "undefined" ? 640 : Math.floor(window.innerWidth / 2)}
      surfaces={presence.value?.surfaces ?? []}
      environmentId={panelEnvironmentId}
      activeSurfaceId={surface.id}
      pendingSurfaceIds={EMPTY_SET}
      previewSessions={EMPTY_RECORD}
      desktopByTabId={EMPTY_RECORD}
      terminalLabelsById={EMPTY_MAP}
      onActivate={(next) => useRightPanelStore.getState().activateSurface(panelRef, next.id)}
      onCloseSurface={(next) => closeSurfaces([next])}
      onCloseSelectedSurfaces={closeSurfaces}
      onCloseOtherSurfaces={(next) =>
        useRightPanelStore.getState().closeOtherSurfaces(panelRef, next.id)
      }
      onCloseSurfacesToRight={(next) =>
        useRightPanelStore.getState().closeSurfacesToRight(panelRef, next.id)
      }
      onCloseAllSurfaces={() => useRightPanelStore.getState().closeAllSurfaces(panelRef)}
      onMoveSurfaces={(surfaceIds, targetId) =>
        useRightPanelStore.getState().moveSurfaces(panelRef, surfaceIds, targetId)
      }
      onCopyFilePath={() => undefined}
      onAddBrowser={() => undefined}
      onAddBrowserInProfile={() => undefined}
      onAddTerminal={() => undefined}
      onAddDiff={() => undefined}
      onAddFiles={() => undefined}
      onAddPullRequest={() => undefined}
      onAddPullRequests={() => undefined}
      onAddDevice={() => undefined}
      browserAvailable={false}
      terminalAvailable={false}
      diffAvailable={false}
      filesAvailable={false}
      pullRequestAvailable={false}
      pullRequestsAvailable={false}
      deviceAvailable={false}
    >
      <PullRequestMarkdownPanelContext value={panelRef}>
        <PullRequestDetailPanel
          key={surface.id}
          getShortcutContext={getShortcutContext}
          shortcutsEnabled={panelSurface?.id === surface.id}
          environmentId={panelEnvironmentId}
          onClose={() => useRightPanelStore.getState().close(panelRef)}
          reference={{
            projectId: surface.projectId as ProjectId,
            repository: surface.repository,
            number: surface.number,
            ...(surface.host ? { host: surface.host } : {}),
          }}
          onSelectPullRequest={(reference) => {
            useRightPanelStore.getState().openPullRequest(panelRef, {
              projectId: reference.projectId,
              repository: reference.repository,
              number: reference.number,
              ...(reference.host === undefined ? {} : { host: reference.host }),
              environmentId: panelEnvironmentId,
            });
          }}
        />
      </PullRequestMarkdownPanelContext>
    </RightPanelTabs>
  );
}
