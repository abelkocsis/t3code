import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import {
  FACTORY_REVIEW_LEVELS,
  buildReviewAcceptMessage,
  buildReviewLevelMessage,
  buildReviewRecheckMessage,
  classifyFactoryInput,
  isReviewFindingOpen,
  isReviewFindingWithAuthor,
  reviewPhaseAfterFindings,
  type FactoryReviewFinding,
  type FactoryReviewLevel,
  type FactoryReviewReport,
  type ModelSelection,
  type ThreadFactory,
} from "@t3tools/contracts";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { msg, part, plural, T, useGT, useMessages, Var } from "gt-react";
import {
  ArchiveIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  BanIcon,
  CheckIcon,
  CircleCheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  EllipsisIcon,
  ExternalLinkIcon,
  FolderIcon,
  FolderPlusIcon,
  GripVerticalIcon,
  MessageSquareIcon,
  PencilIcon,
  PlayIcon,
  RefreshCwIcon,
  Trash2Icon,
  Undo2Icon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { isElectron } from "../../env";
import { useFactoryFolders } from "../../hooks/useFactoryFolders";
import { getLocalStorageItem, setLocalStorageItem } from "../../hooks/useLocalStorage";
import { useEscapeToGoBack } from "../../hooks/useNavigateBack";
import { useClientSettings } from "../../hooks/useSettings";
import { useThreadActions } from "../../hooks/useThreadActions";
import { cn, newMessageId } from "../../lib/utils";
import { REVIEWING_PANEL_REF, useRightPanelStore } from "../../rightPanelStore";
import { WorkspacePullRequestPanel } from "../pullRequest/WorkspacePullRequestPanel";
import { useProjects, useThreadProjection, useThreadShells } from "../../state/entities";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useForkThreadStates, useSetThreadFactory } from "../../state/fork";
import { useUiStateStore } from "../../uiStateStore";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { readableFailure } from "../pullRequest/pullRequestDetail.logic";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import {
  openOnHostLabel,
  showPullRequestLinkContextMenu,
} from "../pullRequest/pullRequestLinkContextMenu";
import { contextMenuSourceOf } from "../../contextMenuSource";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import { ScrollArea } from "../ui/scroll-area";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { SidebarInset } from "../ui/sidebar";
import { Textarea } from "../ui/textarea";
import { useReviewPicks } from "./reviewPicks";
import { toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import {
  collectFactoryTasks,
  factoryTaskKey,
  orderFactoryTasks,
  factoryTaskStateLabel,
  formatElapsed,
  isFactoryAgentRunning,
  type FactoryTask,
  type FactoryTaskState,
} from "../factory/factory.logic";
import { TaskModelPicker } from "../factory/TaskModelPicker";
import {
  buildApproveMessage,
  MERGE_MESSAGE,
  isReviewReadyToMerge,
  buildPostFindingsMessage,
  reviewPhaseLabel,
  SEVERITY_LABELS,
  VERDICT_LABELS,
} from "./reviewing.logic";
import { useReviewingMembership } from "./useReviewingMembership";
import { useStartReview } from "./useStartReview";

const STATE_BADGE: Record<
  FactoryTaskState,
  "warning" | "info" | "error" | "success" | "secondary"
> = {
  waiting: "warning",
  working: "info",
  idle: "secondary",
  snoozed: "secondary",
  error: "error",
  done: "success",
};

const LEVEL_LABELS: Record<FactoryReviewLevel, string> = {
  light: msg("Light"),
  medium: msg("Medium"),
  full: msg("Full"),
};

/**
 * What the start form offers: a peer review at a level, one where the agent recommends the
 * level first, or a quick review without the skill. In the order the toggle shows them.
 */
type ReviewStart = "auto" | FactoryReviewLevel | "quick";
const START_LABELS: Record<ReviewStart, string> = {
  auto: msg("Auto"),
  light: msg("Light"),
  medium: msg("Medium"),
  full: msg("Full"),
  quick: msg("Quick"),
};
const START_KEY = "t3code:reviewing-start:v1";
const StartSchema = Schema.Literals(["auto", "light", "medium", "full", "quick"]);
const isReviewStart = Schema.is(StartSchema);

function readStart(): ReviewStart {
  try {
    return getLocalStorageItem(START_KEY, StartSchema) ?? "auto";
  } catch {
    return "auto";
  }
}

/** The first word of a row: the level of a peer review, or the kind when it has none. */
function reviewDepthLabel(factory: ThreadFactory): string {
  const kind = factory.reviewKind ?? "pr-review";
  if (kind === "quick-review") return msg("Quick");
  if (kind === "deep-review") return msg("Deep");
  return factory.reviewLevel === undefined ? msg("Auto") : LEVEL_LABELS[factory.reviewLevel];
}

/** A peer review whose level the human still has to pick, with the agent's recommendation in. */
function awaitsLevel(factory: ThreadFactory): boolean {
  return (
    factory.reviewKind === "pr-review" &&
    factory.reviewLevel === undefined &&
    factory.levelAdvice !== undefined &&
    factory.phase === "human-gate"
  );
}

/** Pending or failing checks: approving is allowed but asks once more and is not recommended. */
function checksBlockApproval(task: FactoryTask): "pending" | "failing" | null {
  const checks = task.pullRequest?.snapshot?.checksState ?? null;
  return checks === "pending" || checks === "failing" ? checks : null;
}

const VERDICT_BADGE: Record<FactoryReviewReport["verdict"], "success" | "warning" | "error"> = {
  approve: "success",
  hold: "warning",
  "send-back": "error",
};

const SEVERITY_BADGE: Record<
  NonNullable<FactoryReviewFinding["severity"]>,
  "error" | "warning" | "secondary"
> = {
  block: "error",
  should: "warning",
  nit: "secondary",
};

const COLLAPSED_KEY = "t3code:reviewing-collapsed-folders:v1";
const FOLDER_DROP_PREFIX = "folder:";
/** Shares the folders' collapse memory; folder ids never take this form. */
const COMPLETED_SECTION_KEY = "completed";
const CollapsedSchema = Schema.Array(Schema.String);

function readCollapsed(): ReadonlySet<string> {
  try {
    return new Set(getLocalStorageItem(COLLAPSED_KEY, CollapsedSchema) ?? []);
  } catch {
    return new Set();
  }
}

/**
 * Review threads by folder, then the ones in no folder, then the finished ones. The folders
 * are the Reviewing page's own; a row moves between them from its menu.
 */
export function ReviewingPage() {
  useEscapeToGoBack();
  const gt = useGT();
  const navigate = useNavigate();
  const threads = useThreadShells();
  const states = useForkThreadStates();
  const folders = useFactoryFolders("reviewingFolders");
  const [now, setNow] = useState(() => Date.now());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a window timer re-reads the clock once a minute
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const order = useUiStateStore((state) => state.reviewTaskOrder);
  const setOrder = useUiStateStore((state) => state.setReviewTaskOrder);
  const setFactory = useSetThreadFactory();
  const tasks = orderFactoryTasks(collectFactoryTasks(threads, states, now, "reviewing"), order);
  const active = tasks.filter((task) => task.state !== "done");
  const completed = tasks.filter((task) => task.state === "done");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(readCollapsed);
  const [folderDialog, setFolderDialog] = useState<
    | { readonly mode: "create" }
    | { readonly mode: "rename"; readonly id: string; readonly name: string }
    | null
  >(null);
  const toggleFolder = (id: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      try {
        setLocalStorageItem(COLLAPSED_KEY, [...next], CollapsedSchema);
      } catch {
        // A full or blocked storage only loses the open/closed memory.
      }
      return next;
    });

  // A short distance keeps a plain click on the handle from starting a drag.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const folderIds = new Set(folders.folders.map((folder) => folder.id));
  const storedLayout = new Map<string | null, FactoryTask[]>();
  for (const task of active) {
    // A task whose folder was deleted sits below the folders again.
    const id =
      task.factory.folderId && folderIds.has(task.factory.folderId) ? task.factory.folderId : null;
    storedLayout.set(id, [...(storedLayout.get(id) ?? []), task]);
  }
  // While a row is dragged, the page shows it in the folder under the pointer so the rows
  // there make room for it. The stored layout takes over again once the drop is saved.
  const [dragLayout, setDragLayout] = useState<Map<string | null, FactoryTask[]> | null>(null);
  const byFolder = dragLayout ?? storedLayout;
  const unfiled = byFolder.get(null) ?? [];
  const containerOf = (layout: Map<string | null, FactoryTask[]>, key: string) => {
    for (const [container, members] of layout) {
      if (members.some((task) => factoryTaskKey(task) === key)) return container;
    }
    return undefined;
  };
  const fileTask = async (task: FactoryTask, folderId: string | null) => {
    if ((task.factory.folderId ?? null) === folderId) return;
    const result = await setFactory(task.thread.environmentId, task.thread.id, {
      ...task.factory,
      folderId,
    });
    if (result._tag === "Failure") {
      toastManager.add({ type: "error", title: gt`Could not move the review into the folder` });
    }
  };
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const draggingTask = tasks.find((task) => factoryTaskKey(task) === draggingKey) ?? null;
  const onDragStart = (event: DragStartEvent) => {
    setDraggingKey(String(event.active.id));
    setDragLayout(new Map([...storedLayout].map(([id, members]) => [id, [...members]])));
  };
  const onDragOver = (event: DragOverEvent) => {
    const { active: dragged, over } = event;
    if (!over) return;
    const draggedId = String(dragged.id);
    const overId = String(over.id);
    setDragLayout((current) => {
      if (!current) return current;
      const from = containerOf(current, draggedId);
      const to = overId.startsWith(FOLDER_DROP_PREFIX)
        ? overId.slice(FOLDER_DROP_PREFIX.length)
        : containerOf(current, overId);
      if (from === undefined || to === undefined || from === to) return current;
      const next = new Map([...current].map(([id, members]) => [id, [...members]]));
      const source = next.get(from) ?? [];
      const index = source.findIndex((task) => factoryTaskKey(task) === draggedId);
      const [moved] = source.splice(index, 1);
      if (!moved) return current;
      const target = next.get(to) ?? [];
      const overIndex = target.findIndex((task) => factoryTaskKey(task) === overId);
      target.splice(overIndex === -1 ? target.length : overIndex, 0, moved);
      next.set(from, source);
      next.set(to, target);
      return next;
    });
  };
  const onDragEnd = (event: DragEndEvent) => {
    setDraggingKey(null);
    const { active: dragged, over } = event;
    const draggedId = String(dragged.id);
    const task = tasks.find((candidate) => factoryTaskKey(candidate) === draggedId);
    const layout = dragLayout;
    setDragLayout(null);
    if (!over || !task || !layout) return;
    const container = containerOf(layout, draggedId);
    if (container === undefined) return;
    const overId = String(over.id);
    const members = layout.get(container) ?? [];
    const ordered =
      overId === draggedId || overId.startsWith(FOLDER_DROP_PREFIX)
        ? members
        : (() => {
            // The last over event already placed the row; the drop only fixes its slot.
            const keys = members.map(factoryTaskKey);
            const from = keys.indexOf(draggedId);
            const to = keys.indexOf(overId);
            if (from === -1 || to === -1) return members;
            const next = [...members];
            const [moved] = next.splice(from, 1);
            next.splice(to, 0, moved!);
            return next;
          })();
    const finalLayout = new Map(layout);
    finalLayout.set(container, ordered);
    void fileTask(task, container);
    setOrder(
      [
        ...folders.folders.flatMap((folder) => finalLayout.get(folder.id) ?? []),
        ...(finalLayout.get(null) ?? []),
      ].map(factoryTaskKey),
    );
  };

  const openThread = (task: FactoryTask) => {
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(task.thread.environmentId, task.thread.id)),
    });
  };
  const renderRow = (task: FactoryTask) => {
    const key = factoryTaskKey(task);
    const selected = selectedKey === key;
    return (
      <div key={key} className="flex flex-col gap-2">
        <ReviewRow
          task={task}
          now={now}
          selected={selected}
          folders={folders.folders}
          onSelect={() => setSelectedKey((current) => (current === key ? null : key))}
          onOpen={() => openThread(task)}
        />
        {selected ? <FindingsPanel key={key} task={task} /> : null}
      </div>
    );
  };

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none isolate">
      <div className="flex min-h-0 min-w-0 flex-1 bg-background text-foreground">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <WorkspacePageHeader electron={isElectron}>
            <div className="flex w-full min-w-0 items-center gap-3">
              <WorkspaceBreadcrumb ariaLabel={gt`Reviewing breadcrumb`} className="min-w-0 flex-1">
                <WorkspaceBreadcrumbItem current>
                  <h1>
                    <T>Reviewing</T>
                  </h1>
                </WorkspaceBreadcrumbItem>
              </WorkspaceBreadcrumb>
              {folders.supported ? (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setFolderDialog({ mode: "create" })}
                >
                  <FolderPlusIcon aria-hidden className="size-3.5" />
                  <T>New folder</T>
                </Button>
              ) : null}
            </div>
          </WorkspacePageHeader>

          <div className="flex min-h-0 min-w-0 flex-1">
            <ScrollArea className="min-h-0 flex-1">
              <WorkspacePageContainer>
                <div className="flex flex-col gap-6">
                  <StartReviewForm />
                  {tasks.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      <T>No reviews yet.</T>
                    </p>
                  ) : null}
                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    modifiers={[restrictToVerticalAxis]}
                    onDragStart={onDragStart}
                    onDragOver={onDragOver}
                    onDragEnd={onDragEnd}
                    onDragCancel={() => {
                      setDraggingKey(null);
                      setDragLayout(null);
                    }}
                  >
                    <div className="flex flex-col gap-4">
                      {folders.folders.map((folder, index) => (
                        <FolderSection
                          key={folder.id}
                          id={folder.id}
                          name={folder.name}
                          tasks={byFolder.get(folder.id) ?? []}
                          expanded={!collapsed.has(folder.id)}
                          canMoveUp={index > 0}
                          canMoveDown={index < folders.folders.length - 1}
                          onToggle={() => toggleFolder(folder.id)}
                          onMove={(direction) =>
                            void folders.moveFolder(
                              folder.id,
                              index + (direction === "up" ? -1 : 1),
                            )
                          }
                          onRename={() =>
                            setFolderDialog({ mode: "rename", id: folder.id, name: folder.name })
                          }
                          onDelete={() => void folders.deleteFolder(folder.id)}
                        >
                          <SortableContext
                            items={(byFolder.get(folder.id) ?? []).map(factoryTaskKey)}
                            strategy={verticalListSortingStrategy}
                          >
                            {(byFolder.get(folder.id) ?? []).map(renderRow)}
                          </SortableContext>
                        </FolderSection>
                      ))}
                      {unfiled.length > 0 ? (
                        <SortableContext
                          items={unfiled.map(factoryTaskKey)}
                          strategy={verticalListSortingStrategy}
                        >
                          <div className="flex flex-col gap-2">{unfiled.map(renderRow)}</div>
                        </SortableContext>
                      ) : null}
                    </div>
                    <DragOverlay dropAnimation={null}>
                      {draggingTask ? (
                        <div className="pointer-events-none w-fit max-w-md cursor-grabbing select-none truncate rounded-md border border-border bg-background px-3 py-2 text-sm shadow-md">
                          {draggingTask.thread.title}
                        </div>
                      ) : null}
                    </DragOverlay>
                  </DndContext>
                  {completed.length > 0 ? (
                    <section className="flex flex-col gap-2">
                      <h2>
                        <button
                          type="button"
                          aria-expanded={!collapsed.has(COMPLETED_SECTION_KEY)}
                          onClick={() => toggleFolder(COMPLETED_SECTION_KEY)}
                          className="flex items-center gap-1.5 rounded-md px-1 py-1 text-start text-sm font-medium text-foreground hover:bg-accent/50"
                        >
                          {collapsed.has(COMPLETED_SECTION_KEY) ? (
                            <ChevronRightIcon
                              aria-hidden
                              className="size-3.5 text-muted-foreground"
                            />
                          ) : (
                            <ChevronDownIcon
                              aria-hidden
                              className="size-3.5 text-muted-foreground"
                            />
                          )}
                          <T>Completed</T>
                          <span className="text-muted-foreground tabular-nums">
                            {completed.length}
                          </span>
                        </button>
                      </h2>
                      {collapsed.has(COMPLETED_SECTION_KEY) ? null : (
                        <div className="flex flex-col gap-2">{completed.map(renderRow)}</div>
                      )}
                    </section>
                  ) : null}
                </div>
              </WorkspacePageContainer>
            </ScrollArea>
          </div>
        </div>
        <WorkspacePullRequestPanel
          panelRef={REVIEWING_PANEL_REF}
          widthStorageKey="t3code:reviewing-pull-request-panel-width"
        />
      </div>
      <FolderNameDialog
        request={folderDialog}
        takenNames={folders.folders
          .filter((folder) => folderDialog?.mode !== "rename" || folder.id !== folderDialog.id)
          .map((folder) => folder.name)}
        onClose={() => setFolderDialog(null)}
        onSubmit={(name) => {
          if (folderDialog?.mode === "rename") {
            if (name !== folderDialog.name) void folders.renameFolder(folderDialog.id, name);
          } else {
            void folders.createFolder(name);
          }
          setFolderDialog(null);
        }}
      />
    </SidebarInset>
  );
}

/** Asks for a folder name. A name another folder already has is refused. */
function FolderNameDialog({
  request,
  takenNames,
  onClose,
  onSubmit,
}: {
  request: { readonly mode: "create" } | { readonly mode: "rename"; readonly name: string } | null;
  takenNames: ReadonlyArray<string>;
  onClose: () => void;
  onSubmit: (name: string) => void;
}) {
  const gt = useGT();
  const [name, setName] = useState("");
  const [seededFor, setSeededFor] = useState<typeof request>(null);
  if (request !== seededFor) {
    setSeededFor(request);
    setName(request?.mode === "rename" ? request.name : "");
  }
  const trimmed = name.trim();
  const taken = takenNames.some((candidate) => candidate.toLowerCase() === trimmed.toLowerCase());
  const canSubmit = trimmed.length > 0 && !taken;
  const submit = () => {
    if (canSubmit) onSubmit(trimmed);
  };
  return (
    <AlertDialog open={request !== null} onOpenChange={(open) => (!open ? onClose() : null)}>
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {request?.mode === "rename" ? gt`Rename folder` : gt`New folder`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {request?.mode === "rename"
              ? gt`The reviews inside keep their place.`
              : gt`Group reviews under one heading.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <Input
          autoFocus
          value={name}
          aria-label={gt`Folder name`}
          aria-invalid={taken}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") submit();
          }}
        />
        {taken ? (
          <p className="text-xs text-destructive">
            <T>A folder with this name already exists.</T>
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="outline" size="sm" />}>
            <T>Cancel</T>
          </AlertDialogClose>
          <Button size="sm" disabled={!canSubmit} onClick={submit}>
            {request?.mode === "rename" ? gt`Rename` : gt`Create`}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}

/** One folder: a header that opens and closes it, arrows to move it, then its rows. */
function FolderSection({
  id,
  name,
  tasks,
  expanded,
  canMoveUp,
  canMoveDown,
  onToggle,
  onMove,
  onRename,
  onDelete,
  children,
}: {
  id: string;
  name: string;
  tasks: ReadonlyArray<FactoryTask>;
  expanded: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onToggle: () => void;
  onMove: (direction: "up" | "down") => void;
  onRename: () => void;
  onDelete: () => void;
  children: ReactNode;
}) {
  const gt = useGT();
  const waiting = tasks.filter((task) => task.state === "waiting").length;
  const { setNodeRef, isOver } = useDroppable({ id: `${FOLDER_DROP_PREFIX}${id}` });
  return (
    <section className="flex flex-col gap-2">
      <div
        ref={setNodeRef}
        className={cn(
          "group flex items-center gap-1.5 rounded-md px-1 py-1 text-sm font-medium text-foreground hover:bg-accent/50",
          isOver && "bg-accent/60 ring-2 ring-ring",
        )}
      >
        <button
          type="button"
          aria-expanded={expanded}
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-start"
        >
          {expanded ? (
            <ChevronDownIcon aria-hidden className="size-3.5 text-muted-foreground" />
          ) : (
            <ChevronRightIcon aria-hidden className="size-3.5 text-muted-foreground" />
          )}
          <FolderIcon aria-hidden className="size-3.5 text-muted-foreground" />
          <span className="truncate">{name}</span>
          <span className="text-muted-foreground tabular-nums">{tasks.length}</span>
          {waiting > 0 ? (
            <Badge variant="warning" aria-label={gt`${{ waiting }} waiting on you`}>
              {waiting}
            </Badge>
          ) : null}
        </button>
        <span className="flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={gt`Move folder up`}
            disabled={!canMoveUp}
            onClick={() => onMove("up")}
          >
            <ArrowUpIcon aria-hidden className="size-3.5" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={gt`Move folder down`}
            disabled={!canMoveDown}
            onClick={() => onMove("down")}
          >
            <ArrowDownIcon aria-hidden className="size-3.5" />
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label={gt`Rename folder`} onClick={onRename}>
            <PencilIcon aria-hidden className="size-3.5" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={gt`Delete folder`}
            title={gt`The reviews inside move below the folders.`}
            onClick={onDelete}
          >
            <Trash2Icon aria-hidden className="size-3.5" />
          </Button>
        </span>
      </div>
      {expanded ? (
        <div className="ms-4 flex flex-col gap-2">
          {tasks.length === 0 ? (
            <p className="px-2 text-xs text-muted-foreground">
              <T>No reviews in this folder.</T>
            </p>
          ) : (
            children
          )}
        </div>
      ) : null}
    </section>
  );
}

function ReviewRow({
  task,
  now,
  selected,
  folders,
  onSelect,
  onOpen,
}: {
  task: FactoryTask;
  now: number;
  selected: boolean;
  folders: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  onSelect: () => void;
  onOpen: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const opensInBrowser = useClientSettings((s) => s.factoryPullRequestOpensInBrowser);
  const findings = task.factory.findings ?? [];
  const open = findings.filter(
    (finding) => isReviewFindingOpen(finding) || isReviewFindingWithAuthor(finding),
  ).length;
  const report = task.factory.report;
  const projects = useProjects();
  const project =
    projects.find(
      (candidate) =>
        candidate.environmentId === task.thread.environmentId &&
        candidate.id === task.thread.projectId,
    ) ?? null;
  const snapshot = task.pullRequest?.snapshot ?? null;
  const author = snapshot?.author?.login ?? null;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: factoryTaskKey(task),
  });
  const checks = checksBlockApproval(task);
  const details = [
    m(reviewDepthLabel(task.factory)),
    project && project.isScratch !== true ? project.title : null,
    task.pullRequest ? `#${task.pullRequest.number}` : null,
    author ? gt`by ${{ author }}` : null,
    task.factory.summary,
  ].filter((part): part is string => part !== null && part.length > 0);

  // The pull request opens in the page's own panel, unless the setting sends it to the browser.
  const openPullRequest = () => {
    const pullRequest = task.pullRequest;
    if (!pullRequest) return;
    if (opensInBrowser) {
      window.open(pullRequest.url, "_blank", "noopener,noreferrer");
      return;
    }
    useRightPanelStore.getState().openPullRequest(REVIEWING_PANEL_REF, {
      environmentId: task.thread.environmentId,
      projectId: task.thread.projectId,
      host: pullRequest.host,
      repository: pullRequest.repository,
      number: pullRequest.number,
      url: pullRequest.url,
    });
  };

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      role="button"
      tabIndex={0}
      aria-expanded={selected}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect();
        }
      }}
      className={cn(
        "group flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-2 outline-none",
        "hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        selected && "bg-accent/40",
        isDragging && "opacity-40",
      )}
    >
      <button
        type="button"
        className={cn(
          "shrink-0 cursor-grab rounded p-0.5 text-muted-foreground opacity-0 transition-opacity",
          "group-hover:opacity-100 focus-visible:opacity-100",
          isDragging && "cursor-grabbing opacity-100",
        )}
        aria-label={gt`Reorder this review`}
        onClick={(event) => event.stopPropagation()}
        {...attributes}
        {...listeners}
      >
        <GripVerticalIcon className="size-3.5" />
      </button>
      <div className="flex min-w-36 flex-1 flex-col">
        <span className="truncate text-sm text-foreground">{task.thread.title}</span>
        {awaitsLevel(task.factory) ? (
          <LevelPicker task={task} compact />
        ) : (
          <span className="truncate text-xs text-muted-foreground">{details.join(" · ")}</span>
        )}
      </div>
      {isReviewReadyToMerge(task) ? (
        <Badge variant="success">
          <T>Merge</T>
        </Badge>
      ) : report && task.factory.phase !== "done" ? (
        // The verdict colours only while the human has something to do with it.
        <Badge variant={task.state === "waiting" ? VERDICT_BADGE[report.verdict] : "outline"}>
          {m(VERDICT_LABELS[report.verdict])}
          {report.score === undefined ? "" : ` · ${report.score}`}
        </Badge>
      ) : null}
      {findings.length > 0 ? (
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {gt`${{ open }} of ${{ total: findings.length }} findings open`}
        </span>
      ) : null}
      <span
        className="shrink-0 text-xs text-muted-foreground tabular-nums"
        aria-label={gt`Time in this stage`}
      >
        {formatElapsed(task.factory.updatedAt, now)}
      </span>
      <Badge variant="outline">
        {task.factory.phase === "done" &&
        task.pullRequest?.snapshot?.state === "open" &&
        task.pullRequest.snapshot.reviewDecision === "approved"
          ? gt`Approved`
          : m(reviewPhaseLabel(task.factory.phase))}
      </Badge>
      {checks ? (
        <Badge variant={checks === "failing" ? "error" : "info"}>
          {checks === "failing" ? gt`CI failing` : gt`CI running`}
        </Badge>
      ) : null}
      <Badge variant={STATE_BADGE[task.state]}>
        {task.state === "idle" && task.factory.phase === "under-review"
          ? gt`Waiting on author`
          : task.state === "idle" && task.factory.phase === "done"
            ? gt`Waiting for merge`
            : task.state === "idle" && checks === "pending"
              ? gt`Waiting on CI`
              : m(factoryTaskStateLabel(task))}
      </Badge>
      <div
        className="flex shrink-0 items-center gap-1"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        {task.pullRequest ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={gt`Open pull request #${{ number: task.pullRequest.number }}`}
                  onClick={openPullRequest}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    void showPullRequestLinkContextMenu({
                      url: task.pullRequest?.url ?? "",
                      openLabel: openOnHostLabel(
                        sourceControlClients.get(project?.repositoryIdentity?.provider),
                      ),
                      position: { x: event.clientX, y: event.clientY },
                      source: contextMenuSourceOf(event),
                    });
                  }}
                />
              }
            >
              <PullRequestGlyph.pullRequest aria-hidden className="size-4" />
            </TooltipTrigger>
            <TooltipPopup>
              <T>
                Pull request #<Var>{task.pullRequest.number}</Var>
              </T>
            </TooltipPopup>
          </Tooltip>
        ) : null}
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={gt`Open as thread`}
                onClick={onOpen}
              />
            }
          >
            <MessageSquareIcon aria-hidden className="size-4" />
          </TooltipTrigger>
          <TooltipPopup>
            <T>Open the review as a chat thread</T>
          </TooltipPopup>
        </Tooltip>
        <ReviewMenu task={task} folders={folders} />
      </div>
    </div>
  );
}

/** Folder, sidebar, remove, and archive live behind one button so the row stays readable. */
function ReviewMenu({
  task,
  folders,
}: {
  task: FactoryTask;
  folders: ReadonlyArray<{ readonly id: string; readonly name: string }>;
}) {
  const gt = useGT();
  const { archiveThread } = useThreadActions();
  const { removeFromReviewing } = useReviewingMembership();
  const setFactory = useSetThreadFactory();
  const update = (factory: ThreadFactory) =>
    setFactory(task.thread.environmentId, task.thread.id, factory);
  const report = (ok: boolean, title: string) => {
    if (!ok) toastManager.add({ type: "error", title });
  };
  const archive = async () => {
    const result = await archiveThread(scopeThreadRef(task.thread.environmentId, task.thread.id));
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: gt`Could not archive the review`,
        description: gt`Stop the running turn first.`,
      });
    }
  };
  const setPhase = async (phase: "under-review" | "human-gate") => {
    const result = await update({ ...task.factory, phase, updatedAt: new Date().toISOString() });
    report(result._tag === "Success", gt`Could not change the review stage`);
  };
  const fileIn = async (folderId: string | null) => {
    if ((task.factory.folderId ?? null) === folderId) return;
    const result = await update({ ...task.factory, folderId });
    report(result._tag === "Success", gt`Could not move the review into the folder`);
  };

  return (
    <Menu>
      <MenuTrigger render={<Button size="icon-sm" variant="ghost" aria-label={gt`More actions`} />}>
        <EllipsisIcon aria-hidden className="size-4" />
      </MenuTrigger>
      <MenuPopup align="end">
        {folders.length > 0 ? (
          <MenuSub>
            <MenuSubTrigger>
              <FolderIcon aria-hidden className="size-3.5" />
              <T>Move to folder</T>
            </MenuSubTrigger>
            <MenuSubPopup>
              {folders.map((folder) => (
                <MenuItem key={folder.id} onClick={() => void fileIn(folder.id)}>
                  {folder.name}
                  {folder.id === task.factory.folderId ? (
                    <CheckIcon aria-hidden className="ms-auto size-3.5 ps-2" />
                  ) : null}
                </MenuItem>
              ))}
              <MenuSeparator />
              <MenuItem onClick={() => void fileIn(null)}>
                <T>No folder</T>
              </MenuItem>
            </MenuSubPopup>
          </MenuSub>
        ) : null}
        {task.pullRequest?.snapshot?.state === "open" &&
        ["review", "human-gate", "under-review"].includes(task.factory.phase) ? (
          <>
            <MenuItem
              disabled={task.factory.phase === "under-review"}
              onClick={() => void setPhase("under-review")}
            >
              <T>Mark with author</T>
            </MenuItem>
            <MenuItem
              disabled={task.factory.phase === "human-gate"}
              onClick={() => void setPhase("human-gate")}
            >
              <T>Mark your turn</T>
            </MenuItem>
            <MenuSeparator />
          </>
        ) : null}
        <MenuCheckboxItem
          checked={task.factory.showInSidebar === true}
          onCheckedChange={(checked) => {
            void update({ ...task.factory, showInSidebar: checked === true }).then((result) =>
              report(result._tag === "Success", gt`Could not change the sidebar setting`),
            );
          }}
        >
          <T>Show in sidebar</T>
        </MenuCheckboxItem>
        <MenuSeparator />
        <MenuItem onClick={() => void removeFromReviewing(task.thread)}>
          <MessageSquareIcon aria-hidden className="size-3.5" />
          <T>Remove from Reviewing, keep thread</T>
        </MenuItem>
        <MenuItem onClick={() => void archive()}>
          <ArchiveIcon aria-hidden className="size-3.5" />
          <T>Archive review</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

/**
 * The report the agent printed: verdict, score, summary, category scores, then the findings.
 * Each finding has a box to post it and a button to dismiss it. Post sends the ticked ones to
 * the agent to put on the pull request; Approve has the agent approve. A reply box covers the rest.
 */
/**
 * The three levels of a peer review, the recommended one marked. Picking one tells the agent
 * and records the level, so the row shows it from then on.
 */
function LevelPicker({ task, compact }: { task: FactoryTask; compact?: boolean }) {
  const gt = useGT();
  const m = useMessages();
  const startTurn = useAtomCommand(threadEnvironment.startTurn, { reportFailure: false });
  const setFactory = useSetThreadFactory();
  const [busy, setBusy] = useState(false);
  const recommended = task.factory.levelAdvice?.level ?? null;
  const pick = async (level: FactoryReviewLevel) => {
    if (busy) return;
    setBusy(true);
    const sent = await startTurn({
      environmentId: task.thread.environmentId,
      input: {
        threadId: task.thread.id,
        message: {
          messageId: newMessageId(),
          role: "user",
          text: buildReviewLevelMessage(level),
          attachments: [],
        },
        runtimeMode: task.thread.runtimeMode,
        interactionMode: task.thread.interactionMode,
      },
    });
    if (sent._tag === "Failure") {
      setBusy(false);
      toastManager.add({
        type: "error",
        title: gt`Could not send the level`,
        description: readableFailure(
          squashAtomCommandFailure(sent),
          gt`Try again from the thread.`,
        ),
      });
      return;
    }
    const { levelAdvice: _advice, ...rest } = task.factory;
    const stored = await setFactory(task.thread.environmentId, task.thread.id, {
      ...rest,
      reviewLevel: level,
      phase: "review",
      updatedAt: new Date().toISOString(),
    });
    setBusy(false);
    if (stored._tag === "Failure") {
      toastManager.add({ type: "error", title: gt`Could not record the level` });
    }
  };
  return (
    <div
      className={cn("flex items-center gap-1", compact ? "mt-0.5" : "")}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      {compact ? null : (
        <span className="me-1 text-xs text-muted-foreground">
          <T>Level</T>
        </span>
      )}
      {FACTORY_REVIEW_LEVELS.map((level) => (
        <Button
          key={level}
          size="xs"
          variant={level === recommended ? "default" : "outline"}
          disabled={busy}
          aria-label={
            level === recommended
              ? gt`${{ level: m(LEVEL_LABELS[level]) }}, recommended`
              : m(LEVEL_LABELS[level])
          }
          onClick={() => void pick(level)}
        >
          {m(LEVEL_LABELS[level])}
        </Button>
      ))}
    </div>
  );
}

/** The agent's first look at the pull request, and the level it recommends. */
function LevelAdvice({ task }: { task: FactoryTask }) {
  const m = useMessages();
  const advice = task.factory.levelAdvice;
  if (advice === undefined) return null;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="info">
          <T>
            Recommended: <Var>{m(LEVEL_LABELS[advice.level])}</Var>
          </T>
        </Badge>
        {advice.reason ? <span className="text-sm font-medium">{advice.reason}</span> : null}
      </div>
      {advice.summary ? (
        <p className="whitespace-pre-wrap text-sm text-muted-foreground">{advice.summary}</p>
      ) : null}
      {awaitsLevel(task.factory) ? <LevelPicker task={task} /> : null}
    </div>
  );
}

function FindingsPanel({ task }: { task: FactoryTask }) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const projects = useProjects();
  const project =
    projects.find(
      (candidate) =>
        candidate.environmentId === task.thread.environmentId &&
        candidate.id === task.thread.projectId,
    ) ?? null;
  const ref = scopeThreadRef(task.thread.environmentId, task.thread.id);
  const projection = useThreadProjection(ref)?.projection ?? null;
  const latestReply =
    projection?.messages.findLast((message) => message.role === "assistant") ?? null;
  const startTurn = useAtomCommand(threadEnvironment.startTurn, { reportFailure: false });
  const setFactory = useSetThreadFactory();
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [showReply, setShowReply] = useState(false);
  const [confirmingApprove, setConfirmingApprove] = useState(false);
  const [confirmingMerge, setConfirmingMerge] = useState(false);
  const findings = task.factory.findings ?? [];
  const report = task.factory.report;
  const working = isFactoryAgentRunning(task.thread);
  const isOpen = isReviewFindingOpen;
  const ticked = findings.filter((finding) => isOpen(finding) && checked.has(finding.text));
  const toggleIn =
    (set: (update: (current: ReadonlySet<string>) => ReadonlySet<string>) => void) =>
    (key: string, on: boolean) =>
      set((current) => {
        const next = new Set(current);
        if (on) next.add(key);
        else next.delete(key);
        return next;
      });
  const tick = toggleIn(setChecked);
  const expand = toggleIn(setExpanded);

  const send = async (text: string, failure: string) => {
    setBusy(true);
    const result = await startTurn({
      environmentId: ref.environmentId,
      input: {
        threadId: ref.threadId,
        message: { messageId: newMessageId(), role: "user", text, attachments: [] },
        runtimeMode: task.thread.runtimeMode,
        interactionMode: task.thread.interactionMode,
      },
    });
    setBusy(false);
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: failure,
        description: readableFailure(
          squashAtomCommandFailure(result),
          gt`Try again from the thread.`,
        ),
      });
      return false;
    }
    return true;
  };
  // A human gate or an author wait follows the findings; other phases are the agent's.
  const storeFindings = async (next: ReadonlyArray<FactoryReviewFinding>, failure: string) => {
    const atGate = task.factory.phase === "human-gate" || task.factory.phase === "under-review";
    const phase = atGate ? reviewPhaseAfterFindings(next) : task.factory.phase;
    const result = await setFactory(ref.environmentId, ref.threadId, {
      ...task.factory,
      findings: next,
      phase,
      ...(phase === task.factory.phase ? {} : { updatedAt: new Date().toISOString() }),
    });
    if (result._tag === "Failure") toastManager.add({ type: "error", title: failure });
    return result._tag === "Success";
  };

  const postFindings = async () => {
    if (ticked.length === 0 || busy) return;
    const sent = await send(buildPostFindingsMessage(ticked), gt`Could not send the findings`);
    if (!sent) return;
    await storeFindings(
      findings.map((finding) =>
        isOpen(finding) && checked.has(finding.text) ? { ...finding, posted: true } : finding,
      ),
      gt`Could not mark the findings as posted`,
    );
    setChecked(new Set());
  };
  const dismiss = (finding: FactoryReviewFinding, dismissed: boolean) => {
    tick(finding.text, false);
    void storeFindings(
      findings.map((candidate) =>
        candidate.text === finding.text
          ? dismissed
            ? { ...candidate, dismissed: true }
            : { ...candidate, dismissed: false }
          : candidate,
      ),
      gt`Could not change the finding`,
    );
  };
  const approve = async () => {
    if (busy) return;
    const sent = await send(buildApproveMessage(findings), gt`Could not send the approval`);
    if (!sent) return;
    await storeFindings(
      findings.map((finding) =>
        finding.posted === true && finding.resolved !== true
          ? { ...finding, accepted: true, disputed: false }
          : finding,
      ),
      gt`Could not mark the findings as accepted`,
    );
  };
  // Accepting a pushback closes its review thread on the host; reopening only changes the list.
  const accept = async (finding: FactoryReviewFinding, accepted: boolean) => {
    if (busy) return;
    const stored = await storeFindings(
      findings.map((candidate) =>
        candidate.text === finding.text ? { ...candidate, accepted, disputed: false } : candidate,
      ),
      gt`Could not change the finding`,
    );
    if (stored && accepted) {
      await send(buildReviewAcceptMessage([finding]), gt`Could not close the review thread`);
    }
  };
  const merge = async () => {
    if (busy) return;
    await send(MERGE_MESSAGE, gt`Could not send the merge`);
  };
  const recheck = async () => {
    if (busy) return;
    await send(
      buildReviewRecheckMessage(findings.filter(isReviewFindingWithAuthor)),
      gt`Could not send the re-check`,
    );
  };
  const sendReply = async () => {
    const text = reply.trim();
    if (text.length === 0 || busy) return;
    if (await send(text, gt`Could not send the reply`)) setReply("");
  };
  const openThread = () =>
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
  const openCount = findings.filter(isOpen).length;
  const unresolvedCount = openCount + findings.filter(isReviewFindingWithAuthor).length;
  // Posting comes first while a blocking or should-fix finding is still open. Approving comes
  // first once nothing is open and the author has nothing left to address.
  const importantOpen = findings.some(
    (finding) => isOpen(finding) && (finding.severity === "block" || finding.severity === "should"),
  );
  const withAuthor = findings.some(isReviewFindingWithAuthor);
  const checks = checksBlockApproval(task);
  // The approval stands on this head; there is nothing to approve again.
  const approved =
    task.factory.phase === "done" && task.pullRequest?.snapshot?.reviewDecision === "approved";
  // A clean review approves at once; the confirmation is only for a doubtful approval.
  const confirmApprove = importantOpen || withAuthor || checks !== null;
  const readyToMerge = isReviewReadyToMerge(task);

  return (
    <section className="ms-6 flex flex-col gap-4 rounded-lg border border-border/60 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="truncate text-sm font-medium">{task.thread.title}</h2>
        <Button size="xs" variant="outline" onClick={openThread}>
          <ExternalLinkIcon aria-hidden className="size-3.5" />
          <T>Open thread</T>
        </Button>
      </div>

      {report ? (
        <ReportSummary report={report} />
      ) : task.factory.levelAdvice !== undefined ? (
        <LevelAdvice task={task} />
      ) : (
        <p className="text-sm text-muted-foreground">
          {working ? gt`The agent is reviewing.` : gt`No report yet.`}
        </p>
      )}

      {findings.length > 0 ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-medium text-muted-foreground">
              {gt`${{ open: unresolvedCount }} of ${{ total: findings.length }} findings open`}
            </h3>
            <Button
              size="xs"
              variant="ghost"
              disabled={busy || openCount === 0}
              onClick={() => {
                const all = findings.filter(isOpen).map((finding) => finding.text);
                setChecked((current) =>
                  all.every((key) => current.has(key)) ? new Set() : new Set(all),
                );
              }}
            >
              <T>Tick all open</T>
            </Button>
          </div>
          <ul className="flex flex-col divide-y divide-border/60 rounded-md border border-border/60">
            {findings.map((finding) => {
              const open = isOpen(finding);
              const shown = expanded.has(finding.text);
              return (
                <li
                  key={finding.text}
                  className={cn(
                    "flex items-start gap-2 px-3 py-2 text-sm",
                    !open && "text-muted-foreground",
                  )}
                >
                  <Checkbox
                    aria-label={gt`Post this finding`}
                    className="mt-0.5"
                    checked={finding.posted === true || checked.has(finding.text)}
                    disabled={!open || busy}
                    onCheckedChange={(next) => tick(finding.text, next === true)}
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {finding.severity ? (
                        <Badge size="sm" variant={SEVERITY_BADGE[finding.severity]}>
                          {m(SEVERITY_LABELS[finding.severity])}
                        </Badge>
                      ) : null}
                      <span className={cn(finding.dismissed && "line-through")}>
                        {finding.text}
                      </span>
                      {finding.resolved ? (
                        <Badge size="sm" variant="success">
                          <T>Addressed</T>
                        </Badge>
                      ) : finding.accepted ? (
                        <Badge size="sm" variant="success">
                          <T>Accepted</T>
                        </Badge>
                      ) : finding.disputed ? (
                        <Badge size="sm" variant="warning">
                          <T>Needs you</T>
                        </Badge>
                      ) : finding.posted ? (
                        <Badge size="sm" variant="info">
                          <T>With author</T>
                        </Badge>
                      ) : null}
                      {finding.dismissed ? (
                        <Badge size="sm" variant="outline">
                          <T>Dismissed</T>
                        </Badge>
                      ) : null}
                    </div>
                    {finding.location ? (
                      <span className="font-mono text-xs text-muted-foreground">
                        {finding.location}
                      </span>
                    ) : null}
                    {finding.detail && shown ? (
                      <p className="whitespace-pre-wrap text-xs text-muted-foreground">
                        {finding.detail}
                      </p>
                    ) : null}
                  </div>
                  <span className="flex shrink-0 items-center gap-0.5">
                    {finding.detail ? (
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-expanded={shown}
                        aria-label={shown ? gt`Hide detail` : gt`Show detail`}
                        onClick={() => expand(finding.text, !shown)}
                      >
                        {shown ? (
                          <ChevronDownIcon aria-hidden className="size-3.5" />
                        ) : (
                          <ChevronRightIcon aria-hidden className="size-3.5" />
                        )}
                      </Button>
                    ) : null}
                    {finding.posted && finding.url ? (
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={gt`Open the review comment`}
                        onClick={() => {
                          if (finding.url)
                            window.open(finding.url, "_blank", "noopener,noreferrer");
                        }}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          void showPullRequestLinkContextMenu({
                            url: finding.url ?? "",
                            openLabel: openOnHostLabel(
                              sourceControlClients.get(project?.repositoryIdentity?.provider),
                            ),
                            position: { x: event.clientX, y: event.clientY },
                            source: contextMenuSourceOf(event),
                          });
                        }}
                      >
                        <ExternalLinkIcon aria-hidden className="size-3.5" />
                      </Button>
                    ) : null}
                    {finding.posted && !finding.resolved ? (
                      finding.accepted ? (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={gt`Reopen finding`}
                          disabled={busy}
                          onClick={() => void accept(finding, false)}
                        >
                          <Undo2Icon aria-hidden className="size-3.5" />
                        </Button>
                      ) : (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={gt`Accept the pushback`}
                          disabled={busy}
                          onClick={() => void accept(finding, true)}
                        >
                          <CircleCheckIcon aria-hidden className="size-3.5" />
                        </Button>
                      )
                    ) : finding.posted ? null : finding.dismissed ? (
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={gt`Restore finding`}
                        disabled={busy}
                        onClick={() => dismiss(finding, false)}
                      >
                        <Undo2Icon aria-hidden className="size-3.5" />
                      </Button>
                    ) : (
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={gt`Dismiss finding`}
                        disabled={busy}
                        onClick={() => dismiss(finding, true)}
                      >
                        <BanIcon aria-hidden className="size-3.5" />
                      </Button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : report ? (
        <p className="text-sm text-muted-foreground">
          <T>No findings.</T>
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button size="xs" variant="ghost" onClick={() => setShowReply((current) => !current)}>
          <MessageSquareIcon aria-hidden className="size-3.5" />
          <T>Reply</T>
        </Button>
        {withAuthor ? (
          <Button
            size="xs"
            variant="outline"
            disabled={busy || working}
            onClick={() => void recheck()}
          >
            <RefreshCwIcon aria-hidden className="size-3.5" />
            <T>Re-check</T>
          </Button>
        ) : null}
        <Button
          size="xs"
          variant={importantOpen ? "default" : "outline"}
          disabled={busy || ticked.length === 0}
          onClick={() => void postFindings()}
        >
          {ticked.length === 0
            ? gt`Post findings`
            : gt`${plural(
                { count: ticked.length },
                {
                  one: part`Post ${{ count: ticked.length }} finding`,
                  other: part`Post ${{ count: ticked.length }} findings`,
                },
              )}`}
        </Button>
        {readyToMerge ? (
          <Button
            size="xs"
            variant="outline"
            disabled={busy || working}
            onClick={() => setConfirmingMerge(true)}
          >
            <PullRequestGlyph.merged aria-hidden className="size-3.5" />
            <T>Merge</T>
          </Button>
        ) : null}
        {approved ? null : (
          <Button
            size="xs"
            variant={confirmApprove ? "outline" : "default"}
            disabled={busy || working}
            onClick={() => (confirmApprove ? setConfirmingApprove(true) : void approve())}
          >
            <CheckIcon aria-hidden className="size-3.5" />
            <T>Approve</T>
          </Button>
        )}
      </div>
      {showReply ? (
        <div className="flex flex-col gap-2">
          {latestReply ? (
            <div className="flex flex-col gap-1">
              <p className="text-xs font-medium text-muted-foreground">
                {working ? gt`Agent is working. Last reply:` : gt`Last reply from the agent:`}
              </p>
              <p className="line-clamp-6 whitespace-pre-wrap text-sm">{latestReply.text}</p>
            </div>
          ) : null}
          <Textarea
            autoFocus
            value={reply}
            onChange={(event) => setReply(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void sendReply();
              }
            }}
            placeholder={gt`Reply to the agent. Enter sends, Shift+Enter adds a line.`}
            rows={2}
            disabled={busy}
          />
          <div className="flex justify-end">
            <Button
              size="xs"
              disabled={busy || reply.trim().length === 0}
              onClick={() => void sendReply()}
            >
              {busy ? gt`Sending...` : gt`Send`}
            </Button>
          </div>
        </div>
      ) : null}
      <AlertDialog
        open={confirmingApprove}
        onOpenChange={(open) => (!open ? setConfirmingApprove(false) : null)}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>Approve the pull request?</T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              {checks === "failing"
                ? gt`CI is failing on this pull request. The agent still approves it on the host under your account and answers the Slack thread when there is one.`
                : checks === "pending"
                  ? gt`CI is still running on this pull request. The agent still approves it on the host under your account and answers the Slack thread when there is one.`
                  : gt`Findings are still open or with the author. The agent still approves it on the host under your account and answers the Slack thread when there is one.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" size="sm" />}>
              <T>Cancel</T>
            </AlertDialogClose>
            <Button
              size="sm"
              variant={checks === null ? "default" : "destructive"}
              onClick={() => {
                setConfirmingApprove(false);
                void approve();
              }}
            >
              {checks === null ? gt`Approve` : gt`Approve anyway`}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
      <AlertDialog
        open={confirmingMerge}
        onOpenChange={(open) => (!open ? setConfirmingMerge(false) : null)}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>Merge the pull request?</T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              {gt`The agent merges ${{ title: task.pullRequest?.snapshot?.title ?? gt`the pull request` }} into the base branch on the host under your account. This cannot be undone. The author usually merges; only continue when that is your job here.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" size="sm" />}>
              <T>Cancel</T>
            </AlertDialogClose>
            <Button
              size="sm"
              variant="destructive"
              onClick={() => {
                setConfirmingMerge(false);
                void merge();
              }}
            >
              <T>Merge now</T>
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </section>
  );
}

/** Verdict, score, headline, summary, the scored categories, then the rest of the report folded. */
function ReportSummary({ report }: { report: FactoryReviewReport }) {
  const gt = useGT();
  const m = useMessages();
  const [openSections, setOpenSections] = useState<ReadonlySet<string>>(new Set());
  const categories = report.categories ?? [];
  const sections = report.sections ?? [];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-2">
        <Badge variant={VERDICT_BADGE[report.verdict]}>{m(VERDICT_LABELS[report.verdict])}</Badge>
        {report.score === undefined ? null : (
          <span className="text-lg font-semibold tabular-nums">
            {report.score}
            <span className="text-xs font-normal text-muted-foreground">/100</span>
          </span>
        )}
        {report.headline ? <span className="text-sm font-medium">{report.headline}</span> : null}
      </div>
      {report.summary ? (
        <p className="whitespace-pre-wrap text-sm text-muted-foreground">{report.summary}</p>
      ) : null}
      {categories.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {categories.map((category) => {
            const ratio =
              category.score !== null && category.max > 0
                ? Math.min(1, category.score / category.max)
                : 0;
            return (
              <li
                key={category.name}
                className="grid grid-cols-[10rem_4rem_1fr] items-start gap-3 text-xs"
              >
                <span className="truncate font-medium">{category.name}</span>
                <span className="flex items-center gap-1.5 tabular-nums">
                  <span aria-hidden className="h-1.5 w-8 overflow-hidden rounded-full bg-input/60">
                    <span
                      className={cn(
                        "block h-full rounded-full",
                        ratio >= 0.8
                          ? "bg-success"
                          : ratio >= 0.5
                            ? "bg-warning"
                            : "bg-destructive",
                      )}
                      style={{ width: `${Math.round(ratio * 100)}%` }}
                    />
                  </span>
                  {category.score ?? "–"}/{category.max}
                </span>
                <span className="text-muted-foreground">{category.evidence ?? ""}</span>
              </li>
            );
          })}
        </ul>
      ) : null}
      {sections.length > 0 ? (
        <div className="flex flex-col gap-1">
          {sections.map((section) => {
            const open = openSections.has(section.title);
            return (
              <div key={section.title} className="flex flex-col gap-1">
                <button
                  type="button"
                  aria-expanded={open}
                  className="flex items-center gap-1 text-start text-xs font-medium hover:underline"
                  onClick={() =>
                    setOpenSections((current) => {
                      const next = new Set(current);
                      if (!next.delete(section.title)) next.add(section.title);
                      return next;
                    })
                  }
                >
                  {open ? (
                    <ChevronDownIcon aria-hidden className="size-3.5 text-muted-foreground" />
                  ) : (
                    <ChevronRightIcon aria-hidden className="size-3.5 text-muted-foreground" />
                  )}
                  {section.title}
                </button>
                {open ? (
                  <p className="ms-4.5 whitespace-pre-wrap text-xs text-muted-foreground">
                    {section.body}
                  </p>
                ) : null}
              </div>
            );
          })}
          <span className="sr-only">{gt`Report sections`}</span>
        </div>
      ) : null}
    </div>
  );
}

// The unsent form outlives navigation away from the page, but not a reload.
let startReviewDraft: {
  text: string;
  kind: ReviewStart;
  modelSelection: ModelSelection | null;
} = { text: "", kind: readStart(), modelSelection: null };

/** One field for a pull request link or a Slack link, the review kind, and the model. */
function StartReviewForm() {
  const gt = useGT();
  const m = useMessages();
  const environmentId = usePrimaryEnvironmentId();
  const startReview = useStartReview();
  // Picks from the Pull requests page fill the form once and leave the store.
  const [text, setText] = useState(() => {
    const picks = useReviewPicks.getState().urls;
    if (picks.length === 0) return startReviewDraft.text;
    useReviewPicks.getState().clear();
    return [startReviewDraft.text, ...picks].filter((line) => line.length > 0).join("\n");
  });
  const [kind, setKind] = useState<ReviewStart>(startReviewDraft.kind);
  const [modelSelection, setModelSelection] = useState(startReviewDraft.modelSelection);
  const [starting, setStarting] = useState(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mirrors the form into a module-level draft that outlives the page
  useEffect(() => {
    startReviewDraft = { text, kind, modelSelection };
  }, [text, kind, modelSelection]);

  // One link per line starts one review each; a single Slack link fans out on the server.
  const inputs = text
    .split("\n")
    .map((line) => classifyFactoryInput(line))
    .filter((candidate) => candidate !== null);
  const input = inputs.length > 0 ? inputs[0] : null;

  const start = async () => {
    if (!input || environmentId === null) return;
    setStarting(true);
    let started = 0;
    for (const candidate of inputs) {
      const result = await startReview(
        environmentId,
        candidate,
        kind === "quick" ? "quick-review" : "pr-review",
        {
          modelSelection,
          ...(kind === "quick" || kind === "auto" ? {} : { level: kind }),
        },
      );
      if (!result.ok) {
        toastManager.add({
          type: "error",
          title: result.title,
          ...(result.detail === undefined ? {} : { description: result.detail }),
        });
        break;
      }
      started += 1;
    }
    setStarting(false);
    if (started === 0) return;
    setText("");
    toastManager.add({
      type: "success",
      title: gt`${plural(
        { count: started },
        { one: part`Review started`, other: part`${{ count: started }} reviews started` },
      )}`,
    });
  };

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-medium text-foreground">
        <T>Start a review</T>
      </h2>
      <Textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={gt`Pull request URL or Slack message link, one per line`}
        rows={2}
        disabled={starting}
      />
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          aria-label={gt`Review level`}
          value={[kind]}
          onValueChange={(next) => {
            const value = next[0];
            if (isReviewStart(value)) {
              setKind(value);
              try {
                setLocalStorageItem(START_KEY, value, StartSchema);
              } catch {
                // A blocked storage only loses the remembered level.
              }
            }
          }}
        >
          {(Object.keys(START_LABELS) as ReviewStart[]).map((candidate) => (
            <Toggle key={candidate} value={candidate}>
              {m(START_LABELS[candidate])}
            </Toggle>
          ))}
        </ToggleGroup>
        <span className="flex-1" />
        {environmentId !== null ? (
          <TaskModelPicker
            environmentId={environmentId}
            project={null}
            value={modelSelection}
            onChange={setModelSelection}
          />
        ) : null}
        <Button
          size="sm"
          disabled={starting || !input || environmentId === null}
          onClick={() => void start()}
        >
          <PlayIcon aria-hidden className="size-3.5" />
          {starting ? gt`Starting...` : gt`Go`}
        </Button>
      </div>
    </section>
  );
}
