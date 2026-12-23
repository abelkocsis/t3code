import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { type M, msg, part, plural, T, useGT, useMessages } from "gt-react";
import { useSearchQueryHistoryStore } from "../searchQueryHistoryStore";
import { attachSidebarTree } from "../lib/sidebarTree";
import { type EnvironmentId, type ScopedProjectRef } from "@t3tools/contracts";
import type { EnvironmentServerConfig } from "@t3tools/client-runtime/connection";
import {
  dropThreadContext,
  endThreadContextDrag,
  moveThreadContextDrag as moveThreadContextDragGhost,
} from "./chat/threadContextDrag";
import { discardComposerDraft } from "../lib/discardComposerDraft";
import { requestCustomSnooze } from "./customSnoozeDialogStore";
import { factoryOf } from "./factory/factory.logic";
import { useFactoryMembership } from "./factory/useFactoryMembership";
import { useReviewingMembership } from "./reviewing/useReviewingMembership";
import { useForkThreadStates } from "../state/fork";
import { openSlackThreadDialog } from "./slack/SlackThreadDialog";
import { useAtomValue } from "@effect/atom-react";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";
import * as Schema from "effect/Schema";
import {
  DndContext,
  useSensor,
  useSensors,
  type AutoScrollOptions,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type Modifier,
} from "@dnd-kit/core";
import { SortableContext } from "@dnd-kit/sortable";
import { restrictToFirstScrollableAncestor, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import {
  canSnooze,
  effectiveSnoozed,
  threadWokeAt,
} from "@t3tools/client-runtime/state/thread-settled";
import {
  asLaunchingThread,
  createInboxReturnTracker,
  inboxActiveOrder,
  isThreadWorking,
} from "@t3tools/client-runtime/state/thread-inbox";
import {
  deriveThreadListShelves,
  partitionThreadList,
} from "@t3tools/client-runtime/state/thread-list";
import { activeSortKeys, sortSettledThreads } from "@t3tools/client-runtime/state/thread-sort";
import { threadGroups } from "@t3tools/client-runtime/state/thread-groups";
import {
  nextShownOrder,
  threadSearchMatchKey,
  threadSearchSubject,
  type ShownOrder,
  groupProjectIdsByEnvironment,
} from "@t3tools/client-runtime/state/thread-search";
import { foldSearchQuery, rankMessageMatches } from "@t3tools/shared/paletteSearch";
import { findForMessageMatch, openThreadFindOnQuery } from "./chat/threadFindStore";
import {
  threadRuntimeCanArchive,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import {
  parseScopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
  scopedThreadKey,
} from "@t3tools/client-runtime/environment";
import {
  AuthOrchestrationOperateScope,
  type ContextMenuSource,
  ProjectId,
  ThreadFolderId,
  type ScopedThreadRef,
  type ThreadGroup,
  type ThreadId,
} from "@t3tools/contracts";
import {
  resolveListedAncestorThreadRef,
  type OlderSettledScope,
} from "@t3tools/client-runtime/state/threads";

import {
  ArrowUpLeftIcon,
  ChevronDownIcon,
  FolderPlusIcon,
  PlusIcon,
  SquarePenIcon,
} from "lucide-react";
import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { type AnyRouter, type HistoryState, useRouter } from "@tanstack/react-router";

import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { isElectron } from "../env";
import { groupIconColor } from "../projectIconColors";
import {
  resolveShortcutCommand,
  shortcutLabelForCommand,
  threadJumpCommandForIndex,
  threadJumpIndexFromCommand,
  threadTraversalDirectionFromCommand,
} from "../keybindings";
import { isModelPickerOpen } from "../modelPickerVisibility";
import { isMacPlatform } from "~/lib/utils";
import { readLocalApi } from "../localApi";
import { configuredHostedAppUrl } from "../hostedPairing";
import { useSidebarPendingFileDropStore } from "../sidebarPendingFileDropStore";
import { SidebarFolderDrop } from "./sidebar/SidebarFolderDrop";
import {
  isSubfolderOfRepositoryGroup,
  pickableProjectGroups,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import {
  buildSidebarProjectPickerEntries,
  projectGroupsSpanEnvironments,
  resolveSidebarProjectScope,
  filterSidebarProjectScopeKeysByEnvironment,
  resolveSidebarProjectScopeKey,
  getSidebarProjectSettingsKey,
  type SidebarProjectSnapshot,
} from "../sidebarProjectGrouping";
import { resolveProjectExpanded, useUiStateStore } from "../uiStateStore";
import {
  getThreadKeysToDeselectAfterDelete,
  useThreadSelectionStore,
} from "../threadSelectionStore";
import {
  canTurnThreadIntoProject,
  useMarkThreadVisited,
  useThreadActions,
} from "../hooks/useThreadActions";
import { useThreadFolders, type ThreadFoldersApi } from "../hooks/useThreadFolders";
import { useSetThreadFolder } from "../state/fork";
import { requestFolderName } from "./FolderNameDialog";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { useProjectPin } from "../hooks/useProjectGroupUpdate";
import { useSidebarProjectGroups } from "../hooks/useSidebarProjectGroups";
import { isCommandPaletteOpen, openCommandPalette } from "../commandPaletteBus";
import { registerAdvanceToNextThread } from "../advanceToNextThread";
import { registerSettleAndAdvance, registerSnoozeAndAdvance } from "../settleAndAdvance";
import { resolveThreadActionProjectRef, startNewThreadFromContext } from "../lib/chatThreadActions";
import { useClientSettings } from "../hooks/useSettings";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { useExportThread } from "../hooks/useExportThread";
import { useLocalStorage } from "../hooks/useLocalStorage";
import {
  useEnvironmentIdentities,
  useConnectedEnvironmentIds,
  useEnvironmentMachines,
  usePrimaryEnvironmentId,
} from "../state/environments";
import {
  readThreadShell,
  useAllEnvironmentProjectSnapshotsReady,
  useDelegatedUnderParent,
  useProjects,
  useServerConfigs,
  useQuietThreadShells,
  readEnvironmentThreadGroupsEnabled,
} from "../state/entities";
import { environmentPresentations } from "../state/presentation";
import { primaryServerKeybindingsAtom } from "../state/server";
import { environmentProjects, projectIconFallbacksByKeyAtom } from "../state/projects";
import { threadEnvironment } from "../state/threads";
import { useOlderSettledShelf, useOlderSettledShelfGrowth } from "../state/olderSettledShelf";
import { useThreadSearch } from "../state/queries";
import { threadTriagePermitted, useOrchestrationCommand } from "../state/use-orchestration-command";
import {
  readEnvironmentScope,
  useEnvironmentScope,
  useEnvironmentsWithScope,
} from "../state/session";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { canShareWithGuestAtom } from "./chat/guestShareAvailability";
import { openGuestShareDialog } from "./chat/guestShareDialogState";
import { threadCanStartHandoff } from "@t3tools/client-runtime/state/peerLinks";
import { canMoveThreadWorkspace, openThreadWorkspaceDialog } from "../state/threadWorkspace";
import { openThreadHandoffDialog, readCanMoveThreads } from "../state/threadHandoff";
import {
  buildThreadRouteParams,
  resolveActiveThreadRouteRef,
  resolveThreadRouteTarget,
} from "../threadRoutes";
import type { SidebarThreadSummary } from "../types";
import { cn } from "~/lib/utils";
import {
  buildDraftActionMenuItems,
  buildThreadActionMenuItems,
  buildGroupMenuItems,
  canMarkLatestRunUnread,
  joinMenuGroups,
  isThreadTriageAction,
  threadActionRequiresOperate,
} from "./threadActionMenu.logic";
import { closeThreadPopout, isThreadPoppedOut, threadPopoutsSupported } from "../threadPopoutStore";
import { popOutThread } from "../threadPopoutActions";
import {
  applySidebarThreadDrop,
  groupSidebarThreadsByProject,
  sidebarFolderExpansionKeys,
  buildBulkTitleRegenerationContextMenuItem,
  buildBulkUnpinContextMenuItem,
  deleteSelectedThreadEntries,
  folderHeaderMarker,
  folderIdOfDragId,
  folderIdOfListId,
  folderIdOfMarker,
  folderIdOfSection,
  folderPlaceholderMarker,
  isSidebarNestedLinkClick,
  isTrailingDoubleClick,
  orderItemsByPreferredIds,
  planSidebarFolderDrop,
  planSidebarGroupMove,
  threadGroupDestinations,
  planSidebarThreadDrop,
  resolveAdjacentThreadId,
  resolveSidebarSweepKeys,
  resolveSidebarDropTarget,
  resolveSidebarDropVerb,
  resolveSidebarReorderableThreadKeys,
  searchSidebarThreads,
  shouldCreateNewThreadInCurrentProject,
  resolveScopedNewThreadProjectRef,
  shouldNavigateAfterThreadPark,
  sidebarFolderSection,
  sidebarListItemId,
  sidebarThreadKeyAtY,
  sortInboxThreadsByReturn,
  sortThreadsForSidebar,
  useSnoozeWakeClock,
  threadShortcutContext,
  useThreadJumpHintsVisible,
  type SidebarListItem,
  type SidebarSection,
} from "./Sidebar.logic";
import {
  createSidebarCollisionDetection,
  createSidebarSortingStrategy,
  restrictBelowSidebarLabel,
  restrictCarriedRowsToScrollContent,
} from "./Sidebar.drag";
import { SidebarPointerSensor } from "./Sidebar.pointer";
import { createSidebarListMotion } from "./Sidebar.motion";
import { createSidebarShiftGuard } from "./Sidebar.shiftGuard";
import { pickSnoozePreset, resolveSnoozePresets, type SnoozePreset } from "./Sidebar.snooze";
import { deriveProviderEntriesByEnvironment } from "../providerInstances";
import { resolveSidebarRowLayout } from "./sidebar/sidebarRowLayout";
import { useStableCallback } from "../hooks/useStableCallback";
import {
  resolveSidebarRouteReveal,
  type SidebarRouteReveal,
  useActiveRowReveal,
} from "./sidebar/routeReveal";
import { stackedThreadToast, toastManager } from "./ui/toast";
import { titleRegenerationToast } from "./threadTitleRegenerationToast";
import { copyThreadReference } from "../lib/copyThreadReference";
import { threadChipCopyTarget } from "@t3tools/client-runtime/thread-reference";
import { Button } from "./ui/button";
import { SidebarContent, SidebarGroup, SidebarMenuButton, useSidebarMobile } from "./ui/sidebar";
import { textDirection } from "../textDirection";
import {
  joinableGroups,
  openThreadGroupDialog,
  ungrouped,
  useSetThreadGroups,
} from "./ThreadGroupDialog";
import {
  outlineGroupId,
  outlineSection,
  SidebarThreadGroup,
  useSidebarOutlines,
} from "./sidebar/SidebarThreadGroup";
import { SidebarChromeFooter, SidebarChromeHeader } from "./sidebar/SidebarChrome";
import { onNavigationBlocked } from "../lib/navigationBlockers";
import { restoreFocusOnThreadReenter } from "../lib/terminalFocus";
import { SidebarThreadHeader } from "./sidebar/SidebarThreadHeader";
import { SidebarProjectScopeMenu } from "./sidebar/SidebarProjectScopeMenu";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import {
  composerDraftHasUserContent,
  DraftId,
  useComposerDraftStore,
  usePromotingDraftThreadKeys,
} from "../composerDraftStore";
import { useComposerHandleContext } from "../composerHandleContext";
import { selectThreadTerminalUiState, useTerminalUiStateStore } from "../terminalUiStateStore";
import { useShownThreadRouteTarget } from "../hooks/useShownThreadRouteTarget";
import {
  SidebarSearchResultRow,
  SortableThreadRow,
  type SidebarProviderEntry,
  type SidebarSweepAction,
} from "./sidebar/SidebarThreadRow";
import {
  draftTerminalLabel,
  SidebarDraftBlock,
  useDraftTerminalLabels,
  useSidebarDrafts,
} from "./sidebar/SidebarDraftBlock";
import {
  SidebarProjectFolderHeader,
  sidebarFolderRowId,
} from "./sidebar/SidebarProjectFolderHeader";
import {
  SidebarDragBoundary,
  SidebarFolderHeader,
  SidebarFolderPlaceholder,
  SidebarSectionHeader,
  SidebarSectionPlaceholder,
} from "./sidebar/SidebarListMarkers";

function sameSidebarProviderEntries(
  left: ReadonlyMap<string, SidebarProviderEntry>,
  right: ReadonlyMap<string, SidebarProviderEntry>,
): boolean {
  if (left.size !== right.size) return false;
  for (const [instanceId, entry] of right) {
    const other = left.get(instanceId);
    if (
      other === undefined ||
      other.driverKind !== entry.driverKind ||
      other.enabled !== entry.enabled ||
      other.displayName !== entry.displayName ||
      other.accentColor !== entry.accentColor ||
      other.acpRegistryAgentId !== entry.acpRegistryAgentId ||
      other.acpRegistryIconUrl !== entry.acpRegistryIconUrl ||
      other.models !== entry.models
    ) {
      return false;
    }
  }
  return true;
}

// Resolve providers per environment because default instance ids collide across environments.
export const sidebarProviderEntriesAtom = Atom.make((get) => {
  const providersByEnvironment = get(environmentPresentations.providersByEnvironmentAtom);
  const derived = deriveProviderEntriesByEnvironment(
    [...get(environmentPresentations.serverConfigsAtom)].map(
      ([environmentId, config]) =>
        [environmentId, providersByEnvironment.get(environmentId) ?? [], config.settings] as const,
    ),
  );
  const previous = Option.getOrNull(
    get.self<ReadonlyMap<string, ReadonlyMap<string, SidebarProviderEntry>>>(),
  );
  const next = new Map<string, ReadonlyMap<string, SidebarProviderEntry>>();
  let changed = previous === null || previous.size !== derived.size;
  for (const [environmentId, entries] of derived) {
    const prior = previous?.get(environmentId);
    if (prior !== undefined && sameSidebarProviderEntries(prior, entries)) {
      next.set(environmentId, prior);
    } else {
      next.set(environmentId, entries);
      changed = true;
    }
  }
  return !changed && previous !== null ? previous : next;
}).pipe(Atom.withLabel("sidebar-provider-entries"));

// Most sidebar renders, such as each environment's reconnect, leave a row's props unchanged.
const MemoSortableThreadRow = memo(SortableThreadRow);

// Rows call the strategy only while dragging, so between drags one fixed strategy keeps them still.
const IDLE_SORTING_STRATEGY = () => null;

// A new strategy changes SortableContext's value, which re-renders every row. React Compiler can't
// memoize one built in the sidebar body from the derived drag order, but it memoizes one built here.
function SidebarSortableContext({
  children,
  items,
  dragging,
  enabled,
  settledOrder,
  settledExpanded,
  settledVisibleCount,
  routeThreadKey,
  snoozedThreadCount,
  activeOrder,
}: Required<
  Omit<
    Parameters<typeof createSidebarSortingStrategy>[0],
    "cardHeight" | "slimHeight" | "activeOrder"
  >
> & {
  activeOrder?: readonly string[];
  dragging: boolean;
  children: ReactNode;
}) {
  const strategy = dragging
    ? createSidebarSortingStrategy({
        items,
        enabled,
        settledOrder,
        ...(activeOrder === undefined ? {} : { activeOrder }),
        settledExpanded,
        settledVisibleCount,
        routeThreadKey,
        snoozedThreadCount,
      })
    : IDLE_SORTING_STRATEGY;
  return (
    <SortableContext items={items.map(sidebarListItemId)} strategy={strategy}>
      {children}
    </SortableContext>
  );
}

const EMPTY_PROVIDER_ENTRIES: ReadonlyMap<string, SidebarProviderEntry> = new Map();
const EMPTY_THREADS: readonly EnvironmentThreadShell[] = [];
const EMPTY_DRAFT_IDS: readonly DraftId[] = [];

const SETTLED_TAIL_INITIAL_COUNT = 10;
const SETTLED_TAIL_PAGE_COUNT = 25;
const SETTLED_SHELF_EXPANDED_KEY = "t3code:sidebar:settled-expanded";
const SNOOZED_SHELF_EXPANDED_KEY = "t3code:sidebar:snoozed-expanded";
const WORKING_SHELF_EXPANDED_KEY = "t3code:sidebar:working-expanded";
// Which folders are closed is a per-device choice: a phone and a wide desktop
// want different amounts open, while membership itself lives on the server.
const COLLAPSED_FOLDERS_KEY = "t3code:sidebar-collapsed-folders:v1";
const EMPTY_KEYS: readonly string[] = [];
const CollapsedFolderIds = Schema.Array(Schema.String);

const inboxReturns = createInboxReturnTracker();

type SidebarOptimisticDrop = {
  readonly key: string;
  readonly sourceSection: SidebarSection;
  readonly section: "pinned" | "active" | "settled" | `folder:${string}`;
  readonly occurredAt: string;
  readonly clearsSnooze: boolean;
  /** The folder the row should end up in; undefined leaves membership alone. */
  readonly folderId?: string | null;
  readonly order: readonly string[] | null;
  readonly keysAtDrop: ReadonlyMap<string, string | null>;
  readonly assignedKeys: ReadonlyMap<string, string>;
  /** Set when the drop moves the thread to another group (`to`), or out of its group. */
  readonly group?: { readonly from: string | null; readonly to: ThreadGroup | null };
};

interface SidebarThreadPartitionInput {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly scopedProjectKeys: ReadonlySet<string> | null;
  /** Tasks linked environments run for a listed thread; they show under it. */
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly serverConfigs: ReadonlyMap<EnvironmentId, EnvironmentServerConfig>;
  readonly connectedEnvironmentIds: readonly EnvironmentId[];
  readonly optimisticDrop: SidebarOptimisticDrop | null;
  readonly workingShelfEnabled: boolean;
  /** Boring mode: folders list active threads by the user's latest message. */
  readonly sortActiveBySend: boolean;
  /** Factory tasks live on the Factory page unless the user asked to list them here. */
  readonly hiddenFactoryThreadKeys: ReadonlySet<string>;
  /** The fork's folder per thread, keyed by scoped thread key. */
  readonly folderIdByThreadKey: ReadonlyMap<string, string | null>;
  /** Folders the connected servers still list; a stale id reads as no folder. */
  readonly knownFolderIds: ReadonlySet<string>;
  // Snooze wakes and the Working shelf's exit grace depend on the clock, so the
  // precise snooze-wake tick and the inbox tracker's expiry version are inputs:
  // a new key repartitions without waking the root on every wall-clock minute.
  readonly clockKey: string;
}

const EMPTY_ORDER_KEYS: ReadonlyMap<string, string | null> = new Map();
const EMPTY_REORDERABLE_KEYS: ReadonlySet<string> = new Set();

function deriveSidebarReorderKeys(input: {
  readonly enabled: boolean;
  readonly threads: readonly EnvironmentThreadShell[];
  readonly activeThreads: readonly EnvironmentThreadShell[];
  readonly visibleThreads: readonly EnvironmentThreadShell[];
  readonly workingShelfEnabled: boolean;
  readonly inboxReturnAt: (thread: EnvironmentThreadShell) => number | undefined;
  readonly draggableThreadKeys: ReadonlySet<string>;
  readonly threadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly operableEnvironments: ReadonlySet<EnvironmentId>;
}) {
  if (!input.enabled) {
    return {
      pinnedKeysById: EMPTY_ORDER_KEYS,
      activeKeysById: EMPTY_ORDER_KEYS,
      reorderableKeys: EMPTY_REORDERABLE_KEYS,
    };
  }
  const pinnedKeysById = new Map(
    input.threads.map((thread) => [threadShellKey(thread), thread.pinOrderKey ?? null] as const),
  );
  const activeKeysById = new Map<string, string | null>(
    input.threads.map((thread) => [threadShellKey(thread), thread.activeOrderKey ?? null] as const),
  );
  for (const [thread, key] of activeSortKeys(
    input.activeThreads,
    input.workingShelfEnabled ? inboxActiveOrder(input.inboxReturnAt) : undefined,
    input.visibleThreads,
  )) {
    activeKeysById.set(threadShellKey(thread), key);
  }
  const reorderableKeys = new Set<string>();
  for (const key of input.draggableThreadKeys) {
    const thread = input.threadByKey.get(key);
    if (thread && input.operableEnvironments.has(thread.environmentId)) {
      reorderableKeys.add(key);
    }
  }
  return { pinnedKeysById, activeKeysById, reorderableKeys };
}

function scrollSidebarToTop(content: HTMLElement | null) {
  content?.closest("[data-slot=scroll-area-viewport]")?.scrollTo({ top: 0 });
}

function threadShellKey(thread: Pick<SidebarThreadSummary, "environmentId" | "id">): string {
  return scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
}

const NO_DRAGGED_ORDER: readonly string[] = [];
const NO_DRAGGED_ORDERS: {
  readonly settledOrder: readonly string[];
  readonly activeOrder: readonly string[] | undefined;
} = { settledOrder: NO_DRAGGED_ORDER, activeOrder: undefined };

function resolveDraggedOrders(input: {
  readonly drag: { readonly activeKey: string; readonly occurredAt: string };
  readonly threadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly settledThreads: readonly EnvironmentThreadShell[];
  readonly activeThreads: readonly EnvironmentThreadShell[];
  readonly workingShelfEnabled: boolean;
}): typeof NO_DRAGGED_ORDERS {
  const { drag, threadByKey, settledThreads, activeThreads, workingShelfEnabled } = input;
  const thread = threadByKey.get(drag.activeKey);
  if (thread === undefined) return NO_DRAGGED_ORDERS;
  const others = (list: readonly EnvironmentThreadShell[]) =>
    list.filter((candidate) => threadShellKey(candidate) !== drag.activeKey);
  return {
    settledOrder: sortSettledThreads([
      ...others(settledThreads),
      applySidebarThreadDrop(thread, "settled", drag.occurredAt),
    ]).map(threadShellKey),
    activeOrder: workingShelfEnabled
      ? sortInboxThreadsByReturn(
          [...others(activeThreads), applySidebarThreadDrop(thread, "active", drag.occurredAt)],
          inboxReturns.returnedAt,
        ).map(threadShellKey)
      : undefined,
  };
}

function routeThreadOnly(
  threads: readonly EnvironmentThreadShell[],
  routeThreadKey: string | null,
): readonly EnvironmentThreadShell[] {
  if (routeThreadKey === null) return EMPTY_THREADS;
  const routeThread = threads.find((thread) => threadShellKey(thread) === routeThreadKey);
  return routeThread === undefined ? EMPTY_THREADS : [routeThread];
}

// Separate hooks cache maps independently of later Sidebar hooks and preserve dnd-kit inputs.
function useSidebarThreads(input: {
  readonly projectScopeKey: string | null;
  readonly scopedProjectKeys: ReadonlySet<string> | null;
  readonly serverConfigs: ReadonlyMap<EnvironmentId, EnvironmentServerConfig>;
  readonly connectedEnvironmentIds: readonly EnvironmentId[];
  readonly optimisticDrop: SidebarOptimisticDrop | null;
  readonly threads: readonly EnvironmentThreadShell[];
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly routeRowThreadKey: string | null;
  readonly departingThreadKey: string | null;
  // Set in boring mode: the project groups to fold active threads into, in order.
  readonly folderGroups: readonly SidebarProjectSnapshot[] | null;
  // Keeps folders with no active threads, so a project the user filtered to or pinned can start one.
  readonly keepEmptyFolders: (group: SidebarProjectSnapshot) => boolean;
}) {
  const threadFolders = useThreadFolders();
  const knownFolderIds = new Set(threadFolders.folders.map((folder) => folder.id as string));
  const [collapsedFolderIds, setCollapsedFolderIds] = useLocalStorage(
    COLLAPSED_FOLDERS_KEY,
    EMPTY_KEYS,
    CollapsedFolderIds,
  );
  // A dragged heading lands in its new slot at once; the servers confirm later.
  const [optimisticFolderOrder, setOptimisticFolderOrder] = useState<readonly string[] | null>(
    null,
  );
  const folderOrderMatches =
    optimisticFolderOrder !== null &&
    threadFolders.folders.length === optimisticFolderOrder.length &&
    threadFolders.folders.every((folder, index) => folder.id === optimisticFolderOrder[index]);
  if (folderOrderMatches) setOptimisticFolderOrder(null);
  const {
    projectScopeKey,
    scopedProjectKeys,
    serverConfigs,
    connectedEnvironmentIds,
    optimisticDrop,
    threads,
    delegatedUnderParent,
    routeRowThreadKey,
    departingThreadKey,
    folderGroups: projectFolderGroups,
    keepEmptyFolders: keepEmpty,
  } = input;
  const shelfRouteThreadKey = routeRowThreadKey === departingThreadKey ? null : routeRowThreadKey;
  const forkThreadStates = useForkThreadStates();
  const folderIdByThreadKey = new Map<string, string | null>();
  const hiddenFactoryThreadKeys = new Set<string>();
  for (const [threadKey, state] of forkThreadStates) {
    if (state.folderId !== null) folderIdByThreadKey.set(threadKey, state.folderId);
    if (state.factory != null && state.factory.showInSidebar !== true) {
      hiddenFactoryThreadKeys.add(threadKey);
    }
  }
  // Folders already separate the work, so boring mode has no Working shelf.
  const workingShelfEnabled =
    useClientSettings((s) => s.sidebarWorkingShelfEnabled) && projectFolderGroups === null;
  const inboxReturnsVersion = useSyncExternalStore(
    inboxReturns.subscribe,
    inboxReturns.getSnapshot,
  );
  // Minute-quantized clocks would delay second-precise snooze wakes by up to a minute.
  const snoozeWakeClock = useSnoozeWakeClock(threads);
  const [settledShelfExpanded, setSettledShelfExpanded] = useLocalStorage(
    SETTLED_SHELF_EXPANDED_KEY,
    false,
    Schema.Boolean,
  );
  const [snoozedShelfExpanded, setSnoozedShelfExpanded] = useLocalStorage(
    SNOOZED_SHELF_EXPANDED_KEY,
    false,
    Schema.Boolean,
  );
  const [workingShelfExpanded, setWorkingShelfExpanded] = useLocalStorage(
    WORKING_SHELF_EXPANDED_KEY,
    false,
    Schema.Boolean,
  );
  // Shared with the old per-project sidebar, so folders keep their open state.
  const projectExpandedById = useUiStateStore((store) => store.projectExpandedById);
  const setProjectExpanded = useUiStateStore((store) => store.setProjectExpanded);
  const [settledTail, setSettledTail] = useState({
    scopeKey: projectScopeKey,
    count: SETTLED_TAIL_INITIAL_COUNT,
  });
  if (settledTail.scopeKey !== projectScopeKey) {
    setSettledTail({ scopeKey: projectScopeKey, count: SETTLED_TAIL_INITIAL_COUNT });
  }
  const settledVisibleCount =
    settledTail.scopeKey === projectScopeKey ? settledTail.count : SETTLED_TAIL_INITIAL_COUNT;

  const partition = partitionSidebarThreads({
    threads,
    scopedProjectKeys,
    delegatedUnderParent,
    serverConfigs,
    connectedEnvironmentIds,
    optimisticDrop,
    workingShelfEnabled,
    sortActiveBySend: projectFolderGroups !== null,
    hiddenFactoryThreadKeys,
    folderIdByThreadKey,
    knownFolderIds,
    clockKey: `${snoozeWakeClock}:${inboxReturnsVersion}`,
  });

  const {
    pinnedThreads,
    activeThreads,
    workingThreads,
    snoozedThreads,
    settledThreads,
    threadsByFolderId,
  } = partition;
  // Every folder the servers know, empty ones included: a folder is a place
  // the user made, so it stays until they delete it. A closed folder hides
  // its rows and shows how many it holds.
  const orderedFolders =
    optimisticFolderOrder === null
      ? threadFolders.folders
      : threadFolders.folders.toSorted((left, right) => {
          const leftIndex = optimisticFolderOrder.indexOf(left.id);
          const rightIndex = optimisticFolderOrder.indexOf(right.id);
          return leftIndex < 0 || rightIndex < 0 ? 0 : leftIndex - rightIndex;
        });
  const folderGroups = orderedFolders.map((folder) => {
    const members = threadsByFolderId.get(folder.id) ?? EMPTY_THREADS;
    const expanded = !collapsedFolderIds.includes(folder.id);
    return {
      id: folder.id as string,
      name: folder.name,
      count: members.length,
      expanded,
      threads: members,
      renderedThreads: expanded ? members : routeThreadOnly(members, routeRowThreadKey),
    };
  });
  const renderedFolderThreads = folderGroups.flatMap((group) => group.renderedThreads);
  // Older settled threads load in pages; the shelf lists them only as far as they are loaded.
  const olderSettledShelf = useOlderSettledShelf({
    scopes: olderSettledScopes([...serverConfigs.keys()], scopedProjectKeys),
    expanded: settledShelfExpanded,
    visibleCount: settledVisibleCount,
  });
  const shelves = deriveThreadListShelves({
    workingThreads,
    snoozedThreads,
    settledThreads,
    workingShelfExpanded,
    snoozedShelfExpanded,
    settledShelfExpanded,
    workingRouteThreadKey: routeRowThreadKey,
    parkedRouteThreadKey: shelfRouteThreadKey,
    settledLimit: settledVisibleCount,
    isListedSettled: olderSettledShelf.isListed,
    unloadedSettledCount: olderSettledShelf.unloadedCount(partition.visibleThreads),
  });
  const olderSettledFailed = useOlderSettledShelfGrowth(
    olderSettledShelf,
    shelves.listedSettledThreads,
  );
  const {
    settledCount,
    hiddenSettledCount,
    renderedSettledThreads,
    visibleSnoozedThreads,
    visibleWorkingThreads,
  } = shelves;
  const projectFolders =
    projectFolderGroups === null
      ? null
      : groupSidebarThreadsByProject(projectFolderGroups, activeThreads, keepEmpty).map(
          (folder) => {
            const collapsed = !resolveProjectExpanded(
              projectExpandedById,
              sidebarFolderExpansionKeys(folder.group),
            );
            return {
              group: folder.group,
              collapsed,
              // A closed folder still shows the open thread, and hints at the rest.
              threads: collapsed
                ? routeThreadOnly(folder.threads, routeRowThreadKey)
                : folder.threads,
              hiddenThreads: collapsed
                ? folder.threads.filter((thread) => threadShellKey(thread) !== routeRowThreadKey)
                : EMPTY_THREADS,
            };
          },
        );
  const orderedThreads = [
    ...pinnedThreads,
    ...renderedFolderThreads,
    ...(projectFolders === null
      ? activeThreads
      : projectFolders.flatMap((folder) => folder.threads)),
    ...visibleWorkingThreads,
    ...visibleSnoozedThreads,
    ...renderedSettledThreads,
  ];
  const sectionByThreadKey = new Map<string, SidebarSection>();
  for (const [list, section] of [
    [pinnedThreads, "pinned"],
    [activeThreads, "active"],
    [workingThreads, "working"],
    [snoozedThreads, "snoozed"],
    [settledThreads, "settled"],
  ] as const) {
    for (const thread of list) sectionByThreadKey.set(threadShellKey(thread), section);
  }
  for (const [folderId, members] of threadsByFolderId) {
    for (const thread of members) {
      sectionByThreadKey.set(threadShellKey(thread), sidebarFolderSection(folderId));
    }
  }
  return {
    ...partition,
    workingShelfEnabled,
    threads,
    threadFolders,
    folderGroups,
    folderIdByThreadKey,
    folderKeysById: new Map(
      [...threadsByFolderId].map(
        ([folderId, members]) => [folderId, members.map(threadShellKey)] as const,
      ),
    ),
    toggleFolder: (folderId: string) =>
      setCollapsedFolderIds((current) =>
        current.includes(folderId)
          ? current.filter((id) => id !== folderId)
          : [...current, folderId],
      ),
    forgetFolder: (folderId: string) =>
      setCollapsedFolderIds((current) =>
        current.includes(folderId) ? current.filter((id) => id !== folderId) : current,
      ),
    setOptimisticFolderOrder,
    searchableThreads:
      optimisticDrop === null
        ? partition.searchableThreads
        : [
            ...pinnedThreads,
            ...activeThreads,
            ...workingThreads,
            ...snoozedThreads,
            ...settledThreads,
          ],
    settledVisibleCount,
    settledCount,
    olderSettledShelf,
    olderSettledFailed,
    hiddenSettledCount,
    showMoreSettled: () =>
      setSettledTail((current) => ({
        scopeKey: current.scopeKey,
        count: current.count + SETTLED_TAIL_PAGE_COUNT,
      })),
    settledShelfExpanded,
    toggleSettledShelf: () => setSettledShelfExpanded((value) => !value),
    snoozedShelfExpanded,
    toggleSnoozedShelf: () => setSnoozedShelfExpanded((value) => !value),
    workingShelfExpanded,
    toggleWorkingShelf: () => setWorkingShelfExpanded((value) => !value),
    projectFolders,
    toggleProjectFolder: (group: SidebarProjectSnapshot) => {
      const keys = sidebarFolderExpansionKeys(group);
      setProjectExpanded(keys, !resolveProjectExpanded(projectExpandedById, keys));
    },
    renderedSettledThreads,
    visibleSnoozedThreads,
    visibleWorkingThreads,
    orderedThreadKeys: orderedThreads.map(threadShellKey),
    threadByKey: new Map(orderedThreads.map((thread) => [threadShellKey(thread), thread] as const)),
    settledThreadKeys: new Set(settledThreads.map(threadShellKey)),
    snoozedThreadKeys: new Set(snoozedThreads.map(threadShellKey)),
    sectionByThreadKey,
    pinnedKeys: pinnedThreads.map(threadShellKey),
    activeKeys: activeThreads.map(threadShellKey),
  };
}

function partitionSidebarThreads(input: SidebarThreadPartitionInput) {
  const {
    threads,
    scopedProjectKeys,
    delegatedUnderParent,
    serverConfigs,
    optimisticDrop,
    workingShelfEnabled,
    sortActiveBySend,
    hiddenFactoryThreadKeys,
    folderIdByThreadKey,
    knownFolderIds,
  } = input;
  const preciseNow = new Date().toISOString();
  const inboxObservation = inboxReturns.observe(workingShelfEnabled ? threads : null);
  const listed =
    hiddenFactoryThreadKeys.size === 0
      ? threads
      : threads.filter((thread) => !hiddenFactoryThreadKeys.has(threadShellKey(thread)));
  // A folder is a section in the sidebar, but a row in one lives the
  // active lifecycle, so the projection applies the inbox's fields.
  const dropLifecycle =
    optimisticDrop === null
      ? null
      : folderIdOfSection(optimisticDrop.section) === null
        ? (optimisticDrop.section as "pinned" | "active" | "settled")
        : "active";
  // Availability gates dragging only; sorting stays consistent across clients.
  const partition = partitionThreadList({
    threads: listed,
    now: preciseNow,
    scopedProjectKeys,
    delegatedUnderParent,
    workingShelfEnabled,
    sortActiveBySend,
    isWorking: inboxObservation.isWorking,
    inboxReturnAt: inboxObservation.returnedAt,
    overrideThread:
      optimisticDrop === null || dropLifecycle === null
        ? undefined
        : (thread, threadKey) => {
            if (optimisticDrop.key !== threadKey) {
              // A drop can pin a member of the thread's group. Hold it in Pinned until that lands.
              const orderKey = optimisticDrop.assignedKeys.get(threadKey);
              return dropLifecycle === "pinned" && orderKey !== undefined && thread.pinnedAt == null
                ? {
                    section: "pinned",
                    thread: {
                      ...thread,
                      pinnedAt: optimisticDrop.occurredAt,
                      pinOrderKey: orderKey,
                    },
                  }
                : null;
            }
            const projected = applySidebarThreadDrop(
              thread,
              dropLifecycle,
              optimisticDrop.occurredAt,
              optimisticDrop.assignedKeys.get(threadKey),
            );
            const grouped = optimisticDrop.group
              ? { ...projected, group: optimisticDrop.group.to }
              : projected;
            const section: SidebarSection =
              dropLifecycle === "pinned"
                ? "pinned"
                : dropLifecycle === "settled"
                  ? "settled"
                  : workingShelfEnabled && !grouped.group && isThreadWorking(projected)
                    ? "working"
                    : "active";
            return {
              section,
              thread: optimisticDrop.clearsSnooze
                ? grouped
                : { ...grouped, snoozedAt: thread.snoozedAt, snoozedUntil: thread.snoozedUntil },
            };
          },
  });
  // A folder holds its live threads only: a pin says "keep on top", a snooze
  // hides the row until it wakes, and settling parks the thread on the
  // Settled shelf. The membership stays, so an unsettled thread returns to
  // its folder.
  const folderOf = (thread: EnvironmentThreadShell): string | null => {
    const threadKey = threadShellKey(thread);
    const folderId =
      optimisticDrop?.key === threadKey && optimisticDrop.folderId !== undefined
        ? optimisticDrop.folderId
        : (folderIdByThreadKey.get(threadKey) ?? null);
    return folderId !== null && knownFolderIds.has(folderId) ? folderId : null;
  };
  const byFolder = new Map<string, EnvironmentThreadShell[]>();
  const outsideFolders = (list: readonly EnvironmentThreadShell[]) =>
    list.filter((thread) => {
      const folderId = folderOf(thread);
      if (folderId === null) return true;
      const members = byFolder.get(folderId);
      if (members === undefined) byFolder.set(folderId, [thread]);
      else members.push(thread);
      return false;
    });
  const active = outsideFolders(partition.activeThreads);
  const working = outsideFolders(partition.workingThreads);
  // A folder keeps the arranged order of its rows; the inbox's keys carry it.
  const folderOrder = folderIdOfSection(optimisticDrop?.section ?? "active");
  const threadsByFolderId = new Map(
    [...byFolder].map(([folderId, members]) => {
      const live = sortThreadsForSidebar(members);
      const arranged =
        folderOrder === folderId && optimisticDrop?.order != null
          ? orderItemsByPreferredIds({
              items: live,
              preferredIds: optimisticDrop.order,
              getId: threadShellKey,
            })
          : live;
      return [folderId, arranged] as const;
    }),
  );
  const reorderable = resolveSidebarReorderableThreadKeys({
    threads: partition.visibleThreads,
    serverConfigs,
    connectedEnvironmentIds: input.connectedEnvironmentIds,
  });
  const draggable = new Set(reorderable.draggableThreadKeys);
  const activeReorderable = new Set(reorderable.activeReorderableThreadKeys);
  for (const thread of partition.visibleThreads) {
    const threadKey = threadShellKey(thread);
    const capabilities = serverConfigs.get(thread.environmentId)?.environment?.capabilities;
    if (capabilities?.threadActiveReorder === true) activeReorderable.add(threadKey);
    if (capabilities?.threadPinning === true && capabilities.threadPinReorder === true) {
      draggable.add(threadKey);
    }
    // Filing is its own reason to drag: a server that stores folders lets
    // the row move even when it cannot store a pin order.
    if (capabilities?.threadFolders === true) draggable.add(threadKey);
  }
  return {
    pinnedThreads:
      optimisticDrop?.section !== "pinned" || optimisticDrop.order === null
        ? partition.pinnedThreads
        : orderItemsByPreferredIds({
            items: partition.pinnedThreads,
            preferredIds: optimisticDrop.order,
            getId: threadShellKey,
          }),
    draggableThreadKeys: draggable,
    activeReorderableThreadKeys: activeReorderable,
    activeThreads:
      optimisticDrop?.section !== "active" || optimisticDrop.order === null
        ? active
        : orderItemsByPreferredIds({
            items: active,
            preferredIds: optimisticDrop.order,
            getId: threadShellKey,
          }),
    workingThreads: working,
    snoozedThreads: partition.snoozedThreads,
    settledThreads: partition.settledThreads,
    threadsByFolderId,
    visibleThreads: partition.visibleThreads,
    searchableThreads: partition.searchableThreads,
    snoozeNow: preciseNow,
    inboxReturnAt: inboxObservation.returnedAt,
  };
}

/** The sidebar's scope per environment: the scoped projects there, or every project. */
function olderSettledScopes(
  environmentIds: ReadonlyArray<EnvironmentId>,
  scopedProjectKeys: ReadonlySet<string> | null,
): ReadonlyArray<OlderSettledScope> {
  if (scopedProjectKeys === null) {
    return environmentIds.map((environmentId) => ({ environmentId, projectIds: null }));
  }
  return environmentIds.flatMap((environmentId) => {
    const prefix = `${environmentId}:`;
    const projectIds = [...scopedProjectKeys].flatMap((key) =>
      key.startsWith(prefix) ? [ProjectId.make(key.slice(prefix.length))] : [],
    );
    return projectIds.length === 0 ? [] : [{ environmentId, projectIds }];
  });
}

function isOptimisticDropReleased(input: {
  readonly optimisticDrop: SidebarOptimisticDrop;
  readonly threads: readonly EnvironmentThreadShell[];
  readonly pinnedKeys: readonly string[];
  readonly activeKeys: readonly string[];
  readonly folderKeysById: ReadonlyMap<string, readonly string[]>;
  readonly folderIdByThreadKey: ReadonlyMap<string, string | null>;
  readonly now: string;
}): boolean {
  const { optimisticDrop, threads, pinnedKeys, activeKeys, now } = input;
  const canonicalByKey = new Map(
    threads.map((thread) => [
      scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
      thread,
    ]),
  );
  const thread = canonicalByKey.get(optimisticDrop.key);
  if (thread === undefined || thread.archivedAt !== null) {
    return true;
  }
  const canonicalSection = effectiveSnoozed(thread, { now })
    ? "snoozed"
    : thread.settledOverride === "settled"
      ? "settled"
      : thread.pinnedAt != null
        ? "pinned"
        : "active";
  // A folder is a section in the sidebar, but a thread in one lives the
  // active lifecycle: the hold waits for "active plus this folder", or it
  // would never release and every row would stay undraggable. The source
  // section reads the same way, as a folder row may have been settled.
  const dropFolder = folderIdOfSection(optimisticDrop.section);
  const dropLifecycleSection = dropFolder === null ? optimisticDrop.section : "active";
  const sourceLifecycleSection =
    folderIdOfSection(optimisticDrop.sourceSection) === null
      ? optimisticDrop.sourceSection
      : canonicalSection === "settled"
        ? "settled"
        : "active";
  const folderLanded =
    optimisticDrop.folderId === undefined ||
    (input.folderIdByThreadKey.get(optimisticDrop.key) ?? null) === optimisticDrop.folderId;
  if (canonicalSection !== sourceLifecycleSection && canonicalSection !== dropLifecycleSection) {
    return true;
  }
  // The group write goes last, so the drop holds its place until that write lands.
  // With thread groups off the shells list no group, so the write could never show here.
  if (
    optimisticDrop.group &&
    (thread.group?.id ?? null) === optimisticDrop.group.from &&
    readEnvironmentThreadGroupsEnabled(thread.environmentId)
  )
    return false;
  if (optimisticDrop.order === null) {
    // Settle emits unpin/unsnooze too; hold projected fields and sort times until the whole move completes.
    if (
      canonicalSection === dropLifecycleSection &&
      folderLanded &&
      (dropLifecycleSection === "pinned" || thread.pinnedAt == null) &&
      (!optimisticDrop.clearsSnooze || thread.snoozedUntil == null)
    ) {
      return true;
    }
    return false;
  }
  if (canonicalSection !== dropLifecycleSection || !folderLanded) return false;
  if (optimisticDrop.clearsSnooze && thread.snoozedUntil != null) return false;
  const destinationKeys =
    dropLifecycleSection === "pinned"
      ? pinnedKeys
      : dropFolder !== null
        ? (input.folderKeysById.get(dropFolder) ?? EMPTY_KEYS)
        : activeKeys;
  const canonicalDestination = destinationKeys.flatMap((key) => {
    const canonical = canonicalByKey.get(key);
    return canonical === undefined ? [] : [canonical];
  });
  const keyByThread = new Map(
    canonicalDestination.map((thread) => [
      scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
      (dropLifecycleSection === "pinned" ? thread.pinOrderKey : thread.activeOrderKey) ?? null,
    ]),
  );
  const heldOrder = optimisticDrop.order;
  const heldKeys = new Set(heldOrder);
  const membershipChanged =
    destinationKeys.length !== heldOrder.length ||
    destinationKeys.some((key) => !heldKeys.has(key));
  const foreignKeyLanded = destinationKeys.some((threadKey) => {
    const currentKey = keyByThread.get(threadKey) ?? null;
    if (currentKey === (optimisticDrop.keysAtDrop.get(threadKey) ?? null)) return false;
    return currentKey !== optimisticDrop.assignedKeys.get(threadKey);
  });
  const allAssignmentsLanded = [...optimisticDrop.assignedKeys].every(
    ([threadKey, orderKey]) => keyByThread.get(threadKey) === orderKey,
  );
  return membershipChanged || foreignKeyLanded || allAssignmentsLanded;
}

// Build maps in a hook so the compiler can prove they are frozen and cache them.
function useSidebarLookups(excludedEnvironmentIds: ReadonlySet<EnvironmentId>) {
  const projects = useProjects();
  const environments = useEnvironmentIdentities();
  const allServerConfigs = useServerConfigs();
  const serverConfigs =
    excludedEnvironmentIds.size === 0
      ? allServerConfigs
      : new Map([...allServerConfigs].filter(([id]) => !excludedEnvironmentIds.has(id)));
  const providerEntriesByEnvironment = useAtomValue(sidebarProviderEntriesAtom);
  const projectGroups = useSidebarProjectGroups(excludedEnvironmentIds);
  const groupingSettings = useClientSettings(selectProjectGroupingSettings);
  const projectIconFallbacksByKey = useAtomValue(projectIconFallbacksByKeyAtom(groupingSettings));
  const environmentLabelById = new Map(
    environments.map((environment) => [environment.environmentId, environment.label] as const),
  );
  const projectByKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project] as const),
  );
  const projectDisplayNameByKey = new Map(
    projectGroups.flatMap((group) =>
      group.memberProjectRefs.map((ref) => {
        const key = `${ref.environmentId}:${ref.projectId}` as const;
        const project = projectByKey.get(key);
        return [
          key,
          project && isSubfolderOfRepositoryGroup(group.projectKey, project)
            ? project.title
            : group.displayName,
        ] as const;
      }),
    ),
  );
  return {
    environments,
    projects,
    serverConfigs,
    projectGroups,
    environmentLabelById,
    providerEntriesByEnvironment,
    projectByKey,
    projectDisplayNameByKey,
    projectIconFallbacksByKey,
  };
}

function canOperateThreads(
  threads: ReadonlyArray<Pick<SidebarThreadSummary, "environmentId">>,
  triage = false,
): boolean {
  return threads.every((thread) =>
    triage
      ? threadTriagePermitted(thread.environmentId)
      : readEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope),
  );
}

function checkThreadOperations(
  threads: ReadonlyArray<Pick<SidebarThreadSummary, "environmentId">>,
  triage = false,
  m: M,
): boolean {
  if (canOperateThreads(threads, triage)) return true;
  toastManager.add({
    type: "error",
    title: m(msg("Thread action unavailable")),
    description: m(msg("This connection cannot change one or more selected threads.")),
  });
  return false;
}

const SIDEBAR_DRAG_DISTANCE = 6;

// dnd-kit's 20% edge zone at full speed runs the list away while the pointer rests near the bottom.
const SIDEBAR_AUTO_SCROLL: AutoScrollOptions = { threshold: { x: 0, y: 0.05 }, acceleration: 3 };

const SIDEBAR_DRAG_LABEL_HEIGHT = 24;

declare module "@tanstack/react-router" {
  interface HistoryState {
    sidebarFileDropId?: string;
  }
}

let nextFileDropNavigationId = 0;

const scrollRecentSearchIntoView = (node: HTMLElement | null) => {
  node?.scrollIntoView({ block: "nearest" });
};

const threadSearchResultId = (index: number) => `sidebar-thread-search-result-${index}`;

// Continuations that outlive a render read the open thread from the router.
function readRouteThreadKey(router: AnyRouter): string | null {
  const target = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
  const draft =
    target?.kind === "draft"
      ? useComposerDraftStore.getState().getDraftSession(target.draftId)
      : null;
  const ref = resolveActiveThreadRouteRef(target, draft);
  return ref === null ? null : scopedThreadKey(ref);
}

export default function Sidebar({ routeReveal }: { routeReveal: SidebarRouteReveal }) {
  const gt = useGT();
  const messages = useMessages();
  const excludedIds = useUiStateStore((store) => store.sidebarExcludedEnvironmentIds);
  const excludedEnvironmentIds = new Set(excludedIds);
  const {
    environments,
    projects,
    serverConfigs,
    projectGroups,
    environmentLabelById,
    providerEntriesByEnvironment,
    projectByKey,
    projectDisplayNameByKey,
    projectIconFallbacksByKey,
  } = useSidebarLookups(excludedEnvironmentIds);
  const delegatedUnderParent = useDelegatedUnderParent();
  const router = useRouter();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const composerRef = useComposerHandleContext();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const confirmThreadDelete = useClientSettings((s) => s.confirmThreadDelete);
  const confirmThreadArchive = useClientSettings((s) => s.confirmThreadArchive);
  const timestampFormat = useClientSettings((s) => s.timestampFormat);
  const threadPopoutWindowsEnabled = useClientSettings((s) => s.threadPopoutWindowsEnabled);
  const projectGroupingSettings = useClientSettings(selectProjectGroupingSettings);
  const forkThreadStates = useForkThreadStates();
  const { addToFactory, removeFromFactory } = useFactoryMembership();
  const { addToReviewing, removeFromReviewing } = useReviewingMembership();
  const exportThread = useExportThread();
  const {
    settleThread,
    unsettleThread,
    snoozeThread,
    unsnoozeThread,
    pinThread,
    unpinThread,
    confirmAndUnpinThread,
    requestThreadGroupUnpinConfirmation,
    turnThreadIntoProject,
    reorderPinnedThread,
    reorderActiveThread,
    markThreadUnread,
    archiveThread,
    deleteThread,
  } = useThreadActions();
  const updateThreadMetadata = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  const regenerateThreadTitle = useOrchestrationCommand(threadEnvironment.regenerateTitle, {
    reportFailure: false,
  });
  const setThreadGroup = useOrchestrationCommand(threadEnvironment.setGroup, {
    reportFailure: false,
  });
  const { copyToClipboard: copyPathToClipboard } = useCopyToClipboard<{ path: string }>({
    onError: (error) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Failed to copy path`,
          description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
        }),
      );
    },
  });
  const { copyToClipboard: copyBranchToClipboard } = useCopyToClipboard<{ branch: string }>({
    target: {
      target: "branch name",
      unavailableMessage: msg("Clipboard API is unavailable while copying branch name."),
      failureMessage: msg("Failed to copy branch name to the clipboard."),
    },
    onError: (error) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Failed to copy branch`,
          description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
        }),
      );
    },
  });
  const { copyToClipboard: copyThreadIdToClipboard } = useCopyToClipboard<{ threadId: ThreadId }>({
    onError: (error) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Failed to copy thread ID`,
          description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
        }),
      );
    },
  });
  const boringSidebarEnabled = useClientSettings((settings) => settings.boringSidebarEnabled);
  const manualProjectOrder = useClientSettings(
    (settings) => settings.sidebarProjectSortOrder === "manual",
  );
  const folderRowsMultiline = useClientSettings((settings) => settings.boringSidebarMultilineRows);
  const compactThreadRows = useClientSettings((settings) => settings.sidebarCompactThreadRows);
  const groupTintEnabled = useClientSettings((settings) => settings.sidebarThreadGroupTint);
  const storedRowLayout = useClientSettings((settings) => settings.sidebarRowLayout);
  const newThreadContext = useHandleNewThread();
  // Row callbacks capture only the handler; the rest of the context changes with the route.
  const { handleNewThread } = newThreadContext;
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const clearSelection = useThreadSelectionStore((s) => s.clearSelection);
  const toggleThreadSelection = useThreadSelectionStore((s) => s.toggleThread);
  const rangeSelectTo = useThreadSelectionStore((s) => s.rangeSelectTo);
  const acknowledgeWoke = useMarkThreadVisited();
  // A Settings or Usage modal keeps the thread behind it current.
  const routeTarget = useShownThreadRouteTarget().shownTarget;
  const routeDraftThread = useComposerDraftStore((store) =>
    routeTarget?.kind === "draft" ? store.getDraftSession(routeTarget.draftId) : null,
  );
  const routeDraftRedirect = useComposerDraftStore((store) =>
    routeTarget?.kind === "draft" ? store.getPromotedDraftRedirect(routeTarget.draftId) : null,
  );
  const environmentMachineById = useEnvironmentMachines();
  const projectGroupsRef = useRef(projectGroups);
  const persistedProjectScopeKeys = useUiStateStore((store) => store.sidebarProjectScopeKeys);
  const setPersistedProjectScopeKeys = useUiStateStore((store) => store.setSidebarProjectScopeKeys);
  const allProjectSnapshotsReady = useAllEnvironmentProjectSnapshotsReady();
  const allProjectConfigsReady = useAtomValue(environmentProjects.projectConfigsReadyAtom);
  // Hold dropped rows until server placement is confirmed; block another pickup from replacing the hold.
  const [optimisticDrop, setOptimisticDrop] = useState<SidebarOptimisticDrop | null>(null);
  const threadSearchInputRef = useRef<HTMLInputElement>(null);
  const clearSearchHistoryRef = useRef<HTMLButtonElement>(null);
  const [searchFocused, setSearchFocused] = useState(false);
  const [threadSearchQuery, setThreadSearchQuery] = useState("");
  const recentSearches = useSearchQueryHistoryStore((state) => state.queries);
  const [searchHighlightKey, setSearchHighlightKey] = useState<string | null>(null);
  const [scrollActiveSearchResult, setScrollActiveSearchResult] = useState(true);
  const [isKeyboardSearchHighlight, setIsKeyboardSearchHighlight] = useState(false);
  const connectedEnvironmentIds = useConnectedEnvironmentIds().filter(
    (id) => !excludedEnvironmentIds.has(id),
  );
  const queuePendingFileDrop = useSidebarPendingFileDropStore((s) => s.queuePendingFileDrop);
  const clearPendingFileDrop = useSidebarPendingFileDropStore((s) => s.clearPendingFileDrop);
  const [renamingThreadRef, setRenamingThreadRef] = useState<ScopedThreadRef | null>(null);
  const canOperateRenamingThread = useEnvironmentScope(
    renamingThreadRef?.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );
  // Losing operate access cancels the rename without committing the title, so
  // the editor does not return and take focus when access comes back.
  if (renamingThreadRef !== null && !canOperateRenamingThread) setRenamingThreadRef(null);
  const renamingThreadKey =
    renamingThreadRef !== null && canOperateRenamingThread
      ? scopedThreadKey(renamingThreadRef)
      : null;
  const [renamingTitle, setRenamingTitle] = useState("");
  const renamingOriginalTitleRef = useRef("");
  const settlingThreadKeysRef = useRef(new Set<string>());
  const threadListRef = useRef<HTMLUListElement | null>(null);
  const searchResultsListRef = useRef<HTMLUListElement | null>(null);
  const sidebarContentRef = useRef<HTMLDivElement | null>(null);
  const dragLabelOffsetRef = useRef(0);
  const dragCarriedRef = useRef<{ height: number; contentHeight: number } | null>(null);
  const listMotionRef = useRef<ReturnType<typeof createSidebarListMotion> | null>(null);
  const shiftGuardRef = useRef<ReturnType<typeof createSidebarShiftGuard> | null>(null);
  const [dragState, setDragState] = useState<{
    readonly activeKey: string;
    readonly activeSection: SidebarSection;
    readonly occurredAt: string;
    readonly activationY: number | null;
    readonly targetSection: SidebarSection | null;
    /** The group the dragged thread would join or stay in. */
    readonly targetGroup: string | null;
    readonly contextDrag: boolean;
    /** Set while a folder heading, not a thread, is being dragged. */
    readonly folderId?: string;
    /** How far drop hints and a row turning into a card can reach past the list end. */
    readonly reach: number;
  } | null>(null);
  const dragSensorRef = useRef<SidebarPointerSensor | null>(null);
  const contextDragKeyRef = useRef<string | null>(null);
  const folderMoveRowRef = useRef<HTMLElement | null>(null);
  const dragScrollRef = useRef<{
    readonly viewport: Element;
    readonly top: number;
    readonly labelHeight: number;
    outside: boolean;
  } | null>(null);
  const [actionSweep, setActionSweep] = useState<{
    action: SidebarSweepAction;
    keys: ReadonlySet<string>;
  } | null>(null);
  const snoozingThreadKeysRef = useRef(new Set<string>());
  const removeFromSelection = useThreadSelectionStore((s) => s.removeFromSelection);
  const openAddProjectCommandPalette = useStableCallback(() => {
    if (isMobile) setOpenMobile(false);
    openCommandPalette({ open: "add-project" });
  });
  const routeThreadRef = resolveActiveThreadRouteRef(
    routeTarget,
    routeDraftThread,
    routeDraftRedirect,
  );
  const routeThreadKey = routeThreadRef ? scopedThreadKey(routeThreadRef) : null;

  // A selection made under one scope can hold threads the next scope hides.
  // The viewport outlives the scope and does not anchor, so a new list starts at the top.
  const setProjectScopeKeys = useStableCallback((keys: readonly string[]) => {
    clearSelection();
    setPersistedProjectScopeKeys(keys);
    scrollSidebarToTop(sidebarContentRef.current);
  });
  // A scope whose project is gone reads as all projects once every snapshot has
  // loaded. The stored keys are left alone, so the scope returns with its project.
  // An archived project's scope reads as all projects, matching the menu.
  const scopeGroups = pickableProjectGroups(projectGroups);
  const {
    projectScopeKeys: chosenProjectScopeKeys,
    projectGroups: chosenProjectGroups,
    scopedProjectKeys: chosenScopeProjectKeys,
  } = resolveSidebarProjectScope({
    groups: projectGroups,
    keys: persistedProjectScopeKeys,
    settings: projectGroupingSettings,
    canClearMissingScope: allProjectSnapshotsReady && allProjectConfigsReady,
  });
  const isSearchingThreads = threadSearchQuery.trim().length > 0;
  const showRecentSearches = searchFocused && !isSearchingThreads && recentSearches.length > 0;
  const showThreadList = !isSearchingThreads && !showRecentSearches;
  const allThreads = useQuietThreadShells(isSearchingThreads);
  const threads =
    excludedEnvironmentIds.size === 0
      ? allThreads
      : allThreads.filter((thread) => !excludedEnvironmentIds.has(thread.environmentId));
  const promotingDraftThreadKeys = usePromotingDraftThreadKeys();
  const listedThreads =
    promotingDraftThreadKeys.length === 0
      ? threads
      : threads.map((thread) =>
          promotingDraftThreadKeys.includes(threadShellKey(thread))
            ? asLaunchingThread(thread)
            : thread,
        );
  const routeRowThreadKey =
    routeThreadRef === null
      ? null
      : scopedThreadKey(resolveListedAncestorThreadRef(routeThreadRef, threads));
  // The open draft's first send names its thread in place; a finalized draft reached by
  // navigation resolves through its redirect instead, and still reveals.
  const routeKeyInPlace = routeDraftThread?.promotedTo != null;

  // History, the palette and links can open a thread the scope hides or the list
  // scrolled away; a remount starts at the top, so each mount scrolls to the open
  // thread once. Render decides the widening, so the first frame of the new route
  // already lists the row; the active row's ref callback scrolls to it.
  const { widensScope: revealWidensScope } = resolveSidebarRouteReveal({
    reveal: routeReveal,
    routeKey: routeRowThreadKey,
    routeKeyInPlace,
    isSearching: !showThreadList,
    scopedProjectKeys: chosenScopeProjectKeys,
    delegatedUnderParent,
    findThread: (key) => threads.find((candidate) => threadShellKey(candidate) === key),
  });
  const projectScopeKeys = revealWidensScope ? [] : chosenProjectScopeKeys;
  const projectScopeKey = JSON.stringify([projectScopeKeys, excludedIds]);
  const changeEnvironmentFilter = useStableCallback((next: ReadonlySet<EnvironmentId>) => {
    const keys = filterSidebarProjectScopeKeysByEnvironment({
      groups: projectGroups,
      environmentIds: environments.map((environment) => environment.environmentId),
      keys: persistedProjectScopeKeys,
      settings: projectGroupingSettings,
      excludedEnvironmentIds: next,
    });
    clearSelection();
    setSearchHighlightKey(null);
    scrollSidebarToTop(sidebarContentRef.current);
    useUiStateStore.setState({
      sidebarExcludedEnvironmentIds: [...next],
      sidebarProjectScopeKeys: [...keys],
    });
  });
  const toggleProjectScopeKey = useStableCallback((key: string) =>
    setProjectScopeKeys(
      projectScopeKeys.includes(key)
        ? persistedProjectScopeKeys.filter(
            (candidate) =>
              resolveSidebarProjectScopeKey({
                groups: projectGroups,
                key: candidate,
                settings: projectGroupingSettings,
              }) !== key,
          )
        : [...persistedProjectScopeKeys, key],
    ),
  );
  // The widened scope outlives the reveal, so it is written back to the persisted
  // scope. Route changes arrive from history, links and the palette, and only this
  // component holds the project groups that decide a widening, so no single
  // navigation handler can make the write.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- writes a route reveal's widened project scope back to the persisted sidebar scope and clears selection
  useEffect(() => {
    if (!revealWidensScope) return;
    clearSelection();
    setPersistedProjectScopeKeys([]);
  }, [clearSelection, revealWidensScope, setPersistedProjectScopeKeys]);
  const revealActiveRow = useActiveRowReveal(routeReveal, routeRowThreadKey, routeKeyInPlace);
  const [departingThreadKey, setDepartingThreadKey] = useState<string | null>(null);
  if (departingThreadKey !== null && departingThreadKey !== routeThreadKey) {
    setDepartingThreadKey(null);
  }
  const departRouteThread = (threadKey: string) => setDepartingThreadKey(threadKey);
  const stayOnRouteThread = (threadKey: string) =>
    setDepartingThreadKey((current) => (current === threadKey ? null : current));
  const showProjectEnvironments = projectGroupsSpanEnvironments(projectGroups);
  const rowLayout = resolveSidebarRowLayout(storedRowLayout);
  const scopedProjectGroups = revealWidensScope ? [] : chosenProjectGroups;
  const scopedProjectRefs = scopedProjectGroups.flatMap((project) => project.memberProjectRefs);
  const scopedProjectKeys = revealWidensScope ? null : chosenScopeProjectKeys;
  const threadSearch = useThreadSearch(
    connectedEnvironmentIds,
    threadSearchQuery,
    scopedProjectGroups.length === 0
      ? {}
      : { projectIdsByEnvironment: groupProjectIdsByEnvironment(scopedProjectRefs) },
  );
  const routeDraftIdForRows = routeTarget?.kind === "draft" ? routeTarget.draftId : null;
  const draftTerminalLabels = useDraftTerminalLabels();
  const visibleDraftSessionCount = useComposerDraftStore((store) => {
    let count = 0;
    for (const [draftKey, session] of Object.entries(store.draftThreadsByThreadKey)) {
      if (session.promotedTo != null) {
        continue;
      }
      if (
        draftTerminalLabel(session, draftTerminalLabels) === null &&
        !composerDraftHasUserContent(store.draftsByThreadKey[draftKey])
      ) {
        continue;
      }
      if (
        scopedProjectKeys !== null &&
        !scopedProjectKeys.has(`${session.environmentId}:${session.projectId}`)
      ) {
        continue;
      }
      count += 1;
    }
    return count;
  });

  const openProjectSettings = useStableCallback(
    (projectGroup: SidebarProjectSnapshot, projectRef?: ScopedProjectRef) => {
      if (isMobile) {
        setOpenMobile(false);
      }
      void router.navigate({
        to: "/projects/$projectKey",
        params: {
          projectKey: getSidebarProjectSettingsKey(
            projectGroup,
            projectGroupingSettings,
            projects,
            projectRef,
          ),
        },
      });
    },
  );
  const { canPinProjectGroup: canPinProject, setProjectGroupPinned } = useProjectPin();
  const [draggedProjectKey, setDraggedProjectKey] = useState<string | null>(null);
  const draggedProject =
    draggedProjectKey === null
      ? undefined
      : projectGroups.find((group) => group.projectKey === draggedProjectKey);
  const dropProject = useStableCallback((target: SidebarProjectSnapshot) => {
    if (!draggedProject) return;
    useUiStateStore
      .getState()
      .reorderProjects(
        projectGroups,
        projectGroups.indexOf(draggedProject),
        projectGroups.indexOf(target),
      );
    setDraggedProjectKey(null);
  });
  const startThreadInProjectFolder = useStableCallback((group: SidebarProjectSnapshot) => {
    if (isMobile) setOpenMobile(false);
    const [entry] = buildSidebarProjectPickerEntries({
      groups: [group],
      preferredProjectRef: resolveThreadActionProjectRef({
        ...newThreadContext,
        activeThread: newThreadContext.activeThread ?? undefined,
      }),
    });
    const target = entry?.targetProject ?? group;
    void handleNewThread(scopeProjectRef(target.environmentId, target.id));
  });
  const handleProjectFolderContextMenu = useStableCallback(
    (
      group: SidebarProjectSnapshot,
      position: { x: number; y: number },
      source: ContextMenuSource,
    ) => {
      const api = readLocalApi();
      if (!api) return;
      void (async () => {
        const clicked = await settlePromise(() =>
          api.contextMenu.show(
            [
              { id: "new-thread", label: gt`New thread` },
              { id: "copy-path", label: gt`Copy path` },
              ...(canPinProject(group)
                ? [
                    group.pinned
                      ? { id: "unpin", label: gt`Unpin project`, icon: "pin-off" }
                      : { id: "pin", label: gt`Pin project`, icon: "pin" },
                  ]
                : []),
              { id: "project-settings", label: gt`Project settings`, icon: "settings" },
            ],
            position,
            source,
          ),
        );
        if (clicked._tag === "Failure") return;
        switch (clicked.value) {
          case "new-thread":
            startThreadInProjectFolder(group);
            return;
          case "copy-path":
            copyPathToClipboard(group.workspaceRoot, { path: group.workspaceRoot });
            return;
          case "pin":
          case "unpin":
            setProjectGroupPinned(group, clicked.value === "pin");
            return;
          case "project-settings":
            openProjectSettings(group);
            return;
        }
      })();
    },
  );

  const {
    workingShelfEnabled,
    pinnedThreads,
    draggableThreadKeys,
    activeReorderableThreadKeys,
    activeThreads,
    workingThreads,
    snoozedThreads,
    settledThreads,
    visibleThreads,
    inboxReturnAt,
    snoozeNow,
    searchableThreads,
    settledVisibleCount,
    settledCount,
    olderSettledShelf,
    olderSettledFailed,
    hiddenSettledCount,
    showMoreSettled,
    settledShelfExpanded,
    toggleSettledShelf,
    snoozedShelfExpanded,
    toggleSnoozedShelf,
    workingShelfExpanded,
    toggleWorkingShelf,
    projectFolders,
    toggleProjectFolder,
    renderedSettledThreads,
    visibleSnoozedThreads,
    visibleWorkingThreads,
    orderedThreadKeys: allOrderedThreadKeys,
    threadByKey,
    settledThreadKeys,
    snoozedThreadKeys,
    sectionByThreadKey,
    pinnedKeys,
    activeKeys,
    threadFolders,
    folderGroups,
    folderIdByThreadKey,
    folderKeysById,
    toggleFolder,
    forgetFolder,
    setOptimisticFolderOrder,
  } = useSidebarThreads({
    projectScopeKey,
    scopedProjectKeys,
    serverConfigs,
    connectedEnvironmentIds,
    optimisticDrop,
    threads: listedThreads,
    delegatedUnderParent,
    routeRowThreadKey,
    departingThreadKey,
    folderGroups: boringSidebarEnabled
      ? scopedProjectGroups.length === 0
        ? // An archived project keeps a folder for its active threads, below the rest.
          [...scopeGroups, ...projectGroups.filter((project) => project.archived)]
        : scopedProjectGroups
      : null,
    keepEmptyFolders: (group) =>
      scopedProjectGroups.length > 0 || (group.pinned && !group.archived),
  });

  const setThreadGroups = useSetThreadGroups();
  const { outlines, groupOutlines, groupOutlinesByGroup, toggleGroup, orderedThreadKeys } =
    useSidebarOutlines({
      sections: [
        ["pinned", pinnedThreads],
        ["active", projectFolders === null ? activeThreads : []],
        ["working", workingShelfExpanded ? visibleWorkingThreads : []],
        ["snoozed", snoozedShelfExpanded ? visibleSnoozedThreads : []],
        ["settled", settledShelfExpanded ? renderedSettledThreads : []],
      ],
      routeKey: routeRowThreadKey,
      threadKeys: allOrderedThreadKeys,
      settledThreads,
      loadedThreads: threads,
    });
  // Unpin group also covers pinned members the outline hides (other projects, snoozed, settled),
  // since any of them would bring the group back to Pinned.
  const pinnedThreadsByGroup = threadGroups(
    threads.filter((thread) => thread.archivedAt === null && thread.pinnedAt != null),
  );
  const groupPinTargets = (outline: Parameters<typeof SidebarThreadGroup>[0]["outline"]) =>
    outline.section === "pinned"
      ? (pinnedThreadsByGroup.get(outline.group.id) ?? EMPTY_THREADS)
      : outline.members;
  // Ranked across environments as the palette ranks them, so one
  // environment's list does not sit above another's better matches; rows
  // already shown keep their places while slower environments answer.
  const threadByMatchKey =
    threadSearch.matches.length === 0
      ? null
      : new Map(
          searchableThreads.map((thread) => [
            threadSearchMatchKey({ environmentId: thread.environmentId, threadId: thread.id }),
            thread,
          ]),
        );
  const rankedServerMatches =
    threadByMatchKey === null
      ? []
      : rankMessageMatches(
          threadSearch.matches,
          (match) => {
            const thread = threadByMatchKey.get(threadSearchMatchKey(match));
            return thread ? threadSearchSubject(thread, null) : undefined;
          },
          foldSearchQuery(threadSearchQuery),
          // oxlint-disable-next-line react/purity -- Recency ranking samples the clock when the search matches change; the compiler recomputes it only then.
          Date.now(),
          // A list filter, as on mobile: a pick would move rows unexplained.
          { picks: false },
        );
  const serverMatchByKey = new Map(
    rankedServerMatches.map((match) => [threadSearchMatchKey(match), match] as const),
  );
  const [shownMessageOrder, setShownMessageOrder] = useState<ShownOrder | null>(null);
  const messageOrder = nextShownOrder(
    shownMessageOrder,
    threadSearch.query,
    [...serverMatchByKey.keys()],
    Number.POSITIVE_INFINITY,
  );
  if (messageOrder !== shownMessageOrder) setShownMessageOrder(messageOrder);
  const { titleMatches: threadTitleResults, contentMatches: threadContentResults } =
    searchSidebarThreads(searchableThreads, threadSearchQuery, new Set(messageOrder.keys));
  const threadSearchResults = [...threadTitleResults, ...threadContentResults];
  // Only rows listed for their messages show one, and open find on it.
  const threadSearchMatchByKey = new Map(
    threadContentResults.flatMap((thread) => {
      const key = threadSearchMatchKey({
        environmentId: thread.environmentId,
        threadId: thread.id,
      });
      const match = serverMatchByKey.get(key);
      return match ? [[key, match] as const] : [];
    }),
  );
  const searchResultKeys = showRecentSearches
    ? recentSearches
    : threadSearchResults.map((thread) =>
        scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
      );

  // The highlight follows its thread, so rows that arrive late do not move
  // it under Enter; a new query starts at the top.
  const searchHighlightIndex =
    searchHighlightKey === null ? -1 : searchResultKeys.indexOf(searchHighlightKey);
  const activeSearchResultIndex = showRecentSearches
    ? searchHighlightIndex
    : Math.max(0, searchHighlightIndex);
  if (searchHighlightIndex < 0 && !scrollActiveSearchResult) {
    setScrollActiveSearchResult(true);
  }
  const highlightSearchResult = (index: number, keyboard: boolean) => {
    setScrollActiveSearchResult(keyboard);
    setIsKeyboardSearchHighlight(keyboard);
    setSearchHighlightKey(searchResultKeys[index] ?? null);
  };

  const orderedThreadKeysRef = useRef(orderedThreadKeys);
  // Read changing maps/sets through refs so streamed events preserve row callbacks.
  const threadByKeyRef = useRef(threadByKey);
  // Folder-wide actions reach every member, parked ones too, so they read
  // the whole shell list and the membership map through refs.
  const threadsRef = useRef(threads);
  const folderIdByThreadKeyRef = useRef(folderIdByThreadKey);
  const threadFoldersRef = useRef<ThreadFoldersApi>(threadFolders);
  const setThreadFolder = useSetThreadFolder();
  const settledThreadKeysRef = useRef(settledThreadKeys);
  const snoozedThreadKeysRef = useRef(snoozedThreadKeys);

  const { draftIds, routeDraftComposer } = useSidebarDrafts(
    scopedProjectKeys,
    routeDraftIdForRows,
    draftTerminalLabels,
    excludedEnvironmentIds,
  );
  // Draft rows sit above the threads, so jumps and traversal reach them first.
  // Search hides them, so they drop out while it is open.
  const listedDraftIds = showThreadList ? draftIds : EMPTY_DRAFT_IDS;
  const draftIdByRowKey = new Map<string, DraftId>(listedDraftIds.map((id) => [`draft:${id}`, id]));
  const orderedRowKeys = [...draftIdByRowKey.keys(), ...orderedThreadKeys];
  const routeDraftRowKey = `draft:${routeDraftIdForRows}`;
  const routeRowKey = draftIdByRowKey.has(routeDraftRowKey) ? routeDraftRowKey : routeRowThreadKey;

  const jumpLabelByKey = (() => {
    const mapping = new Map<string, string>();
    for (const [index, rowKey] of orderedRowKeys.entries()) {
      const jumpCommand = threadJumpCommandForIndex(index);
      if (!jumpCommand) break;
      const label = shortcutLabelForCommand(keybindings, jumpCommand);
      if (label) mapping.set(rowKey, label);
    }
    return mapping;
  })();

  const navigateToThread = (threadRef: ScopedThreadRef, state?: HistoryState) => {
    if (useThreadSelectionStore.getState().selectedThreadKeys.size > 0) {
      clearSelection();
    }
    if (isMobile) {
      setOpenMobile(false);
    }
    return router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(threadRef),
      ...(state ? { state } : {}),
    });
  };

  const navigateToDraft = (draftId: DraftId, state?: HistoryState) => {
    clearSelection();
    if (isMobile) {
      setOpenMobile(false);
    }
    return router.navigate({
      to: "/draft/$draftId",
      params: { draftId },
      ...(state ? { state } : {}),
    });
  };

  const handleFileDrop = async (target: ScopedThreadRef | DraftId, files: File[]) => {
    const location =
      typeof target === "string"
        ? ({ to: "/draft/$draftId", params: { draftId: target } } as const)
        : ({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(target) } as const);
    const landedBefore = router.buildLocation(location).pathname === router.state.location.pathname;
    if (landedBefore) {
      queuePendingFileDrop({ target, files });
      return;
    }

    // Hand files to the composer only once this drop's own history entry commits. Wait on that
    // entry, not navigate: TanStack leaves navigate pending when a blocker declines the push,
    // and settles it early when a later navigation starts.
    const navigationId = `sidebar-file-drop-${(nextFileDropNavigationId += 1)}`;
    const settled = Promise.withResolvers<void>();
    let queuedId: string | null = null;
    const unsubscribeCommit = router.history.subscribe(({ location }) => {
      if (location.state.sidebarFileDropId !== navigationId) return;
      if (queuedId === null) queuedId = queuePendingFileDrop({ target, files });
      settled.resolve();
    });
    const unsubscribeBlocked = onNavigationBlocked(router.history, (state) => {
      if (state.sidebarFileDropId === navigationId) settled.resolve();
    });
    const state = { sidebarFileDropId: navigationId };
    const navigation =
      typeof target === "string" ? navigateToDraft(target, state) : navigateToThread(target, state);
    navigation.catch(() => {
      if (queuedId !== null) clearPendingFileDrop(queuedId);
      settled.resolve();
    });
    await settled.promise;
    unsubscribeCommit();
    unsubscribeBlocked();
  };

  const changeThreadSearch = (query: string) => {
    setThreadSearchQuery(query);
    setScrollActiveSearchResult(true);
    setIsKeyboardSearchHighlight(false);
    setSearchHighlightKey(null);
  };
  const clearThreadSearch = () => {
    useSearchQueryHistoryStore.getState().remember(threadSearchQuery);
    changeThreadSearch("");
  };
  const selectThreadSearchResult = (thread: EnvironmentThreadShell) => {
    const ref = scopeThreadRef(thread.environmentId, thread.id);
    // A row listed for a message match opens find on it, as the palette does.
    const match = threadSearchMatchByKey.get(
      threadSearchMatchKey({ environmentId: thread.environmentId, threadId: thread.id }),
    );
    const query = threadSearch.query;
    clearThreadSearch();
    navigateToThread(ref);
    if (match) openThreadFindOnQuery(scopedThreadKey(ref), findForMessageMatch(match, query));
  };
  const handleThreadSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape" && !showThreadList) {
      event.preventDefault();
      event.stopPropagation();
      if (isSearchingThreads) clearThreadSearch();
      else event.currentTarget.blur();
      return;
    }
    const count = searchResultKeys.length;
    if (count === 0) {
      if (event.key === "Enter" && isSearchingThreads)
        useSearchQueryHistoryStore.getState().remember(threadSearchQuery);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const from = activeSearchResultIndex < 0 && step < 0 ? 0 : activeSearchResultIndex;
      highlightSearchResult((from + step + count) % count, true);
      return;
    }
    if (event.key === "Enter" && activeSearchResultIndex >= 0) {
      event.preventDefault();
      if (showRecentSearches) {
        changeThreadSearch(recentSearches[activeSearchResultIndex]!);
        return;
      }
      const result = threadSearchResults[activeSearchResultIndex];
      if (result) selectThreadSearchResult(result);
    }
  };

  // The ref write stops the compiler memoizing this, and every row receives it.
  const startThreadRename = useStableCallback((threadRef: ScopedThreadRef, title: string) => {
    if (!readEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope)) return;
    setRenamingThreadRef(threadRef);
    setRenamingTitle(title);
    renamingOriginalTitleRef.current = title;
  });
  const cancelThreadRename = () => setRenamingThreadRef(null);
  const commitThreadRename = (threadRef: ScopedThreadRef, title: string) => {
    const originalTitle = renamingOriginalTitleRef.current;
    void (async () => {
      if (!readEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope)) return;
      const trimmed = title.trim();
      setRenamingThreadRef(null);
      if (trimmed.length === 0) {
        toastManager.add({ type: "warning", title: gt`Thread title cannot be empty` });
        return;
      }
      if (trimmed === originalTitle) return;
      const result = await updateThreadMetadata({
        environmentId: threadRef.environmentId,
        input: { threadId: threadRef.threadId, title: trimmed },
      });
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Failed to rename thread`,
            description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
          }),
        );
      }
    })();
  };

  const readOpensPullRequestsInRightPanel = useStableCallback(() => routeThreadRef !== null);
  const handleThreadClick = (event: ReactMouseEvent, threadRef: ScopedThreadRef) => {
    if (isSidebarNestedLinkClick(event.target)) return;
    const isMac = isMacPlatform(navigator.platform);
    const isModClick = isMac ? event.metaKey : event.ctrlKey;
    const threadKey = scopedThreadKey(threadRef);
    const openThreadKey =
      routeRowThreadKey !== null && orderedThreadKeysRef.current.includes(routeRowThreadKey)
        ? routeRowThreadKey
        : null;
    if (isModClick) {
      event.preventDefault();
      toggleThreadSelection(threadKey, openThreadKey);
      return;
    }
    if (event.shiftKey) {
      event.preventDefault();
      rangeSelectTo(threadKey, orderedThreadKeysRef.current, openThreadKey);
      return;
    }
    // macOS keeps counting quick clicks across rows, so only the open row's trailing click is a double-click.
    if (routeThreadKey === threadKey) {
      if (isTrailingDoubleClick(event.detail)) return;
      // Staying on the same route skips the usual thread-entry focus effect.
      if (event.detail === 1 && !isMobile && !window.matchMedia("(pointer: coarse)").matches) {
        const { terminalOpen } = selectThreadTerminalUiState(
          useTerminalUiStateStore.getState().terminalUiStateByThreadKey,
          threadRef,
        );
        if (!terminalOpen) composerRef?.current?.focusAtEnd();
      }
    }
    navigateToThread(threadRef);
    if (routeThreadKey !== threadKey) return;
    const doc = event.currentTarget.ownerDocument;
    restoreFocusOnThreadReenter(threadRef, doc);
    if (renamingThreadKey === threadKey) return;
    // Focus left the row, so its own F2 rename cannot see the key; honour F2 as the next key.
    const disarm = () => {
      doc.removeEventListener("keydown", onNextKey, true);
      doc.removeEventListener("pointerdown", disarm, true);
    };
    const onNextKey = (keyEvent: KeyboardEvent) => {
      disarm();
      const thread = threadByKeyRef.current.get(threadKey);
      if (keyEvent.key !== "F2" || keyEvent.defaultPrevented || !thread) return;
      // Focus may be back in a terminal, which must not also send F2 to its program.
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      startThreadRename(threadRef, thread.title);
    };
    doc.addEventListener("keydown", onNextKey, true);
    doc.addEventListener("pointerdown", disarm, true);
  };

  // Snapshot navigation before partition mutation; background parks use a null plan.
  const planForwardNavigation = (
    threadKey: string,
    coParkingKeys?: ReadonlySet<string>,
  ): (() => void) | null => {
    if (readRouteThreadKey(router) !== threadKey) return null;
    const shell = threadByKeyRef.current.get(threadKey);
    const orderedKeys = orderedThreadKeysRef.current;
    const settledKeys = settledThreadKeysRef.current;
    const snoozedKeys = snoozedThreadKeysRef.current;
    const currentIndex = orderedKeys.indexOf(threadKey);
    const nextCardKey =
      currentIndex === -1
        ? null
        : ([...orderedKeys.slice(currentIndex + 1), ...orderedKeys.slice(0, currentIndex)].find(
            (key) => !settledKeys.has(key) && !snoozedKeys.has(key) && !coParkingKeys?.has(key),
          ) ?? null);
    const nextThread = nextCardKey ? threadByKeyRef.current.get(nextCardKey) : null;
    return nextThread
      ? () => navigateToThread(scopeThreadRef(nextThread.environmentId, nextThread.id))
      : shell
        ? () => void handleNewThread(scopeProjectRef(shell.environmentId, shell.projectId))
        : () => void router.navigate({ to: "/" });
  };

  const attemptSettle = (
    threadRef: ScopedThreadRef,
    opts: { coSettlingKeys?: ReadonlySet<string> } = {},
  ) => {
    void (async () => {
      const threadKey = scopedThreadKey(threadRef);
      if (settlingThreadKeysRef.current.has(threadKey)) return;
      settlingThreadKeysRef.current.add(threadKey);
      const navigateAfterSettle = planForwardNavigation(threadKey, opts.coSettlingKeys);
      if (navigateAfterSettle) departRouteThread(threadKey);
      const result = await settleThread(threadRef);
      settlingThreadKeysRef.current.delete(threadKey);
      if (result._tag === "Failure") {
        stayOnRouteThread(threadKey);
        if (!isAtomCommandInterrupted(result)) {
          const error = squashAtomCommandFailure(result);
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: gt`Failed to settle thread`,
              description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
            }),
          );
        }
        return;
      }
      if (
        shouldNavigateAfterThreadPark({
          threadKey,
          currentThreadKey: readRouteThreadKey(router),
          action: "settle",
          now: new Date().toISOString(),
          thread: readThreadShell(threadRef),
        })
      ) {
        navigateAfterSettle?.();
      } else {
        stayOnRouteThread(threadKey);
      }
    })();
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this sidebar's settle handler in the module-level settleAndAdvance registry
  useEffect(() => registerSettleAndAdvance(attemptSettle), [attemptSettle]);
  // Send-and-next stops at the end of the list (new thread) instead of wrapping to the top.
  const planNextThreadStable = useStableCallback(
    (threadRef: ScopedThreadRef) => planForwardNavigation(scopedThreadKey(threadRef)) ?? (() => {}),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this sidebar's list order in the module-level advanceToNextThread registry
  useEffect(() => registerAdvanceToNextThread(planNextThreadStable), [planNextThreadStable]);
  const settleThreads = (threadKeys: readonly string[]) => {
    const coSettlingKeys = new Set(threadKeys);
    for (const threadKey of threadKeys) {
      const thread = threadByKeyRef.current.get(threadKey);
      if (!thread || thread.settledOverride === "settled") continue;
      attemptSettle(scopeThreadRef(thread.environmentId, thread.id), { coSettlingKeys });
    }
  };
  const attemptUnsettle = (threadRef: ScopedThreadRef) => {
    void (async () => {
      const result = await unsettleThread(threadRef);
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Failed to un-settle thread`,
            description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
          }),
        );
      }
    })();
  };
  const attemptUnsnooze = (threadRef: ScopedThreadRef) => {
    void (async () => {
      const result = await unsnoozeThread(threadRef);
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Failed to wake thread`,
            description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
          }),
        );
      }
    })();
  };
  const restrictBelowPins: Modifier = (args) =>
    restrictBelowSidebarLabel(args, dragLabelOffsetRef.current);
  const restrictCarriedRows: Modifier = (args) =>
    restrictCarriedRowsToScrollContent(args, dragCarriedRef.current);
  const dndModifiers = [
    restrictToVerticalAxis,
    restrictBelowPins,
    restrictToFirstScrollableAncestor,
    // Last: keeping the heading on screen must not push its members past the content end.
    restrictCarriedRows,
  ];
  const attachListMotionRef = (node: HTMLUListElement) => {
    threadListRef.current = node;
    const motion = createSidebarListMotion(node);
    listMotionRef.current = motion;
    motion.update(false);
    const shiftGuard = createSidebarShiftGuard(node);
    shiftGuardRef.current = shiftGuard;
    return () => {
      // Search replaces this list while the Sidebar stays mounted, and a drag
      // whose rows are gone can never drop. The compiler memoizes this callback
      // with no deps (it reads only refs), so the cleanup runs only on unmount.
      dragSensorRef.current?.cancel();
      motion.dispose();
      shiftGuard.dispose();
      if (listMotionRef.current === motion) listMotionRef.current = null;
      if (shiftGuardRef.current === shiftGuard) shiftGuardRef.current = null;
      if (threadListRef.current === node) threadListRef.current = null;
    };
  };

  const attachTreeRef = (node: HTMLUListElement) => {
    const detachMotion = attachListMotionRef(node);
    const detachTree = attachSidebarTree(node);
    return () => {
      detachTree?.();
      detachMotion();
    };
  };

  // Folder rows drag out to the composer or onto another project's folder. Folders own their
  // order, so nothing sorts in the list.
  const isContextDrag =
    projectFolders !== null ||
    dragState?.contextDrag === true ||
    dragState?.activeSection === "working";
  const dragTargetSection = isContextDrag ? null : (dragState?.targetSection ?? null);
  const finishThreadDrag = (started: boolean) => {
    dragSensorRef.current = null;
    contextDragKeyRef.current = null;
    dragScrollRef.current = null;
    endThreadContextDrag();
    showFolderMoveTarget(null);
    if (started) {
      listMotionRef.current?.release(0);
      setDragState(null);
    }
  };
  const attachDragSensor = (sensor: SidebarPointerSensor) => {
    dragSensorRef.current = sensor;
  };
  const cancelThreadDrag = () => {
    dragSensorRef.current?.cancel();
  };
  // A dragged heading carries the listed threads of its group. The callbacks below read refs
  // only: a render value here would stop the compiler from caching them.
  const groupDragThreads = (key: string) => {
    const groupId = outlineGroupId(key);
    const section = outlineSection(key);
    // A group can list in two sections. The heading carries the rows under it only.
    return groupId === undefined
      ? []
      : [...threadByKeyRef.current.values()].filter(
          (thread) =>
            thread.group?.id === groupId &&
            sectionByThreadKeyRef.current.get(threadShellKey(thread)) === section,
        );
  };
  const contextDragThreads = (): ReadonlyArray<ScopedThreadRef> => {
    const key = contextDragKeyRef.current;
    if (key === null) return [];
    const members = groupDragThreads(key);
    if (members.length > 0)
      return members.map((member) => scopeThreadRef(member.environmentId, member.id));
    const selected = useThreadSelectionStore.getState().selectedThreadKeys;
    const keys = selected.has(key) ? [...selected] : [key];
    return keys.flatMap((candidate) => {
      const ref = parseScopedThreadKey(candidate);
      return ref ? [ref] : [];
    });
  };
  // The folder a lone thread would move to, opened in the menu's "Move to project" dialog.
  const resolveFolderMove = (point: { x: number; y: number }) => {
    const key = contextDragKeyRef.current;
    const thread = key === null ? undefined : threadByKeyRef.current.get(key);
    if (
      !thread ||
      contextDragThreads().length !== 1 ||
      !canMoveThreadWorkspace(thread) ||
      !threadRuntimeCanArchive(thread.runtime)
    ) {
      return null;
    }
    const row = document
      .elementFromPoint(point.x, point.y)
      ?.closest<HTMLElement>("[data-project-folder]");
    const group = row
      ? projectGroupsRef.current.find((group) => group.projectKey === row.dataset.projectFolder)
      : undefined;
    const members = group?.memberProjects.filter(
      (member) => member.environmentId === thread.environmentId,
    );
    if (!row || !members || members.some((member) => member.id === thread.projectId)) return null;
    const project = members.find((member) => !member.archivedAt && !member.isScratch);
    return project ? { row, thread, projectId: project.id } : null;
  };
  const showFolderMoveTarget = (row: HTMLElement | null) => {
    if (folderMoveRowRef.current === row) return;
    folderMoveRowRef.current?.removeAttribute("data-thread-move-over");
    row?.setAttribute("data-thread-move-over", "");
    folderMoveRowRef.current = row;
  };
  const pointerOutsideThreadList = (point: { x: number; y: number }) => {
    // Search results replace the thread list, so only one of them is mounted.
    const bounds = (threadListRef.current ?? searchResultsListRef.current)?.getBoundingClientRect();
    return bounds !== undefined && (point.x < bounds.left || point.x > bounds.right);
  };
  // The path out of the list often crosses dnd-kit's edge zone, which autoscrolls the sidebar.
  const restoreDragScroll = () => {
    const scroll = dragScrollRef.current;
    if (scroll && scroll.viewport.scrollTop !== scroll.top) scroll.viewport.scrollTop = scroll.top;
  };
  const moveThreadContextDrag = (point: { x: number; y: number }) => {
    // Search results cannot reorder, so their context preview starts inside the list.
    const contextDrag = searchResultsListRef.current !== null || pointerOutsideThreadList(point);
    const scroll = dragScrollRef.current;
    const updateDragState = () =>
      setDragState((current) =>
        current === null || current.contextDrag === contextDrag
          ? current
          : { ...current, contextDrag },
      );
    // The list regains the labels' room before the scroll back, or a short list clamps it.
    if (!contextDrag && scroll?.outside) flushSync(updateDragState);
    else updateDragState();
    const folderMove = contextDrag ? null : resolveFolderMove(point);
    showFolderMoveTarget(folderMove?.row ?? null);
    if (!contextDrag) {
      if (scroll?.outside) {
        scroll.outside = false;
        scroll.viewport.scrollTop = scroll.top + scroll.labelHeight;
      }
      if (folderMove === null) {
        endThreadContextDrag();
        return false;
      }
      moveThreadContextDragGhost(point, {
        title: folderMove.thread.title.trim() || gt`Thread`,
        count: 1,
      });
      return true;
    }
    restoreDragScroll();
    const threads = contextDragThreads();
    const dragKey = contextDragKeyRef.current ?? "";
    const threadRef = parseScopedThreadKey(dragKey);
    const title =
      groupDragThreads(dragKey)[0]?.group?.name ||
      (threadRef && readThreadShell(threadRef)?.title.trim()) ||
      gt`Thread`;
    moveThreadContextDragGhost(point, { title, count: threads.length });
    return true;
  };
  const dropThreadContextDrag = (point: { x: number; y: number }) => {
    const folderMove = resolveFolderMove(point);
    if (folderMove) {
      const { thread, projectId } = folderMove;
      openThreadWorkspaceDialog(
        scopeThreadRef(thread.environmentId, thread.id),
        "project",
        projectId,
      );
      return true;
    }
    if (!pointerOutsideThreadList(point)) return false;
    restoreDragScroll();
    dropThreadContext(point, contextDragThreads());
    return true;
  };
  // useSensor memoizes options identity; fresh options rebuild DndContext and every sortable row.
  const pointerSensorOptions = {
    distance: SIDEBAR_DRAG_DISTANCE,
    onAttach: attachDragSensor,
    onFinish: finishThreadDrag,
    onMove: moveThreadContextDrag,
    onDrop: dropThreadContextDrag,
  };
  const dndSensors = useSensors(useSensor(SidebarPointerSensor, pointerSensorOptions));
  const sectionByThreadKeyRef = useRef(sectionByThreadKey);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes committed list data to refs read by stable drag and sweep callbacks
  useLayoutEffect(() => {
    projectGroupsRef.current = projectGroups;
    orderedThreadKeysRef.current = orderedThreadKeys;
    threadByKeyRef.current = threadByKey;
    threadsRef.current = threads;
    folderIdByThreadKeyRef.current = folderIdByThreadKey;
    threadFoldersRef.current = threadFolders;
    settledThreadKeysRef.current = settledThreadKeys;
    snoozedThreadKeysRef.current = snoozedThreadKeys;
    sectionByThreadKeyRef.current = sectionByThreadKey;
  });
  const startActionSweep = useStableCallback(
    (threadRef: ScopedThreadRef, action: SidebarSweepAction, event: PointerEvent) => {
      const originKey = scopedThreadKey(threadRef);
      const originSection = sectionByThreadKeyRef.current.get(originKey);
      const canApply = (key: string) => {
        const thread = threadByKeyRef.current.get(key);
        return (
          thread !== undefined &&
          sectionByThreadKeyRef.current.get(key) === originSection &&
          serverConfigs.has(thread.environmentId)
        );
      };
      let targetKey: string | null = null;
      let sweptKeys: string[] = [];
      const sweepTo = (key: string | null) => {
        if (key === null || key === targetKey) return;
        targetKey = key;
        sweptKeys = resolveSidebarSweepKeys(orderedThreadKeysRef.current, originKey, key, canApply);
        setActionSweep({ action, keys: new Set(sweptKeys) });
      };
      dragSensorRef.current = new SidebarPointerSensor({
        active: originKey,
        event,
        options: {
          distance: SIDEBAR_DRAG_DISTANCE,
          onAttach: () => {},
          onFinish: () => {
            dragSensorRef.current = null;
            setActionSweep(null);
          },
          // Leaving the list backs out of the press: show no sweep, and a release there applies nothing.
          onMove: (point) => {
            if (!pointerOutsideThreadList(point)) return false;
            targetKey = null;
            sweptKeys = [];
            setActionSweep(null);
            return true;
          },
          onDrop: pointerOutsideThreadList,
        },
        onPending: () => {},
        onStart: () => sweepTo(originKey),
        onMove: ({ y }) =>
          sweepTo(threadListRef.current && sidebarThreadKeyAtY(threadListRef.current, y)),
        onEnd: () => {
          const keys = sweptKeys.filter(canApply);
          if (action === "settle") {
            settleThreads(keys);
            return;
          }
          for (const key of keys) {
            const ref = parseScopedThreadKey(key);
            if (ref === null) continue;
            if (action === "unsettle") attemptUnsettle(ref);
            else attemptUnsnooze(ref);
          }
        },
        onCancel: () => {},
        onAbort: () => {},
      });
    },
  );
  // Release during render when server state catches up so canonical order appears in the same frame.
  if (
    optimisticDrop !== null &&
    isOptimisticDropReleased({
      optimisticDrop,
      threads,
      pinnedKeys,
      activeKeys,
      folderKeysById,
      folderIdByThreadKey,
      now: snoozeNow,
    })
  ) {
    setOptimisticDrop(null);
  }
  const attemptPin = (threadRef: ScopedThreadRef) => {
    void (async () => {
      const result = await pinThread(threadRef);
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Failed to pin thread`,
            description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
          }),
        );
      }
    })();
  };
  const attemptUnpin = (
    threadRef: ScopedThreadRef,
    confirmation?: ReturnType<typeof requestThreadGroupUnpinConfirmation>,
  ) => {
    void (async () => {
      const result = await confirmAndUnpinThread(threadRef, confirmation);
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Failed to unpin thread`,
            description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
          }),
        );
      }
    })();
  };
  const pinThreadGroup = useStableCallback((outlineId: string) => {
    const outline = groupOutlines.get(outlineId);
    if (!outline) return;
    const targets = groupPinTargets(outline);
    if (!checkThreadOperations(targets, undefined, messages)) return;
    const refs = targets.map((member) => scopeThreadRef(member.environmentId, member.id));
    if (outline.section === "pinned") {
      const confirmation = requestThreadGroupUnpinConfirmation(outline.group.name);
      for (const ref of refs) attemptUnpin(ref, confirmation);
    } else {
      // Each pin goes to the top of Pinned, so pin the last thread first.
      for (const ref of refs.toReversed()) attemptPin(ref);
    }
  });

  const handleThreadDragStart = (event: DragStartEvent) => {
    const activeKey = String(event.active.id);
    // A folder heading drags the folder itself: it carries no thread, so
    // the lifecycle sections play no part in the move.
    const draggedFolderId = folderIdOfDragId(activeKey);
    if (draggedFolderId !== null) {
      listMotionRef.current?.suspend();
      setDragState({
        activeKey,
        activeSection: "active",
        targetSection: null,
        targetGroup: null,
        contextDrag: false,
        folderId: draggedFolderId,
        reach: 0,
        occurredAt: new Date().toISOString(),
        activationY:
          event.activatorEvent instanceof PointerEvent ? event.activatorEvent.clientY : null,
      });
      return;
    }
    contextDragKeyRef.current = activeKey;
    // A group moves within its section only, so its drag shows no section labels.
    const draggedGroup = groupOutlines.has(activeKey);
    const activeSection =
      sectionByThreadKey.get(activeKey) ?? groupOutlines.get(activeKey)?.section;
    if (activeSection === undefined) return;
    listMotionRef.current?.suspend();
    const list = threadListRef.current;
    const viewport = list?.closest('[data-slot="scroll-area-viewport"]');
    // The labels are sized in rem, and the interface font size setting changes the root size.
    const labelHeight =
      (SIDEBAR_DRAG_LABEL_HEIGHT *
        Number.parseFloat(getComputedStyle(document.documentElement).fontSize)) /
      16;
    // dnd-kit compensates for the headers above the lifted row once, on pickup.
    dragScrollRef.current =
      viewport && projectFolders === null && activeSection !== "working" && !draggedGroup
        ? {
            viewport,
            top: viewport.scrollTop,
            labelHeight: labelHeight * (activeSection === "pinned" ? 1 : 2),
            outside: false,
          }
        : null;
    // The lifted row stops under the label of the first section it can drop in.
    const header = list?.querySelector<HTMLElement>(
      draggedGroup && activeSection === "active"
        ? '[data-testid="sidebar-pinned-divider"]'
        : '[data-testid="sidebar-pinned-header"]',
    );
    if (list && header) {
      const listRect = list.getBoundingClientRect();
      const scale = list.offsetWidth > 0 ? listRect.width / list.offsetWidth : 1;
      dragLabelOffsetRef.current =
        header.getBoundingClientRect().top -
        listRect.top +
        (draggedGroup ? 0 : labelHeight * scale);
    } else {
      dragLabelOffsetRef.current = 0;
    }
    const heading = draggedGroup
      ? list?.querySelector(`[data-sidebar-row="${CSS.escape(activeKey)}"]`)?.closest("li")
      : null;
    let carried = null;
    if (heading && viewport) {
      const members = new Set(groupOutlines.get(activeKey)!.members.map(threadShellKey));
      let last: Element = heading;
      for (
        let row = heading.nextElementSibling;
        row instanceof HTMLElement && members.has(row.dataset.threadItem ?? "");
        row = row.nextElementSibling
      ) {
        last = row;
      }
      carried = {
        height: last.getBoundingClientRect().bottom - heading.getBoundingClientRect().bottom,
        contentHeight: viewport.scrollHeight,
      };
    }
    dragCarriedRef.current = carried;
    const firstShelf = list?.querySelector(
      '[data-testid="sidebar-working-header"], [data-testid="sidebar-snoozed-header"], [data-testid="sidebar-settled-header"]',
    );
    const scale = labelHeight / SIDEBAR_DRAG_LABEL_HEIGHT;
    // Match the sorting strategy's measured card height and fallback when the list has only slim rows.
    const cardGrowth =
      activeSection === "settled" || activeSection === "snoozed"
        ? (list
            ?.querySelector('[data-testid="sidebar-row-card"]')
            ?.closest("li")
            ?.getBoundingClientRect().height ?? 82 * scale) -
          36 * scale
        : 0;
    const hints =
      Number(
        activeThreads.length === 0 || (activeSection === "active" && activeThreads.length === 1),
      ) +
      Number(
        renderedSettledThreads.length === 0 ||
          (activeSection === "settled" && renderedSettledThreads.length === 1),
      );
    setDragState({
      activeKey,
      activeSection,
      targetSection: activeSection,
      targetGroup: outlines.get(activeKey)?.group.id ?? null,
      contextDrag: false,
      // Two labels, the hints, and a slim row turning into a card, less the space above the shelves
      // and the room the list gains for the labels.
      reach:
        2 * labelHeight +
        hints * (36 * scale + 1) +
        cardGrowth -
        (firstShelf ? Number.parseFloat(getComputedStyle(firstShelf).marginTop) : 0) -
        (viewport && dragScrollRef.current
          ? Math.max(
              0,
              viewport.clientHeight + dragScrollRef.current.labelHeight - viewport.scrollHeight,
            )
          : 0),
      occurredAt: new Date().toISOString(),
      activationY:
        event.activatorEvent instanceof PointerEvent ? event.activatorEvent.clientY : null,
    });
  };
  const hasProjectFolders = projectFolders !== null && projectFolders.length > 0;
  // Subscribe to draft content only when an otherwise empty sidebar could toggle its empty state.
  const canShowEmptyState =
    showThreadList &&
    draftIds.length === 0 &&
    !hasProjectFolders &&
    pinnedThreads.length +
      folderGroups.length +
      activeThreads.length +
      workingThreads.length +
      snoozedThreads.length ===
      0 &&
    (settledCount === 0 || scopedProjectGroups.length > 0);
  const showEmptyState = useComposerDraftStore(
    (store) =>
      canShowEmptyState &&
      !Object.entries(store.draftThreadsByThreadKey).some(
        ([draftKey, session]) =>
          session.promotedTo == null &&
          (scopedProjectKeys === null ||
            scopedProjectKeys.has(`${session.environmentId}:${session.projectId}`)) &&
          (draftTerminalLabel(session, draftTerminalLabels) !== null ||
            composerDraftHasUserContent(store.draftsByThreadKey[draftKey])),
      ),
  );
  const sidebarListItemsFresh = ((): readonly SidebarListItem[] => {
    const rowsOf = (
      list: readonly EnvironmentThreadShell[],
      section: SidebarSection,
    ): SidebarListItem[] =>
      list.flatMap((thread): SidebarListItem[] => {
        const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
        const outline = outlines.get(key);
        if (!outline) return [{ kind: "thread", key, section }];
        const group = outline.group.id;
        return [
          ...(outline.members[0] === thread
            ? [
                {
                  kind: "group" as const,
                  key: outline.id,
                  section,
                  group,
                  ...(outline.collapsed ? { collapsed: true as const } : {}),
                },
              ]
            : []),
          {
            kind: "thread",
            key,
            section,
            group,
            // A collapsed group keeps the open thread's row, so the user can see where they are.
            ...(outline.collapsed && key !== routeRowThreadKey ? { hidden: true } : {}),
          },
        ];
      });
    // Boring mode keeps a pinned open project or one the user filtered to, so it can start a thread.
    if (
      !hasProjectFolders &&
      pinnedThreads.length +
        folderGroups.length +
        activeThreads.length +
        workingThreads.length +
        snoozedThreads.length +
        settledCount ===
        0
    ) {
      return [];
    }
    const items: SidebarListItem[] = [{ kind: "marker", marker: "pinned-header" }];
    const pinnedRows = rowsOf(pinnedThreads, "pinned");
    items.push(...pinnedRows);
    items.push({ kind: "marker", marker: "pinned-divider" });
    // Folders sit between the pins and the inbox, each one a section with a
    // header and, while it is empty, the same stand-in row the inbox uses.
    const draggingFolderId = dragState?.folderId ?? null;
    for (const group of folderGroups) {
      items.push({ kind: "marker", marker: folderHeaderMarker(group.id) });
      // A folder being dragged folds shut, so the move reads as one block.
      if (group.id === draggingFolderId) continue;
      if (group.threads.length === 0 && group.expanded) {
        items.push({ kind: "marker", marker: folderPlaceholderMarker(group.id) });
        continue;
      }
      items.push(...rowsOf(group.renderedThreads, sidebarFolderSection(group.id)));
    }
    const activeRows = rowsOf(activeThreads, "active");
    items.push({ kind: "marker", marker: "active-placeholder" });
    items.push(...activeRows);
    if (workingThreads.length > 0) {
      items.push({ kind: "marker", marker: "working-header" });
      items.push(...rowsOf(visibleWorkingThreads, "working"));
    }
    if (snoozedThreads.length > 0) {
      items.push({ kind: "marker", marker: "snoozed-header" });
      items.push(...rowsOf(visibleSnoozedThreads, "snoozed"));
    }
    items.push({ kind: "marker", marker: "settled-header" });
    const settledRows = rowsOf(renderedSettledThreads, "settled");
    items.push({ kind: "marker", marker: "settled-placeholder" });
    items.push(...settledRows);
    return items;
  })();
  // Preserve the list while streamed updates leave order unchanged to retain row memoization.
  const sidebarListItemsKey = sidebarListItemsFresh
    .map((item) =>
      item.kind === "marker"
        ? item.marker
        : item.section +
          ":" +
          item.key +
          (item.kind === "thread" && item.group
            ? ":" + item.group + (item.hidden ? ":hidden" : "")
            : item.kind === "group" && item.collapsed
              ? ":collapsed"
              : ""),
    )
    .join("\n");
  const [sidebarListItemsState, setSidebarListItems] = useState(sidebarListItemsFresh);
  const [sidebarListItemsKeyState, setSidebarListItemsKeyState] = useState(sidebarListItemsKey);
  let sidebarListItems = sidebarListItemsState;
  if (sidebarListItemsKeyState !== sidebarListItemsKey) {
    setSidebarListItemsKeyState(sidebarListItemsKey);
    setSidebarListItems(sidebarListItemsFresh);
    // Update the local list too; threadByKey already omits rows moved into collapsed shelves.
    sidebarListItems = sidebarListItemsFresh;
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancels the dnd-kit drag sensor when the dragged row leaves the list
  useEffect(() => {
    if (
      dragState !== null &&
      !sidebarListItems.some((item) => item.kind !== "marker" && item.key === dragState.activeKey)
    ) {
      cancelThreadDrag();
    }
  }, [cancelThreadDrag, dragState, sidebarListItems]);
  // Only order, section, or draft changes need layout reads and motion.
  const listMotionLayoutKey = [
    sidebarListItemsKey,
    projectFolders
      ?.map((folder) => `${folder.group.projectKey}:${folder.threads.length}`)
      .join("\n") ?? "",
    visibleDraftSessionCount,
    routeDraftIdForRows ?? "",
  ].join("\0");
  const listMotionAnimate =
    dragState === null && sidebarListItems.length + visibleDraftSessionCount > 0;
  // Cache on both fields so layout-key changes trigger the effect even when animate is unchanged.
  const listMotionPass = { layoutKey: listMotionLayoutKey, animate: listMotionAnimate };
  const shelfExpansionKey = [workingShelfExpanded, snoozedShelfExpanded, settledShelfExpanded].join(
    ":",
  );
  const previousShelfExpansionKeyRef = useRef(shelfExpansionKey);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- records moved rows and updates list motion after each layout-affecting commit
  useLayoutEffect(() => {
    shiftGuardRef.current?.update();
    // Shelf rows would travel over stationary headers below the bottom-anchored shelf.
    const shelvesUnchanged = previousShelfExpansionKeyRef.current === shelfExpansionKey;
    previousShelfExpansionKeyRef.current = shelfExpansionKey;
    listMotionRef.current?.update(listMotionPass.animate && shelvesUnchanged);
  }, [listMotionPass, shelfExpansionKey]);
  const handleThreadDragOver = (event: DragOverEvent) => {
    const activeId = String(event.active.id);
    // A heading lands on another folder, so the target is that folder.
    if (folderIdOfDragId(activeId) !== null) {
      const overFolderId =
        event.over === null ? null : folderIdOfListId(sidebarListItems, String(event.over.id));
      setDragState((current) =>
        current === null || current.activeKey !== activeId
          ? current
          : {
              ...current,
              targetSection: overFolderId === null ? null : sidebarFolderSection(overFolderId),
            },
      );
      return;
    }
    const target = event.over
      ? resolveSidebarDropTarget(sidebarListItems, activeId, String(event.over.id))
      : null;
    const targetSection = target?.section ?? null;
    const targetGroup = target?.group ?? null;
    setDragState((current) =>
      current === null ||
      current.activeKey !== String(event.active.id) ||
      (current.targetSection === targetSection && current.targetGroup === targetGroup)
        ? current
        : { ...current, targetSection, targetGroup },
    );
  };
  /** The displayed keys of a folder section, empty for every other section. */
  const folderKeysOfSection = (section: SidebarSection): readonly string[] => {
    const folderId = folderIdOfSection(section);
    return folderId === null ? EMPTY_KEYS : (folderKeysById.get(folderId) ?? EMPTY_KEYS);
  };
  // Keep non-drag orders constant to preserve sorting strategy and row identity during streaming.
  const { settledOrder: draggedSettledOrder, activeOrder: draggedActiveOrder } =
    dragState === null
      ? NO_DRAGGED_ORDERS
      : resolveDraggedOrders({
          drag: dragState,
          threadByKey,
          settledThreads,
          activeThreads,
          workingShelfEnabled,
        });
  const operableEnvironments = useEnvironmentsWithScope(
    connectedEnvironmentIds.map((environmentId) => ({ environmentId })),
    AuthOrchestrationOperateScope,
  );
  const { pinnedKeysById, activeKeysById, reorderableKeys } = deriveSidebarReorderKeys({
    enabled: dragState !== null,
    threads: listedThreads,
    activeThreads,
    visibleThreads,
    workingShelfEnabled,
    inboxReturnAt,
    draggableThreadKeys,
    threadByKey,
    operableEnvironments,
  });
  const draggedKey = dragState?.activeKey;
  const dragActivationY = dragState?.activationY;
  // What dropping the dragged row on `overId` does. Null when the drop changes nothing.
  const planDrop = (activeKey: string, overId: string) => {
    const target = resolveSidebarDropTarget(sidebarListItems, activeKey, overId);
    if (target === null) return null;
    const outline = groupOutlines.get(activeKey);
    if (outline) {
      const pinned = target.section === "pinned";
      const order = pinned ? target.pinnedOrder : target.activeOrder;
      const current = pinned ? pinnedKeys : activeKeys;
      if (order.every((key, index) => key === current[index])) return null;
      // Unpinned members of a pinned group follow its pinned members and hold no place of their own.
      const members = outline.members.filter((member) => !pinned || member.pinnedAt != null);
      const assignments = planSidebarGroupMove({
        members: members.map(threadShellKey),
        target,
        keysById: pinned ? pinnedKeysById : activeKeysById,
        reorderableKeys,
      });
      const thread = members[0];
      if (!assignments || !thread) return null;
      return {
        target,
        thread,
        source: outline.section,
        group: undefined,
        plan: pinned
          ? ({ kind: "reorder-pinned", order, assignments } as const)
          : ({
              kind: "move-active",
              order,
              assignments,
              unpin: false,
              unsettle: false,
              unsnooze: false,
              clearFolder: false,
            } as const),
      };
    }
    const thread = threadByKey.get(activeKey);
    const listed = sectionByThreadKey.get(activeKey);
    if (thread === undefined || listed === undefined) return null;
    // An unpinned member of a pinned group lists under Pinned. A drop there pins it.
    const source = listed === "pinned" && thread.pinnedAt == null ? "active" : listed;
    const plan = planSidebarThreadDrop({
      activeKey,
      activeSection: source,
      activePinned: thread.pinnedAt != null,
      activeSettled: thread.settledOverride === "settled",
      supportsSettlement: serverConfigs.has(thread.environmentId),
      target,
      pinnedOrder: pinnedKeys,
      pinnedKeysById,
      reorderableKeys: draggableThreadKeys,
      activeOrder: activeKeys,
      activeKeysById,
      activeReorderableKeys: activeReorderableThreadKeys,
      activeTimeOrdered: workingShelfEnabled,
      folderOrder: folderKeysOfSection(listed),
    });
    // A pin with no key goes to the top of Pinned, and the thread's group would go with it.
    if (
      (listed === "pinned" || target.group !== null) &&
      plan.kind === "pin" &&
      plan.orderKey === undefined
    )
      return null;
    const from = thread.group?.id ?? null;
    const to = target.group === null ? null : groupOutlinesByGroup.get(target.group)?.group;
    // A thread that comes back from Snoozed or Settled keeps its group wherever it lands.
    const group =
      to === undefined ||
      target.group === from ||
      (listed !== "pinned" && listed !== "active") ||
      !reorderableKeys.has(activeKey) ||
      !readEnvironmentThreadGroupsEnabled(thread.environmentId)
        ? undefined
        : { from, to };
    if (plan.kind === "none") {
      // No plan also means the order could not be written. Only a drop that keeps the order and
      // leaves the group's first place alone can change the group with no key write.
      const order = target.section === "pinned" ? target.pinnedOrder : target.activeOrder;
      const current = target.section === "pinned" ? pinnedKeys : activeKeys;
      if (
        group === undefined ||
        target.section !== source ||
        target.heir !== undefined ||
        order.length !== current.length ||
        order.some((key, index) => key !== current[index])
      )
        return null;
    }
    return { target, thread, source, group, plan };
  };
  const dndCollisionDetection =
    draggedKey === undefined
      ? createSidebarCollisionDetection(() => true)
      : // A heading can land on any other folder; the detector keeps it there.
        createSidebarCollisionDetection(
          folderIdOfDragId(draggedKey) !== null
            ? () => true
            : (id) => planDrop(draggedKey, id) !== null,
          { items: sidebarListItems, activationY: dragActivationY ?? null },
        );
  const handleThreadDragEnd = (event: DragEndEvent) => {
    const draggedFolderId = folderIdOfDragId(String(event.active.id));
    if (draggedFolderId !== null) {
      const overFolderId =
        event.over === null ? null : folderIdOfListId(sidebarListItems, String(event.over.id));
      const folderIds = threadFolders.folders.map((folder) => folder.id as string);
      const index = planSidebarFolderDrop({
        folderIds,
        activeFolderId: draggedFolderId,
        overFolderId,
      });
      if (index === null) return;
      const next = folderIds.filter((id) => id !== draggedFolderId);
      next.splice(index, 0, draggedFolderId);
      setOptimisticFolderOrder(next);
      void threadFolders.moveFolder(ThreadFolderId.make(draggedFolderId), index);
      return;
    }
    if (projectFolders !== null) return;
    // dnd-kit publishes `over` in an effect, one commit behind the measured collisions.
    const overId = event.collisions?.[0]?.id ?? event.over?.id;
    const planned = overId === undefined ? null : planDrop(String(event.active.id), String(overId));
    if (planned === null) return;
    const { plan, target, thread: activeThread, group } = planned;
    const activeKey = threadShellKey(activeThread);
    const threadRef = scopeThreadRef(activeThread.environmentId, activeThread.id);
    if (plan.kind === "settle" && settlingThreadKeysRef.current.has(activeKey)) return;
    const assignments =
      plan.kind === "pin"
        ? [
            ...(plan.orderKey === undefined ? [] : [{ id: activeKey, orderKey: plan.orderKey }]),
            ...plan.extraAssignments,
          ]
        : plan.kind === "settle" || plan.kind === "none"
          ? []
          : plan.assignments;
    if (
      !checkThreadOperations(
        [activeKey, ...assignments.map(({ id }) => id)].flatMap((key) => {
          const thread = threadByKey.get(key);
          return thread ? [thread] : [];
        }),
        undefined,
        messages,
      )
    )
      return;
    const drop = {
      key: activeKey,
      sourceSection: planned.source,
      section: target.section,
      occurredAt: new Date().toISOString(),
      clearsSnooze:
        plan.kind === "pin" ||
        plan.kind === "settle" ||
        plan.kind === "move-to-folder" ||
        (plan.kind === "move-active" && plan.unsnooze),
      // Filing carries membership; pinning and settling leave it alone, so
      // the hold waits on nothing for them.
      ...(plan.kind === "move-to-folder"
        ? { folderId: plan.folderId }
        : plan.kind === "move-active" && plan.clearFolder
          ? { folderId: null }
          : {}),
      order:
        plan.kind === "settle"
          ? null
          : plan.kind !== "none"
            ? plan.order
            : target.section === "pinned"
              ? target.pinnedOrder
              : target.activeOrder,
      // Stored keys, not sort keys: an unpinned row gaining its implied key is not a foreign write.
      keysAtDrop:
        target.section === "pinned"
          ? pinnedKeysById
          : new Map([...threadByKey].map(([key, thread]) => [key, thread.activeOrderKey ?? null])),
      assignedKeys: new Map(assignments.map(({ id, orderKey }) => [id, orderKey])),
      ...(group ? { group } : {}),
    };
    setOptimisticDrop(drop);
    void (async () => {
      const run = async (
        operation: Promise<AtomCommandResult<unknown, unknown>>,
        title: string,
      ) => {
        const result = await operation;
        if (result._tag === "Success") return true;
        setOptimisticDrop((current) => (current === drop ? null : current));
        if (!isAtomCommandInterrupted(result)) {
          const error = squashAtomCommandFailure(result);
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title,
              description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
            }),
          );
        }
        return false;
      };
      switch (plan.kind) {
        case "settle": {
          settlingThreadKeysRef.current.add(activeKey);
          const navigateAfterSettle = planForwardNavigation(activeKey);
          if (navigateAfterSettle) departRouteThread(activeKey);
          const settled = await run(settleThread(threadRef), gt`Failed to settle thread`).finally(
            () => settlingThreadKeysRef.current.delete(activeKey),
          );
          if (
            settled &&
            shouldNavigateAfterThreadPark({
              threadKey: activeKey,
              currentThreadKey: readRouteThreadKey(router),
              action: "settle",
              now: new Date().toISOString(),
              thread: readThreadShell(threadRef),
            })
          )
            navigateAfterSettle?.();
          else stayOnRouteThread(activeKey);
          return;
        }
        case "move-to-folder":
        case "move-active":
          if (plan.unpin && !(await run(unpinThread(threadRef), gt`Failed to unpin thread`)))
            return;
          if (
            plan.unsettle &&
            !(await run(unsettleThread(threadRef), gt`Failed to un-settle thread`))
          )
            return;
          if (plan.unsnooze && !(await run(unsnoozeThread(threadRef), gt`Failed to wake thread`)))
            return;
          if (plan.kind === "move-to-folder") {
            if (
              !(await run(
                setThreadFolder(
                  threadRef.environmentId,
                  threadRef.threadId,
                  ThreadFolderId.make(plan.folderId),
                ),
                gt`Failed to move to folder`,
              ))
            )
              return;
            break;
          }
          if (
            plan.clearFolder &&
            !(await run(
              setThreadFolder(threadRef.environmentId, threadRef.threadId, null),
              gt`Failed to remove from folder`,
            ))
          )
            return;
          break;
        case "pin":
          if (
            !(await run(
              pinThread(threadRef, plan.orderKey === undefined ? {} : { orderKey: plan.orderKey }),
              gt`Failed to pin thread`,
            ))
          )
            return;
          break;
        case "reorder-pinned":
        case "reorder-folder":
        case "none":
          break;
      }
      const keyWrites =
        plan.kind === "pin" ? plan.extraAssignments : plan.kind === "none" ? [] : plan.assignments;
      // Folder rows live the active lifecycle, so they share its key.
      const writesActiveKey = plan.kind !== "pin" && plan.kind !== "reorder-pinned";
      for (const assignment of keyWrites) {
        const thread = threadByKey.get(assignment.id);
        if (thread === undefined) continue;
        const ref = scopeThreadRef(thread.environmentId, thread.id);
        if (
          !(await run(
            writesActiveKey
              ? reorderActiveThread(ref, assignment.orderKey)
              : // An unpinned member of a pinned group has no key to reorder. The key pins it.
                thread.pinnedAt == null
                ? pinThread(ref, { orderKey: assignment.orderKey })
                : reorderPinnedThread(ref, assignment.orderKey),
            writesActiveKey
              ? gt`Failed to reorder active threads`
              : gt`Failed to reorder pinned threads`,
          ))
        )
          return;
      }
      if (group) {
        await run(
          setThreadGroup({
            environmentId: activeThread.environmentId,
            input: {
              threadId: activeThread.id,
              group: group.to,
              expectedGroup: activeThread.group ?? null,
            },
          }),
          gt`Failed to update the thread group`,
        );
      }
    })();
  };
  const performSnooze = async (
    threadRef: ScopedThreadRef,
    preset: Pick<SnoozePreset, "snoozedUntil">,
    opts: { coSnoozingKeys?: ReadonlySet<string> } = {},
  ) => {
    const threadKey = scopedThreadKey(threadRef);
    if (snoozingThreadKeysRef.current.has(threadKey)) {
      return { status: "skipped" } as const;
    }
    snoozingThreadKeysRef.current.add(threadKey);
    const navigateAfterSnooze = planForwardNavigation(threadKey, opts.coSnoozingKeys);
    if (navigateAfterSnooze) departRouteThread(threadKey);
    const result = await snoozeThread(threadRef, preset.snoozedUntil);
    snoozingThreadKeysRef.current.delete(threadKey);
    if (result._tag === "Failure") {
      stayOnRouteThread(threadKey);
      return isAtomCommandInterrupted(result)
        ? ({ status: "interrupted" } as const)
        : ({ status: "failure", error: squashAtomCommandFailure(result) } as const);
    }
    if (
      shouldNavigateAfterThreadPark({
        threadKey,
        currentThreadKey: readRouteThreadKey(router),
        action: "snooze",
        now: new Date().toISOString(),
        thread: readThreadShell(threadRef),
      })
    ) {
      navigateAfterSnooze?.();
    } else {
      stayOnRouteThread(threadKey);
    }
    return { status: "success" } as const;
  };
  const attemptSnooze = useStableCallback(
    (
      threadRef: ScopedThreadRef,
      preset: Pick<SnoozePreset, "snoozedUntil">,
      opts: { coSnoozingKeys?: ReadonlySet<string> } = {},
    ) => {
      void (async () => {
        const outcome = await performSnooze(threadRef, preset, opts);
        if (outcome.status === "failure") {
          toastManager.add(
            stackedThreadToast({
              type: "error",
              title: gt`Failed to snooze thread`,
              description: thrownErrorMessage(outcome.error, messages) ?? gt`An error occurred.`,
            }),
          );
          return;
        }
      })();
    },
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this sidebar's snooze handler in the module-level snoozeAndAdvance registry
  useEffect(() => registerSnoozeAndAdvance(attemptSnooze), [attemptSnooze]);

  const snoozeThreads = async (
    selectedThreads: readonly EnvironmentThreadShell[],
    preset: Pick<SnoozePreset, "snoozedUntil">,
  ) => {
    if (!checkThreadOperations(selectedThreads, true, messages)) return;
    const coSnoozingKeys = new Set(selectedThreads.map(threadShellKey));
    clearSelection();
    const outcomes = await Promise.all(
      selectedThreads.map(async (thread) => {
        const threadRef = scopeThreadRef(thread.environmentId, thread.id);
        const outcome = await performSnooze(threadRef, preset, { coSnoozingKeys });
        return { outcome, threadRef };
      }),
    );
    const snoozedThreadRefs = outcomes.flatMap(({ outcome, threadRef }) =>
      outcome.status === "success" ? [threadRef] : [],
    );
    const failures = outcomes.flatMap(({ outcome }) =>
      outcome.status === "failure" ? [outcome.error] : [],
    );

    if (failures.length > 0) {
      const firstError = failures[0];
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title:
            snoozedThreadRefs.length > 0
              ? gt`${plural(
                  { count: failures.length },
                  {
                    one: part`Failed to snooze ${{ count: failures.length }} thread`,
                    other: part`Failed to snooze ${{ count: failures.length }} threads`,
                  },
                )}`
              : gt`Failed to snooze threads`,
          description: thrownErrorMessage(firstError, messages) ?? gt`An error occurred.`,
        }),
      );
    }
  };

  const handleMultiSelectContextMenu = useStableCallback(
    async (position: { x: number; y: number }, source: ContextMenuSource) => {
      const api = readLocalApi();
      if (!api) return;
      const selectedThreadKeys = [...useThreadSelectionStore.getState().selectedThreadKeys];
      const threadKeys = selectedThreadKeys.filter((threadKey) =>
        threadByKeyRef.current.has(threadKey),
      );
      if (threadKeys.length === 0) return;
      const count = threadKeys.length;
      const selectionNow = new Date();
      const selectedThreads = threadKeys.flatMap((threadKey) => {
        const thread = threadByKeyRef.current.get(threadKey);
        return thread ? [thread] : [];
      });
      const settlingThreads = selectedThreads.filter(
        (thread) => thread.settledOverride !== "settled",
      );
      const canSnoozeSelection = selectedThreads.every(
        (thread) =>
          serverConfigs.has(thread.environmentId) &&
          canSnooze(thread, { now: selectionNow.toISOString() }),
      );
      const titleRegenerationThreads = selectedThreads.filter((thread) =>
        serverConfigs.has(thread.environmentId),
      );
      const regeneratableTitleThreads = titleRegenerationThreads.filter(
        (thread) => thread.titleRegeneration == null,
      );
      const titleRegenerationMenuItem = buildBulkTitleRegenerationContextMenuItem(
        {
          supportedCount: titleRegenerationThreads.length,
          actionableCount: regeneratableTitleThreads.length,
        },
        messages,
      );
      const pinnedSelectedThreads = selectedThreads.filter(
        (thread) => serverConfigs.has(thread.environmentId) && thread.pinnedAt != null,
      );
      const unpinMenuItem = buildBulkUnpinContextMenuItem(
        {
          pinnedCount: pinnedSelectedThreads.length,
        },
        messages,
      );
      // Same rule as the single-thread menu: only a settled, completed run can be marked unread.
      const markUnreadThreads = selectedThreads.filter(
        (thread) =>
          canMarkLatestRunUnread(thread.latestRun, thread.source) &&
          threadRuntimeCanArchive(thread.runtime),
      );
      // Presets sync across environments, so the first selected thread's stand for all.
      const menuOpenedAt = new Date();
      const snoozePresets = resolveSnoozePresets(
        menuOpenedAt,
        timestampFormat,
        selectedThreads[0]!.environmentId,
        messages,
      );
      const groups = joinableGroups(selectedThreads);
      const clicked = await settlePromise(() =>
        api.contextMenu.show(
          // Same groups as the single-thread menu: status, edit and organize, remove.
          joinMenuGroups([
            [
              ...(unpinMenuItem
                ? [{ ...unpinMenuItem, disabled: !canOperateThreads(pinnedSelectedThreads) }]
                : []),
              ...(canSnoozeSelection
                ? [
                    {
                      id: "snooze",
                      label: gt`Snooze (${{ count }})`,
                      disabled: !canOperateThreads(selectedThreads, true),
                      children: [
                        ...snoozePresets.map((preset) => ({
                          id: `snooze:${preset.id}`,
                          label: preset.label,
                          detail: preset.whenLabel,
                          disabled: !canOperateThreads(selectedThreads, true),
                        })),
                        {
                          id: "snooze:custom",
                          label: gt`Custom…`,
                          separatorBefore: snoozePresets.length > 0,
                          disabled: !canOperateThreads(selectedThreads, true),
                        },
                      ],
                    },
                  ]
                : []),
              {
                id: "settle",
                label: gt`Settle (${{ count: settlingThreads.length }})`,
                disabled: settlingThreads.length === 0 || !canOperateThreads(settlingThreads, true),
              },
              ...(markUnreadThreads.length > 0
                ? [
                    {
                      id: "mark-unread",
                      label: gt`Mark unread (${{ count: markUnreadThreads.length }})`,
                    },
                  ]
                : []),
            ],
            [
              ...(titleRegenerationMenuItem
                ? [
                    {
                      ...titleRegenerationMenuItem,
                      disabled:
                        titleRegenerationMenuItem.disabled ||
                        !canOperateThreads(regeneratableTitleThreads),
                    },
                  ]
                : []),
              ...(groups
                ? buildGroupMenuItems(
                    {
                      grouped: selectedThreads.some((thread) => thread.group),
                      groups,
                      disabled: !canOperateThreads(selectedThreads),
                    },
                    messages,
                  )
                : []),
              ...(selectedThreads.every(
                (thread) =>
                  serverConfigs.get(thread.environmentId)?.environment.capabilities
                    .threadSlackThreads === true,
              )
                ? [
                    {
                      id: "slack-thread",
                      label: gt`Link Slack thread… (${{ count }})`,
                      disabled: !canOperateThreads(selectedThreads),
                    },
                  ]
                : []),
            ],
            [
              {
                id: "delete",
                label: gt`Delete (${{ count }})`,
                destructive: true,
                disabled: !canOperateThreads(selectedThreads),
              },
            ],
          ]),
          position,
          source,
        ),
      );
      if (clicked._tag === "Failure" || clicked.value === null) return;
      const actionTargets =
        clicked.value === "unpin"
          ? pinnedSelectedThreads
          : clicked.value === "regenerate-title"
            ? regeneratableTitleThreads
            : clicked.value === "settle"
              ? settlingThreads.flatMap((thread) => {
                  const current = threadByKeyRef.current.get(
                    scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
                  );
                  return current && current.settledOverride !== "settled" ? [current] : [];
                })
              : selectedThreads;
      if (clicked.value === "settle" && actionTargets.length === 0) return;
      if (
        clicked.value !== "mark-unread" &&
        !checkThreadOperations(actionTargets, isThreadTriageAction(clicked.value), messages)
      )
        return;
      // Read again: a group can be renamed or removed while the menu is open.
      const joined = joinableGroups(selectedThreads)?.find(
        (g) => clicked.value === `group:${g.id}`,
      );
      if (joined || clicked.value === "group" || clicked.value === "ungroup") {
        clearSelection();
        if (joined)
          void setThreadGroups(selectedThreads.map((thread) => ({ thread, group: joined })));
        else if (clicked.value === "group")
          openThreadGroupDialog({ kind: "add", threads: selectedThreads });
        else void setThreadGroups(ungrouped(selectedThreads));
        return;
      }
      if (clicked.value?.startsWith("snooze:")) {
        const preset =
          clicked.value === "snooze:custom"
            ? await requestCustomSnooze()
            : pickSnoozePreset(
                snoozePresets,
                clicked.value.slice("snooze:".length),
                timestampFormat,
                selectedThreads[0]!.environmentId,
                messages,
              );
        if (preset) {
          await snoozeThreads(selectedThreads, preset);
        }
        return;
      }
      if (clicked.value === "unpin") {
        for (const thread of pinnedSelectedThreads) {
          attemptUnpin(scopeThreadRef(thread.environmentId, thread.id));
        }
        clearSelection();
        return;
      }
      if (clicked.value === "regenerate-title") {
        clearSelection();
        const toast = titleRegenerationToast(
          await Promise.all(
            regeneratableTitleThreads.map((thread) =>
              regenerateThreadTitle({
                environmentId: thread.environmentId,
                input: { threadId: thread.id },
              }),
            ),
          ),
          messages,
        );
        if (toast) toastManager.add(toast);
        return;
      }
      if (clicked.value === "settle") {
        settleThreads(
          actionTargets.map((thread) =>
            scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
          ),
        );
        clearSelection();
        return;
      }
      if (clicked.value === "slack-thread") {
        openSlackThreadDialog(
          selectedThreads.map((thread) => scopeThreadRef(thread.environmentId, thread.id)),
        );
        clearSelection();
        return;
      }
      if (clicked.value === "mark-unread") {
        for (const threadKey of threadKeys) {
          const thread = threadByKeyRef.current.get(threadKey);
          if (thread) markThreadUnread(scopeThreadRef(thread.environmentId, thread.id));
        }
        clearSelection();
        return;
      }
      if (clicked.value !== "delete") return;
      if (confirmThreadDelete) {
        const confirmed = await settlePromise(() =>
          api.dialogs.confirm(
            [
              gt`${plural(
                { count },
                {
                  one: part`Delete ${{ count }} thread?`,
                  other: part`Delete ${{ count }} threads?`,
                },
              )}`,
              gt`This permanently clears conversation history for these threads.`,
            ].join("\n"),
            { variant: "destructive" },
          ),
        );
        if (confirmed._tag === "Failure" || !confirmed.value) return;
      }
      if (
        !checkThreadOperations(
          threadKeys.flatMap((threadKey) => {
            const thread = threadByKeyRef.current.get(threadKey);
            return thread ? [thread] : [];
          }),
          undefined,
          messages,
        )
      )
        return;
      const { deletedThreadKeys, firstFailure } = await deleteSelectedThreadEntries({
        entries: threadKeys.map((threadKey) => ({ threadKey })),
        delete: async ({ threadKey }, deletedThreadKeys) => {
          const thread = threadByKeyRef.current.get(threadKey);
          if (!thread) return null;
          return deleteThread(scopeThreadRef(thread.environmentId, thread.id), {
            deletedThreadKeys,
          });
        },
      });
      if (firstFailure !== null) {
        const firstError = squashAtomCommandFailure(firstFailure);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Failed to delete threads`,
            description: thrownErrorMessage(firstError, messages) ?? gt`An error occurred.`,
          }),
        );
      }
      removeFromSelection(
        getThreadKeysToDeselectAfterDelete(selectedThreadKeys, deletedThreadKeys, (threadKey) => {
          const threadRef = parseScopedThreadKey(threadKey);
          return threadRef !== null && readThreadShell(threadRef) !== null;
        }),
      );
    },
  );

  const handleDraftContextMenu = useStableCallback(
    (draftId: DraftId, position: { x: number; y: number }, source: ContextMenuSource) => {
      void (async () => {
        const api = readLocalApi();
        const session = useComposerDraftStore.getState().getDraftSession(draftId);
        if (!api || !session || session.promotedTo) return;
        const projectGroup = projectGroupsRef.current.find((group) =>
          group.memberProjectRefs.some(
            (ref) =>
              ref.environmentId === session.environmentId && ref.projectId === session.projectId,
          ),
        );
        const workspacePath =
          session.worktreePath ??
          projectByKey.get(`${session.environmentId}:${session.projectId}`)?.workspaceRoot;
        const clicked = await settlePromise(() =>
          api.contextMenu.show(
            buildDraftActionMenuItems(
              {
                hasPath: Boolean(workspacePath),
                hasBranch: Boolean(session.branch),
                hasProject: projectGroup != null,
              },
              messages,
            ),
            position,
            source,
          ),
        );
        if (clicked._tag === "Failure") return;
        switch (clicked.value) {
          case "project-settings":
            if (projectGroup)
              openProjectSettings(projectGroup, {
                environmentId: session.environmentId,
                projectId: session.projectId,
              });
            return;
          case "copy-path":
            if (workspacePath) copyPathToClipboard(workspacePath, { path: workspacePath });
            return;
          case "copy-branch":
            if (session.branch) copyBranchToClipboard(session.branch, { branch: session.branch });
            return;
          case "discard": {
            // The menu may outlive draft promotion; discarding then would strand the send.
            const current = useComposerDraftStore.getState().getDraftSession(draftId);
            if (current && !current.promotedTo) discardComposerDraft(draftId);
            return;
          }
        }
      })();
    },
  );

  /** One move, with the failure surfaced: folders are otherwise silent. */
  const moveThreadToFolder = async (target: ScopedThreadRef, folderId: ThreadFolderId | null) => {
    const result = await setThreadFolder(target.environmentId, target.threadId, folderId);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title:
            folderId === null ? gt`Failed to remove from folder` : gt`Failed to move to folder`,
          description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
        }),
      );
    }
    return result;
  };

  /** Asks for a name and makes the folder, which starts out empty. */
  const createFolder = useStableCallback(async (): Promise<ThreadFolderId | null> => {
    const folders = threadFoldersRef.current;
    if (!folders.supported) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Folders unavailable`,
          description: gt`Update this environment's server to use folders.`,
        }),
      );
      return null;
    }
    const name = await requestFolderName({
      title: gt`New folder`,
      description: gt`Group threads in the sidebar under one heading.`,
      confirmLabel: gt`Create`,
      takenNames: folders.folders.map((folder) => folder.name),
    });
    return name === null ? null : folders.createFolder(name);
  });

  // Mirrors the New thread button: the project picker when there is a choice,
  // the current project on Shift or with a single project.
  const handleNewThreadInFolder = useStableCallback((folderId: string, event: ReactMouseEvent) => {
    if (isMobile) setOpenMobile(false);
    const folder = ThreadFolderId.make(folderId);
    if (
      !shouldCreateNewThreadInCurrentProject(
        event.shiftKey,
        scopeGroups.length,
        projectGroups.length,
      )
    ) {
      openCommandPalette({ open: "new-thread-in", folderId: folder });
      return;
    }
    const projectRef = resolveThreadActionProjectRef({
      activeDraftThread: newThreadContext.activeDraftThread,
      activeThread: newThreadContext.activeThread ?? undefined,
      defaultProjectRef: newThreadContext.defaultProjectRef,
      handleNewThread: newThreadContext.handleNewThread,
    });
    if (!projectRef) return;
    void (async () => {
      const created = await newThreadContext.handleNewThread(projectRef);
      if (created) await setThreadFolder(projectRef.environmentId, created.threadId, folder);
    })();
  });

  // A delete drops the entry and takes every member out of it, parked ones
  // included, rather than leaving them pointing at nothing.
  const handleFolderContextMenu = useStableCallback((folderId: string, event: ReactMouseEvent) => {
    event.preventDefault();
    void (async () => {
      const api = readLocalApi();
      if (!api) return;
      const registry = threadFoldersRef.current;
      const folder = registry.folders.find((candidate) => candidate.id === folderId);
      if (!folder) return;
      const clicked = await settlePromise(() =>
        api.contextMenu.show(
          [
            { id: "new-thread", label: gt`New thread in folder`, icon: "message-square-plus" },
            { id: "rename", label: gt`Rename folder`, icon: "pencil", separatorBefore: true },
            { id: "delete", label: gt`Delete folder`, icon: "trash", destructive: true },
          ],
          { x: event.clientX, y: event.clientY },
        ),
      );
      if (clicked._tag === "Failure" || clicked.value === null) return;
      if (clicked.value === "new-thread") {
        handleNewThreadInFolder(folder.id, event);
        return;
      }
      if (clicked.value === "rename") {
        const name = await requestFolderName({
          title: gt`Rename folder`,
          description: gt`The threads in it stay where they are.`,
          confirmLabel: gt`Rename`,
          initialValue: folder.name,
          takenNames: registry.folders.map((candidate) => candidate.name),
        });
        if (name !== null && name !== folder.name) await registry.renameFolder(folder.id, name);
        return;
      }
      const members = threadsRef.current.filter(
        (thread) =>
          folderIdByThreadKeyRef.current.get(
            scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
          ) === folder.id,
      );
      const confirmed = await settlePromise(() =>
        api.dialogs.confirm(
          members.length === 0
            ? gt`Delete folder "${{ name: folder.name }}"?`
            : [
                gt`Delete folder "${{ name: folder.name }}"?`,
                gt`${plural(
                  { count: members.length },
                  {
                    one: part`Its ${{ count: members.length }} thread returns to the list. Nothing is deleted.`,
                    other: part`Its ${{ count: members.length }} threads return to the list. Nothing is deleted.`,
                  },
                )}`,
              ].join("\n"),
        ),
      );
      if (confirmed._tag === "Failure" || !confirmed.value) return;
      for (const thread of members) {
        const result = await moveThreadToFolder(
          scopeThreadRef(thread.environmentId, thread.id),
          null,
        );
        if (result._tag === "Failure") return;
      }
      await registry.deleteFolder(folder.id);
      forgetFolder(folder.id);
    })();
  });

  const handleThreadContextMenu = useStableCallback(
    (
      threadRef: ScopedThreadRef,
      position: { x: number; y: number },
      source: ContextMenuSource,
      fromSearch = false,
    ) => {
      void (async () => {
        const api = readLocalApi();
        if (!api) return;
        const threadKey = scopedThreadKey(threadRef);
        const selectionState = useThreadSelectionStore.getState();
        // Search results are not selectable rows, so they always act on their own thread.
        if (
          !fromSearch &&
          selectionState.hasSelection() &&
          selectionState.selectedThreadKeys.has(threadKey)
        ) {
          await handleMultiSelectContextMenu(position, source);
          return;
        }
        // Search results also reach threads in collapsed shelves, which are not rendered rows.
        const thread =
          threadByKeyRef.current.get(threadKey) ??
          searchableThreads.find((candidate) => threadShellKey(candidate) === threadKey);
        if (!thread) return;
        const threadWorkspacePath =
          thread.worktreePath ??
          projectByKey.get(`${thread.environmentId}:${thread.projectId}`)?.workspaceRoot ??
          null;
        const configLoaded = serverConfigs.has(thread.environmentId);
        const isRegeneratingTitle = thread.titleRegeneration != null;
        const factory = factoryOf(thread, forkThreadStates);
        const supportsSlackThreads =
          serverConfigs.get(thread.environmentId)?.environment.capabilities.threadSlackThreads ===
          true;
        const supportsFolders =
          serverConfigs.get(thread.environmentId)?.environment.capabilities.threadFolders === true;
        const isSettled = settledThreadKeysRef.current.has(threadKey);
        const isSnoozed = snoozedThreadKeysRef.current.has(threadKey);
        const isPinned = thread.pinnedAt != null;
        const snoozePresets = resolveSnoozePresets(
          new Date(),
          timestampFormat,
          thread.environmentId,
          messages,
        );
        // The menu item the user reads decides the action, also when the pop-out closes meanwhile.
        const wasPoppedOut = isThreadPoppedOut(threadRef);
        const clicked = await settlePromise(() =>
          api.contextMenu.show(
            buildThreadActionMenuItems(
              {
                canOperate: readEnvironmentScope(
                  threadRef.environmentId,
                  AuthOrchestrationOperateScope,
                ),
                canTriage: threadTriagePermitted(threadRef.environmentId),
                ...(readEnvironmentThreadGroupsEnabled(thread.environmentId)
                  ? { grouped: !!thread.group, groups: joinableGroups([thread]) ?? [] }
                  : {}),
                branch: thread.branch ?? null,
                isPinned,
                folderId: folderIdByThreadKeyRef.current.get(threadKey) ?? null,
                folders: threadFoldersRef.current.folders,
                isSettled,
                autoSettleEnabled: thread.autoSettleDisabledAt == null,
                isSnoozed,
                canSnoozeNow: canSnooze(thread, { now: new Date().toISOString() }),
                isRegeneratingTitle,
                isRunning: !threadRuntimeCanArchive(thread.runtime),
                hasCompletedRun: canMarkLatestRunUnread(thread.latestRun, thread.source),
                canShareWithGuest: appAtomRegistry.get(
                  canShareWithGuestAtom(threadRef.environmentId),
                ),
                canMoveWorkspace: canMoveThreadWorkspace(thread),
                canContinueElsewhere:
                  threadCanStartHandoff(thread.handoff) &&
                  readCanMoveThreads(threadRef.environmentId),
                canTurnIntoProject: canTurnThreadIntoProject(threadRef),
                canRename: !fromSearch,
                // With Labs off, an open window still offers its way back.
                canPopout: threadPopoutsSupported && (threadPopoutWindowsEnabled || wasPoppedOut),
                isPoppedOut: wasPoppedOut,
                ...(threadKey === routeThreadKey
                  ? { shortcutLabel: (command) => shortcutLabelForCommand(keybindings, command) }
                  : {}),
                isFactoryTask: factory !== null,
                isReviewTask: factory?.reviewKind !== undefined,
                slackThreadLinked: (forkThreadStates.get(threadKey)?.slackThread ?? null) !== null,
                supports: {
                  settlement: configLoaded,
                  // The row menu leaves auto-settle to the thread header.
                  autoSettleOptOut: false,
                  snooze: configLoaded,
                  pinning: configLoaded,
                  folders: supportsFolders,
                  slackThreads: supportsSlackThreads,
                  titleRegeneration: configLoaded,
                },
                snoozePresets,
              },
              messages,
            ),
            position,
            source,
            { minWidth: 176 },
          ),
        );
        if (clicked._tag === "Failure" || clicked.value === null) return;
        if (
          threadActionRequiresOperate(clicked.value) &&
          !checkThreadOperations([thread], isThreadTriageAction(clicked.value), messages)
        )
          return;
        // Read again: a group can be renamed or removed while the menu is open.
        const joined = joinableGroups([thread])?.find((g) => clicked.value === `group:${g.id}`);
        if (joined) {
          void setThreadGroups([{ thread, group: joined }]);
          return;
        }
        if (clicked.value.startsWith("folder:set:")) {
          await moveThreadToFolder(
            threadRef,
            ThreadFolderId.make(clicked.value.slice("folder:set:".length)),
          );
          return;
        }
        if (clicked.value?.startsWith("snooze:")) {
          const preset =
            clicked.value === "snooze:custom"
              ? await requestCustomSnooze()
              : pickSnoozePreset(
                  snoozePresets,
                  clicked.value.slice("snooze:".length),
                  timestampFormat,
                  thread.environmentId,
                  messages,
                );
          if (preset) attemptSnooze(threadRef, preset);
          return;
        }
        switch (clicked.value) {
          case "group":
            openThreadGroupDialog({ kind: "add", threads: [thread] });
            return;
          case "ungroup":
            void setThreadGroups(ungrouped([thread]));
            return;
          case "new-thread-on-branch": {
            const result = await settlePromise(() =>
              handleNewThread(scopeProjectRef(thread.environmentId, thread.projectId), {
                branch: thread.branch,
                worktreePath: thread.worktreePath,
                envMode: thread.worktreePath ? "worktree" : "local",
                startFromOrigin: false,
              }),
            );
            if (result._tag === "Failure") {
              const error = squashAtomCommandFailure(result);
              toastManager.add(
                stackedThreadToast({
                  type: "error",
                  title: gt`Could not create thread`,
                  description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
                }),
              );
            }
            return;
          }
          case "popout":
            if (wasPoppedOut) closeThreadPopout(threadRef);
            else popOutThread(threadRef, messages);
            return;
          case "settle":
            attemptSettle(threadRef);
            return;
          case "unsettle":
            attemptUnsettle(threadRef);
            return;
          case "unsnooze":
            attemptUnsnooze(threadRef);
            return;
          case "pin":
            attemptPin(threadRef);
            return;
          case "unpin":
            attemptUnpin(threadRef);
            return;
          case "folder:new": {
            const folderId = await createFolder();
            if (folderId !== null) await moveThreadToFolder(threadRef, folderId);
            return;
          }
          case "folder:clear":
            await moveThreadToFolder(threadRef, null);
            return;
          case "turn-into-project": {
            const result = await turnThreadIntoProject(threadRef);
            if (result._tag === "Success") {
              toastManager.add({
                type: "success",
                title: gt`Project created`,
                description: thread.title,
              });
            } else if (!isAtomCommandInterrupted(result)) {
              const error = squashAtomCommandFailure(result);
              toastManager.add(
                stackedThreadToast({
                  type: "error",
                  title: gt`Could not turn thread into a project`,
                  description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
                }),
              );
            }
            return;
          }
          case "rename":
            startThreadRename(threadRef, thread.title);
            return;
          case "share-guest":
            openGuestShareDialog(threadRef);
            return;
          case "move-workspace":
            openThreadWorkspaceDialog(threadRef, "project");
            return;
          case "continue-elsewhere":
            openThreadHandoffDialog(threadRef);
            return;
          case "regenerate-title": {
            if (isRegeneratingTitle) return;
            const toast = titleRegenerationToast(
              [
                await regenerateThreadTitle({
                  environmentId: threadRef.environmentId,
                  input: { threadId: threadRef.threadId },
                }),
              ],
              messages,
            );
            if (toast) toastManager.add(toast);
            return;
          }
          case "mark-unread":
            markThreadUnread(threadRef);
            return;
          case "slack-thread":
            openSlackThreadDialog([threadRef]);
            return;
          case "factory:add":
            await addToFactory(thread);
            return;
          case "factory:remove":
            if (factory !== null) await removeFromFactory(thread, factory);
            return;
          case "reviewing:add-pr-review":
            await addToReviewing(thread, "pr-review");
            return;
          case "reviewing:add-quick-review":
            await addToReviewing(thread, "quick-review");
            return;
          case "reviewing:remove":
            await removeFromReviewing(thread);
            return;
          case "copy-path":
            if (!threadWorkspacePath) {
              toastManager.add(
                stackedThreadToast({
                  type: "error",
                  title: gt`Path unavailable`,
                  description: gt`This thread does not have a workspace path to copy.`,
                }),
              );
              return;
            }
            copyPathToClipboard(threadWorkspacePath, { path: threadWorkspacePath });
            return;
          case "copy-branch":
            if (thread.branch) {
              copyBranchToClipboard(thread.branch, { branch: thread.branch });
            }
            return;
          case "copy-thread":
            void copyThreadReference(
              threadChipCopyTarget(threadRef, thread.title, configuredHostedAppUrl(), messages),
            );
            return;
          case "copy-thread-id":
            copyThreadIdToClipboard(thread.id, { threadId: thread.id });
            return;
          case "export-human":
            await exportThread(thread, "human");
            return;
          case "export-agent":
            await exportThread(thread, "agent");
            return;
          case "archive": {
            if (confirmThreadArchive) {
              const confirmed = await settlePromise(() =>
                api.dialogs.confirm(gt`Archive thread "${{ title: thread.title }}"?`),
              );
              if (confirmed._tag === "Failure" || !confirmed.value) return;
            }
            let didArchive = false;
            const result = await archiveThread(threadRef, {
              onArchived: () => {
                didArchive = true;
              },
            });
            if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
              const error = squashAtomCommandFailure(result);
              toastManager.add(
                stackedThreadToast({
                  type: "error",
                  title: didArchive
                    ? gt`Thread archived, but navigation failed`
                    : gt`Failed to archive thread`,
                  description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
                }),
              );
              return;
            }
            return;
          }
          case "delete": {
            if (confirmThreadDelete) {
              const confirmed = await settlePromise(() =>
                api.dialogs.confirm(
                  [
                    gt`Delete thread "${{ title: thread.title }}"?`,
                    gt`This permanently clears conversation history for this thread.`,
                  ].join("\n"),
                  { variant: "destructive" },
                ),
              );
              if (confirmed._tag === "Failure" || !confirmed.value) return;
            }
            const result = await deleteThread(threadRef);
            if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
              const error = squashAtomCommandFailure(result);
              toastManager.add(
                stackedThreadToast({
                  type: "error",
                  title: gt`Failed to delete thread`,
                  description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
                }),
              );
              return;
            }
            return;
          }
          default:
            return;
        }
      })();
    },
  );
  const handleSearchResultContextMenu = useStableCallback(
    (threadRef: ScopedThreadRef, position: { x: number; y: number }, source: ContextMenuSource) =>
      handleThreadContextMenu(threadRef, position, source, true),
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to window keydown for thread navigation shortcuts using the current thread list
  useEffect(() => {
    const onWindowKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || isCommandPaletteOpen() || isModelPickerOpen()) {
        return;
      }
      const command = resolveShortcutCommand(event, keybindings, {
        platform: navigator.platform,
        context: threadShortcutContext(routeThreadRef),
      });
      const navigateToRowKey = (targetRowKey: string | null) => {
        if (!targetRowKey) return false;
        const targetDraftId = draftIdByRowKey.get(targetRowKey);
        const targetThread = threadByKey.get(targetRowKey);
        if (targetDraftId === undefined && !targetThread) return false;
        event.preventDefault();
        event.stopPropagation();
        if (targetDraftId !== undefined) navigateToDraft(targetDraftId);
        else if (targetThread)
          navigateToThread(scopeThreadRef(targetThread.environmentId, targetThread.id));
        return true;
      };
      const traversalDirection = threadTraversalDirectionFromCommand(command);
      if (traversalDirection !== null) {
        navigateToRowKey(
          resolveAdjacentThreadId({
            threadIds: orderedRowKeys,
            currentThreadId: routeRowKey,
            direction: traversalDirection,
          }),
        );
        return;
      }
      const jumpIndex = threadJumpIndexFromCommand(command ?? "");
      if (jumpIndex === null) return;
      navigateToRowKey(orderedRowKeys[jumpIndex] ?? null);
    };
    window.addEventListener("keydown", onWindowKeyDown);
    return () => window.removeEventListener("keydown", onWindowKeyDown);
  }, [
    draftIdByRowKey,
    keybindings,
    navigateToDraft,
    navigateToThread,
    orderedRowKeys,
    routeRowKey,
    routeThreadRef,
    threadByKey,
  ]);

  const showJumpHints = useThreadJumpHintsVisible(keybindings, routeThreadRef);
  const draftJumpLabelById = showJumpHints
    ? new Map(
        listedDraftIds.flatMap((id) => {
          const label = jumpLabelByKey.get(`draft:${id}`);
          return label ? [[id, label] as const] : [];
        }),
      )
    : null;

  const viewed = newThreadContext.activeThread ?? newThreadContext.activeDraftThread;
  const hasEnvironmentFilter = excludedEnvironmentIds.size > 0;
  const canReuseCurrentProject = shouldCreateNewThreadInCurrentProject(
    hasEnvironmentFilter,
    scopeGroups.length,
    projectGroups.length,
  );
  const handleNewThreadClick = (event?: ReactMouseEvent) => {
    const scopedProjectRef = resolveScopedNewThreadProjectRef({
      shiftKey: event?.shiftKey ?? false,
      scopedProjectGroups:
        hasEnvironmentFilter && scopeGroups.length === 1
          ? scopeGroups
          : boringSidebarEnabled
            ? []
            : scopedProjectGroups,
      viewed,
    });
    if (scopedProjectRef) {
      if (isMobile) setOpenMobile(false);
      void handleNewThread(scopedProjectRef);
      return;
    }
    if (event?.shiftKey || canReuseCurrentProject) {
      if (isMobile) setOpenMobile(false);
      // With no current or open project, such as when every project is archived, pick one.
      void startNewThreadFromContext({
        activeDraftThread: newThreadContext.activeDraftThread,
        activeThread: newThreadContext.activeThread ?? undefined,
        defaultProjectRef: newThreadContext.defaultProjectRef,
        handleNewThread,
      }).then((started) => {
        if (!started) openCommandPalette({ open: "new-thread-in" });
      });
      return;
    }
    if (isMobile) setOpenMobile(false);
    openCommandPalette({ open: "new-thread-in" });
  };

  const newThreadShortcutLabel =
    shortcutLabelForCommand(keybindings, "chat.new") ??
    (canReuseCurrentProject ? shortcutLabelForCommand(keybindings, "chat.newLocal") : undefined);
  const newThreadInProjectShortcutLabel = shortcutLabelForCommand(keybindings, "chat.newLocal");
  return (
    <SidebarFolderDrop>
      <SidebarChromeHeader isElectron={isElectron} />
      <SidebarContent
        ref={sidebarContentRef}
        className={cn(
          "min-h-full",
          // dnd-kit scrolls by the labels that open above the lifted row; a short list must have that room.
          dragState !== null &&
            !isContextDrag &&
            !groupOutlines.has(dragState.activeKey) &&
            (dragState.activeSection === "pinned"
              ? "min-h-[calc(100%+1.5rem)]"
              : "min-h-[calc(100%+3rem)]"),
        )}
        fixedHeader={
          <SidebarGroup
            className="z-[1]"
            onBlur={(event) => {
              const next = event.relatedTarget;
              if (
                next &&
                (event.currentTarget.contains(next) || next === clearSearchHistoryRef.current)
              ) {
                return;
              }
              setSearchFocused(false);
              if (showRecentSearches) setSearchHighlightKey(null);
            }}
          >
            <SidebarThreadHeader
              hasProjects={projects.length > 0 || excludedIds.length > 0}
              projectScope={
                <SidebarProjectScopeMenu
                  environments={environments}
                  excludedEnvironmentIds={excludedEnvironmentIds}
                  onChangeEnvironmentFilter={changeEnvironmentFilter}
                  scopeGroups={scopeGroups}
                  scopedProjectGroups={scopedProjectGroups}
                  projectScopeKeys={projectScopeKeys}
                  showProjectEnvironments={showProjectEnvironments}
                  primaryEnvironmentId={primaryEnvironmentId}
                  environmentMachineById={environmentMachineById}
                  keybindings={keybindings}
                  onSetProjectScopeKeys={setProjectScopeKeys}
                  onToggleProjectScopeKey={toggleProjectScopeKey}
                  onOpenProjectSettings={openProjectSettings}
                  onOpenAddProject={openAddProjectCommandPalette}
                />
              }
              searchInputRef={threadSearchInputRef}
              searchQuery={threadSearchQuery}
              onSearchQueryChange={changeThreadSearch}
              onSearchFocus={() => setSearchFocused(true)}
              onSearchKeyDown={handleThreadSearchKeyDown}
              isSearching={isSearchingThreads}
              searchResultCount={searchResultKeys.length}
              activeSearchResultIndex={activeSearchResultIndex}
              onClearSearch={clearThreadSearch}
            />
            {/* Starting work is the sidebar's most-used action, so it gets
                labelled, full-width buttons rather than unlabelled icons
                sharing the header with search and scope. The two share the
                width one button used to take. */}
            <div className="mt-1 flex w-full items-center gap-2">
              <SharedTooltipTrigger
                side="right"
                render={
                  <Button
                    type="button"
                    // Outlined rather than filled: the button stays the obvious
                    // target without a block of accent colour shouting from the
                    // top of every screen.
                    variant="outline"
                    className="min-w-0 flex-1"
                    onClick={handleNewThreadClick}
                    disabled={projects.length === 0}
                  />
                }
                label={
                  projectGroups.length > 1 ? (
                    <span className="flex flex-col gap-0.5">
                      <span>
                        {newThreadShortcutLabel
                          ? gt`New thread (${{ shortcut: newThreadShortcutLabel }})`
                          : gt`New thread`}
                      </span>
                      <span className="text-muted-foreground">
                        {newThreadInProjectShortcutLabel
                          ? gt`New thread in current project: Shift+click (${{ shortcut: newThreadInProjectShortcutLabel }})`
                          : gt`New thread in current project: Shift+click`}
                      </span>
                    </span>
                  ) : newThreadShortcutLabel ? (
                    gt`New thread (${{ shortcut: newThreadShortcutLabel }})`
                  ) : (
                    gt`New thread`
                  )
                }
              >
                <SquarePenIcon />
                <span className="truncate">
                  <T>New thread</T>
                </span>
              </SharedTooltipTrigger>
              {threadFolders.supported ? (
                <SharedTooltipTrigger
                  side="right"
                  render={
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label={gt`New folder`}
                      onClick={() => void createFolder()}
                    />
                  }
                  label={gt`New folder`}
                >
                  <FolderPlusIcon />
                </SharedTooltipTrigger>
              ) : null}
            </div>
          </SidebarGroup>
        }
      >
        <SidebarGroup className="flex-1" role="presentation">
          {showRecentSearches ? (
            <>
              <ul
                id="sidebar-thread-search-results"
                role="listbox"
                aria-label={gt`Recent searches`}
                className="flex flex-col gap-px"
              >
                {recentSearches.map((query, index) => (
                  <li
                    key={query}
                    role="presentation"
                    className="group/recent-search"
                    ref={index === 0 ? scrollRecentSearchIntoView : undefined}
                  >
                    <SidebarMenuButton
                      type="button"
                      role="option"
                      tabIndex={-1}
                      id={threadSearchResultId(index)}
                      aria-selected={activeSearchResultIndex === index}
                      isActive={activeSearchResultIndex === index}
                      ref={
                        activeSearchResultIndex === index && isKeyboardSearchHighlight
                          ? scrollRecentSearchIntoView
                          : undefined
                      }
                      onMouseMove={() => {
                        if (activeSearchResultIndex !== index) highlightSearchResult(index, false);
                      }}
                      onPointerDown={(event) => event.preventDefault()}
                      onClick={() => {
                        changeThreadSearch(query);
                        threadSearchInputRef.current?.focus();
                      }}
                    >
                      <span
                        className="min-w-0 flex-1 truncate"
                        dir={textDirection(query) ?? "auto"}
                      >
                        {query}
                      </span>
                      <ArrowUpLeftIcon
                        aria-hidden
                        className={cn(
                          "size-3.5 rtl:-scale-x-100",
                          activeSearchResultIndex !== index &&
                            "opacity-60 group-hover/recent-search:opacity-100",
                        )}
                      />
                    </SidebarMenuButton>
                  </li>
                ))}
              </ul>
              <div className="mt-2 pl-0.5">
                <Button
                  ref={clearSearchHistoryRef}
                  size="xs-multiline"
                  variant="ghost-muted"
                  onPointerDown={(event) => event.preventDefault()}
                  onBlur={() => {
                    setSearchFocused(false);
                    setSearchHighlightKey(null);
                  }}
                  onClick={() => {
                    changeThreadSearch("");
                    useSearchQueryHistoryStore.getState().clear();
                    threadSearchInputRef.current?.focus();
                  }}
                >
                  <span className="text-xs font-normal opacity-75">{gt`Clear search history`}</span>
                </Button>
              </div>
            </>
          ) : null}
          {isSearchingThreads ? (
            threadSearchResults.length > 0 ? (
              <DndContext
                sensors={dndSensors}
                autoScroll={false}
                onDragStart={(event) => {
                  contextDragKeyRef.current = String(event.active.id);
                }}
              >
                <ul
                  ref={searchResultsListRef}
                  id="sidebar-thread-search-results"
                  role="listbox"
                  aria-label={gt`Thread search results`}
                  className="flex flex-col gap-px"
                >
                  {threadSearchResults.map((thread, index) => {
                    const threadKey = scopedThreadKey(
                      scopeThreadRef(thread.environmentId, thread.id),
                    );
                    const isHighlighted = activeSearchResultIndex === index;
                    return (
                      <SidebarSearchResultRow
                        isSettled={settledThreadKeys.has(threadKey)}
                        key={threadKey}
                        thread={thread}
                        project={
                          projectByKey.get(`${thread.environmentId}:${thread.projectId}`) ?? null
                        }
                        projectIconFallbacks={projectIconFallbacksByKey.get(
                          `${thread.environmentId}:${thread.projectId}`,
                        )}
                        projectDisplayName={
                          projectDisplayNameByKey.get(
                            `${thread.environmentId}:${thread.projectId}`,
                          ) ?? null
                        }
                        environmentLabel={environmentLabelById.get(thread.environmentId) ?? null}
                        environmentMachine={
                          environmentMachineById.get(thread.environmentId) ?? "server"
                        }
                        providerEntryByInstanceId={
                          providerEntriesByEnvironment.get(thread.environmentId) ??
                          EMPTY_PROVIDER_ENTRIES
                        }
                        isHighlighted={isHighlighted}
                        isKeyboardHighlighted={isHighlighted && isKeyboardSearchHighlight}
                        scrollIntoView={isHighlighted && scrollActiveSearchResult}
                        isRouteActive={routeRowThreadKey === threadKey}
                        resultId={threadSearchResultId(index)}
                        searchMatch={
                          threadSearchMatchByKey.get(
                            threadSearchMatchKey({
                              environmentId: thread.environmentId,
                              threadId: thread.id,
                            }),
                          ) ?? null
                        }
                        searchQuery={threadSearchQuery}
                        searchMatchQuery={threadSearch.query}
                        onHighlight={() => {
                          if (activeSearchResultIndex === index) return;
                          highlightSearchResult(index, false);
                        }}
                        onSelect={() => selectThreadSearchResult(thread)}
                        onContextMenu={handleSearchResultContextMenu}
                        onFileDropThreads={handleFileDrop}
                      />
                    );
                  })}
                </ul>
              </DndContext>
            ) : (
              <p
                role="status"
                className="px-2 py-6 text-center text-xs text-sidebar-muted-foreground"
              >
                {threadSearch.isPending
                  ? gt`Searching thread messages…`
                  : threadSearch.failed
                    ? gt`Couldn't search thread messages`
                    : gt`No threads found`}
              </p>
            )
          ) : null}
          {/* A scope can hide every active thread; say so even when its project still has settled ones. */}
          {showEmptyState ? (
            <div className="flex flex-col items-center gap-2 px-2 py-6 text-center text-xs text-muted-foreground/60">
              {projects.length === 0 ? (
                <>
                  <span>
                    <T>No projects yet</T>
                  </span>
                  <button
                    type="button"
                    onClick={openAddProjectCommandPalette}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-sidebar-border px-2.5 py-1 text-2xs font-medium text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
                  >
                    <PlusIcon className="-mx-0.5 size-3" />
                    <T>Add project</T>
                  </button>
                </>
              ) : scopedProjectGroups.length > 0 ? (
                <>
                  <span>
                    {settledCount > 0
                      ? scopedProjectGroups.length > 1
                        ? gt`No active threads in these projects`
                        : gt`No active threads in ${{ project: scopedProjectGroups[0]!.displayName }}`
                      : scopedProjectGroups.length > 1
                        ? gt`No threads in these projects yet`
                        : gt`No threads in ${{ project: scopedProjectGroups[0]!.displayName }} yet`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setProjectScopeKeys([])}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-sidebar-border px-2.5 py-1 text-2xs font-medium text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
                  >
                    <T>Show all projects</T>
                  </button>
                </>
              ) : (
                <T>No threads yet</T>
              )}
            </div>
          ) : null}
          {showThreadList ? (
            <DndContext
              sensors={dndSensors}
              autoScroll={isContextDrag ? false : SIDEBAR_AUTO_SCROLL}
              collisionDetection={dndCollisionDetection}
              modifiers={dndModifiers}
              onDragStart={handleThreadDragStart}
              onDragOver={handleThreadDragOver}
              onDragEnd={handleThreadDragEnd}
            >
              <SidebarSortableContext
                items={sidebarListItems}
                dragging={dragState !== null}
                enabled={!isContextDrag}
                settledOrder={draggedSettledOrder}
                {...(draggedActiveOrder === undefined ? {} : { activeOrder: draggedActiveOrder })}
                settledExpanded={settledShelfExpanded}
                settledVisibleCount={settledVisibleCount}
                routeThreadKey={routeRowThreadKey}
                snoozedThreadCount={snoozedThreads.length}
              >
                <ul
                  ref={attachTreeRef}
                  // Presentation flattens VoiceOver's list interaction boundary while preserving descendant
                  // controls.
                  role="presentation"
                  className={cn(
                    "relative flex flex-col gap-px",
                    sidebarListItems.length > 0 && "flex-1",
                    actionSweep !== null && "**:pointer-events-none",
                    // Projected rows (two boundary labels, two hints) extend the scroll range; a range that
                    // shrinks as the target changes clamps scrollTop and flips the target under a still pointer.
                    // A group drag projects none.
                    dragState !== null &&
                      !isContextDrag &&
                      !groupOutlines.has(dragState.activeKey) &&
                      "after:pointer-events-none after:absolute after:inset-x-0 after:-bottom-(--sidebar-drag-reach) after:h-px after:content-['']",
                  )}
                  style={
                    dragState === null
                      ? undefined
                      : ({ "--sidebar-drag-reach": `${dragState.reach}px` } as CSSProperties)
                  }
                >
                  {(() => {
                    const draggedOutline =
                      dragState === null || isContextDrag
                        ? undefined
                        : groupOutlines.get(dragState.activeKey);
                    const renderThreadRow = (
                      thread: EnvironmentThreadShell,
                      section: SidebarSection,
                      // The tree row of the project folder this row sits in.
                      folderRow?: string,
                    ) => {
                      const threadKey = scopedThreadKey(
                        scopeThreadRef(thread.environmentId, thread.id),
                      );
                      const inFolder = folderIdOfSection(section) !== null;
                      const isCard =
                        section === "active" ||
                        section === "pinned" ||
                        section === "working" ||
                        inFolder;
                      const outline = outlines.get(threadKey);
                      const rowVariant = outline
                        ? "outline"
                        : folderRow
                          ? folderRowsMultiline
                            ? "folder-multiline"
                            : "folder"
                          : isCard && !compactThreadRows
                            ? "card"
                            : "slim";
                      return (
                        <MemoSortableThreadRow
                          key={threadKey}
                          layout={rowLayout}
                          multiplePullRequestsSupported={serverConfigs.has(thread.environmentId)}
                          sortableId={threadKey}
                          contextDrag={isContextDrag}
                          sortableDisabled={
                            renamingThreadKey === threadKey ||
                            !draggableThreadKeys.has(threadKey) ||
                            optimisticDrop !== null
                          }
                          thread={thread}
                          variant={rowVariant}
                          inFolder={inFolder}
                          lastInGroup={
                            outline?.collapsed === true || outline?.members.at(-1) === thread
                          }
                          followsGroupDrag={outline !== undefined && outline === draggedOutline}
                          dragInGroup={
                            dragState?.activeKey === threadKey && !isContextDrag
                              ? dragState.targetSection !== "settled" &&
                                dragState.targetGroup !== null
                              : null
                          }
                          activeGroup={outline?.active}
                          groupTint={
                            groupTintEnabled ? groupIconColor(outline?.group.icon) : undefined
                          }
                          section={section}
                          navigationParent={
                            outline?.id ??
                            folderRow ??
                            (section === "working" || section === "snoozed" || section === "settled"
                              ? `shelf:${section}`
                              : undefined)
                          }
                          variantAction={
                            section === "snoozed"
                              ? "unsnooze"
                              : section === "settled"
                                ? "unsettle"
                                : "settle"
                          }
                          settlementSupported={serverConfigs.has(thread.environmentId)}
                          snoozeSupported={serverConfigs.has(thread.environmentId)}
                          pinningSupported={serverConfigs.has(thread.environmentId)}
                          isPinned={thread.pinnedAt != null}
                          factory={factoryOf(thread, forkThreadStates)}
                          dropVerb={
                            dragState?.activeKey === threadKey
                              ? resolveSidebarDropVerb(dragState.activeSection, dragTargetSection)
                              : null
                          }
                          dragOverPinned={
                            dragState?.activeKey === threadKey && dragTargetSection === "pinned"
                          }
                          sweepAction={actionSweep?.keys.has(threadKey) ? actionSweep.action : null}
                          snoozedUntil={
                            section === "snoozed" && !outline?.sharedWakeAt
                              ? (thread.snoozedUntil ?? null)
                              : null
                          }
                          wokeAt={threadWokeAt(thread, { now: snoozeNow })}
                          isActive={routeRowThreadKey === threadKey}
                          revealRef={routeRowThreadKey === threadKey ? revealActiveRow : undefined}
                          isRouteThread={routeThreadKey === threadKey}
                          readOpensPullRequestsInRightPanel={readOpensPullRequestsInRightPanel}
                          jumpLabel={showJumpHints ? (jumpLabelByKey.get(threadKey) ?? null) : null}
                          environmentLabel={environmentLabelById.get(thread.environmentId) ?? null}
                          environmentMachine={
                            environmentMachineById.get(thread.environmentId) ?? "server"
                          }
                          project={
                            projectByKey.get(`${thread.environmentId}:${thread.projectId}`) ?? null
                          }
                          projectIconFallbacks={projectIconFallbacksByKey.get(
                            `${thread.environmentId}:${thread.projectId}`,
                          )}
                          projectDisplayName={
                            projectDisplayNameByKey.get(
                              `${thread.environmentId}:${thread.projectId}`,
                            ) ?? null
                          }
                          providerEntryByInstanceId={
                            providerEntriesByEnvironment.get(thread.environmentId) ??
                            EMPTY_PROVIDER_ENTRIES
                          }
                          timestampFormat={timestampFormat}
                          onThreadClick={handleThreadClick}
                          onThreadActivate={navigateToThread}
                          onStartRename={startThreadRename}
                          onRenameTitleChange={setRenamingTitle}
                          onCommitRename={commitThreadRename}
                          onCancelRename={cancelThreadRename}
                          isRenaming={renamingThreadKey === threadKey}
                          renamingTitle={renamingThreadKey === threadKey ? renamingTitle : ""}
                          onContextMenu={handleThreadContextMenu}
                          onSettle={attemptSettle}
                          onActionSweepStart={startActionSweep}
                          onUnsettle={attemptUnsettle}
                          onSnooze={attemptSnooze}
                          onUnsnooze={attemptUnsnooze}
                          onUnpin={attemptUnpin}
                          onAcknowledgeWoke={acknowledgeWoke}
                          onFileDropThreads={handleFileDrop}
                        />
                      );
                    };
                    const from =
                      isContextDrag || draggedOutline ? null : (dragState?.activeSection ?? null);
                    const items: ReactNode[] = [
                      <SidebarDraftBlock
                        key="draft-sessions"
                        layout={rowLayout}
                        draftIds={draftIds}
                        routeDraftComposer={routeDraftComposer}
                        terminalLabels={draftTerminalLabels}
                        jumpLabelByDraftId={draftJumpLabelById}
                        projectByKey={projectByKey}
                        projectIconFallbacksByKey={projectIconFallbacksByKey}
                        projectDisplayNameByKey={projectDisplayNameByKey}
                        routeDraftId={routeDraftIdForRows}
                        onNavigateToDraft={navigateToDraft}
                        onDraftContextMenu={handleDraftContextMenu}
                        onFileDropDraft={handleFileDrop}
                      />,
                    ];
                    for (const item of sidebarListItems) {
                      if (item.kind === "group") {
                        const outline = groupOutlines.get(item.key);
                        if (!outline) continue;
                        const pinTargets = groupPinTargets(outline);
                        items.push(
                          <SidebarThreadGroup
                            key={outline.id}
                            outline={outline}
                            tint={groupTintEnabled ? groupIconColor(outline.group.icon) : undefined}
                            canEdit={canOperateThreads(outline.members)}
                            canSettle={canOperateThreads(outline.members, true)}
                            canPin={
                              pinTargets.length > 0 &&
                              pinTargets.every((member) =>
                                serverConfigs.has(member.environmentId),
                              ) &&
                              canOperateThreads(pinTargets)
                            }
                            onPin={pinThreadGroup}
                            contextDrag={isContextDrag}
                            draggable={
                              (item.section === "pinned" || item.section === "active") &&
                              optimisticDrop === null
                            }
                            timestampFormat={timestampFormat}
                            onSnooze={(choice) => void snoozeThreads(outline.members, choice)}
                            onWake={() => {
                              if (!checkThreadOperations(outline.members, true, messages)) return;
                              for (const member of outline.members)
                                attemptUnsnooze(scopeThreadRef(member.environmentId, member.id));
                            }}
                            onToggle={() => toggleGroup(outline.section, outline.group.id)}
                            onSettle={() => {
                              if (!checkThreadOperations(outline.members, true, messages)) return;
                              if (outline.section === "settled") {
                                for (const member of outline.members)
                                  attemptUnsettle(scopeThreadRef(member.environmentId, member.id));
                              } else {
                                settleThreads(outline.members.map(threadShellKey));
                              }
                            }}
                            newThreadDestinations={() =>
                              threadGroupDestinations({
                                members: threads.filter(
                                  (t) => t.group?.id === outline.group.id && t.archivedAt === null,
                                ),
                                projectLabel: (projectRef) => {
                                  const key =
                                    `${projectRef.environmentId}:${projectRef.projectId}` as const;
                                  const project = projectByKey.get(key);
                                  return project &&
                                    project.archivedAt == null &&
                                    connectedEnvironmentIds.includes(projectRef.environmentId) &&
                                    readEnvironmentThreadGroupsEnabled(projectRef.environmentId) &&
                                    readEnvironmentScope(
                                      projectRef.environmentId,
                                      AuthOrchestrationOperateScope,
                                    )
                                    ? (projectDisplayNameByKey.get(key) ?? project.title)
                                    : null;
                                },
                                environmentLabel: (environmentId) =>
                                  environmentLabelById.get(environmentId) ?? null,
                              })
                            }
                            onNewThread={(projectRef) => {
                              if (isMobile) setOpenMobile(false);
                              void handleNewThread(projectRef, { group: outline.group });
                            }}
                            onEdit={(kind) => {
                              const members = threads.filter(
                                (t) => t.group?.id === outline.group.id && t.archivedAt === null,
                              );
                              if (checkThreadOperations(members, undefined, messages))
                                openThreadGroupDialog({
                                  kind,
                                  group: outline.group,
                                  threads: members,
                                });
                            }}
                          />,
                        );
                        continue;
                      }
                      if (item.kind === "thread") {
                        // Folders draw active rows in their own place below.
                        if (projectFolders !== null && item.section === "active") continue;
                        if (!item.hidden)
                          items.push(renderThreadRow(threadByKey.get(item.key)!, item.section));
                        continue;
                      }
                      const markerFolderId = folderIdOfMarker(item.marker);
                      if (markerFolderId !== null) {
                        const group = folderGroups.find(
                          (candidate) => candidate.id === markerFolderId,
                        );
                        if (!group) continue;
                        const isDropTarget = dragTargetSection === sidebarFolderSection(group.id);
                        items.push(
                          item.marker.startsWith("folder-placeholder:") ? (
                            <SidebarFolderPlaceholder
                              key={`folder-placeholder:${group.id}`}
                              marker={item.marker}
                              label={gt`Drop in ${{ name: group.name }}`}
                              isDropTarget={isDropTarget}
                            />
                          ) : (
                            <SidebarFolderHeader
                              key={`folder-header:${group.id}`}
                              marker={item.marker}
                              draggable={optimisticDrop === null}
                              label={group.name}
                              count={group.expanded ? null : group.count}
                              dragging={from !== null}
                              isDropTarget={isDropTarget}
                              onContextMenu={(event) => handleFolderContextMenu(group.id, event)}
                              onNewThread={(event) => handleNewThreadInFolder(group.id, event)}
                              toggle={{
                                expanded: group.expanded,
                                onToggle: () => toggleFolder(group.id),
                              }}
                            />
                          ),
                        );
                        continue;
                      }
                      if (projectFolders !== null && item.marker === "active-placeholder") {
                        for (const folder of projectFolders) {
                          items.push(
                            <SidebarProjectFolderHeader
                              key={`project-folder:${folder.group.projectKey}`}
                              group={folder.group}
                              collapsed={folder.collapsed}
                              hiddenThreads={folder.hiddenThreads}
                              onDragProject={manualProjectOrder ? setDraggedProjectKey : undefined}
                              draggedProject={draggedProject}
                              onDropProject={dropProject}
                              onToggle={toggleProjectFolder}
                              onNewThread={startThreadInProjectFolder}
                              onContextMenu={handleProjectFolderContextMenu}
                            />,
                          );
                          for (const thread of folder.threads) {
                            items.push(
                              renderThreadRow(
                                thread,
                                "active",
                                sidebarFolderRowId(folder.group.projectKey),
                              ),
                            );
                          }
                        }
                        continue;
                      }
                      switch (item.marker) {
                        case "pinned-header":
                          items.push(
                            <SidebarDragBoundary
                              key="pinned-header"
                              marker="pinned-header"
                              label={gt({ context: "sidebar section" })`Pinned`}
                              visible={from !== null}
                              isDropTarget={dragTargetSection === "pinned"}
                            />,
                          );
                          break;
                        case "pinned-divider":
                          items.push(
                            <SidebarDragBoundary
                              key="pinned-divider"
                              marker="pinned-divider"
                              label={gt({ context: "sidebar section" })`Active`}
                              visible={from !== null}
                              isDropTarget={dragTargetSection === "active"}
                            />,
                          );
                          break;
                        case "active-placeholder":
                          items.push(
                            <SidebarSectionPlaceholder
                              key="active-placeholder"
                              marker="active-placeholder"
                              label={gt({ context: "sidebar section" })`Active`}
                              showHint={
                                from !== null &&
                                (activeThreads.length === 0 ||
                                  (from === "active" &&
                                    activeThreads.length === 1 &&
                                    dragTargetSection !== null &&
                                    dragTargetSection !== "active"))
                              }
                              isDropTarget={dragTargetSection === "active"}
                            />,
                          );
                          break;
                        case "working-header":
                          items.push(
                            <SidebarSectionHeader
                              key="working-shelf-header"
                              marker="working-header"
                              className="mt-auto"
                              label={gt({ context: "sidebar section" })`Working`}
                              count={workingThreads.length}
                              toggle={{
                                expanded: workingShelfExpanded,
                                onToggle: toggleWorkingShelf,
                              }}
                            />,
                          );
                          break;
                        case "snoozed-header":
                          items.push(
                            <SidebarSectionHeader
                              key="snoozed-shelf-header"
                              marker="snoozed-header"
                              className={cn(workingThreads.length === 0 && "mt-auto")}
                              label={gt({ context: "sidebar section" })`Snoozed`}
                              count={snoozedThreads.length}
                              toggle={{
                                expanded: snoozedShelfExpanded,
                                onToggle: toggleSnoozedShelf,
                              }}
                            />,
                          );
                          break;
                        case "settled-header":
                          items.push(
                            <SidebarSectionHeader
                              key="settled-shelf-header"
                              marker="settled-header"
                              className={cn(
                                workingThreads.length + snoozedThreads.length === 0 && "mt-auto",
                              )}
                              label={gt({ context: "sidebar section" })`Settled`}
                              count={settledCount}
                              dragging={from !== null}
                              isDropTarget={dragTargetSection === "settled"}
                              toggle={{
                                expanded: settledShelfExpanded,
                                onToggle: toggleSettledShelf,
                              }}
                            />,
                          );
                          break;
                        case "settled-placeholder":
                          items.push(
                            <SidebarSectionPlaceholder
                              key="settled-placeholder"
                              marker="settled-placeholder"
                              label={gt({ context: "sidebar section" })`Settled`}
                              showHint={
                                from !== null &&
                                (renderedSettledThreads.length === 0 ||
                                  (from === "settled" &&
                                    renderedSettledThreads.length === 1 &&
                                    dragTargetSection !== null &&
                                    dragTargetSection !== "settled"))
                              }
                              isDropTarget={dragTargetSection === "settled"}
                            />,
                          );
                          break;
                      }
                    }
                    return items;
                  })()}
                  {settledShelfExpanded && hiddenSettledCount > 0 ? (
                    <li className="list-none">
                      <button
                        type="button"
                        data-sidebar-row="settled:more"
                        data-sidebar-parent="shelf:settled"
                        aria-disabled={olderSettledShelf.loading}
                        onClick={() => {
                          if (olderSettledShelf.loading) return;
                          olderSettledShelf.retry();
                          // A failed page was already counted when it was first asked for.
                          if (!olderSettledFailed) showMoreSettled();
                        }}
                        className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left text-sm text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground aria-disabled:cursor-default"
                      >
                        {/* Plus means "add", so revealing more uses a chevron. */}
                        <ChevronDownIcon aria-hidden className="size-4 shrink-0" />
                        {olderSettledShelf.loading
                          ? gt`Loading`
                          : olderSettledFailed
                            ? gt`Could not load older threads. Retry`
                            : gt`Show ${{ count: Math.min(hiddenSettledCount, SETTLED_TAIL_PAGE_COUNT) }} more`}
                      </button>
                    </li>
                  ) : null}
                </ul>
              </SidebarSortableContext>
            </DndContext>
          ) : null}
        </SidebarGroup>
      </SidebarContent>
      <SidebarChromeFooter isElectron={isElectron} />
    </SidebarFolderDrop>
  );
}
