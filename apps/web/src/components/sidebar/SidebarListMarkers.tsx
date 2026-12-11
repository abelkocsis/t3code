import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { FolderIcon, PlusIcon } from "lucide-react";
import { useGT } from "gt-react";
import { type MouseEvent as ReactMouseEvent, type ReactNode, useLayoutEffect } from "react";
import { cn } from "~/lib/utils";
import {
  animateSidebarLayoutChanges,
  sidebarMarkerId,
  type SidebarListMarker,
} from "../Sidebar.logic";
import { SIDEBAR_SORTABLE_DRAG_DISABLED, SIDEBAR_SORTABLE_DRAG_ENABLED } from "./SidebarThreadRow";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

function SortableSidebarMarker(props: {
  marker: SidebarListMarker;
  className?: string;
  children?: ReactNode;
  revealOverflow?: boolean;
  /** Folder headings are dragged to reorder the folders themselves. */
  draggable?: boolean;
  "data-testid"?: string;
}) {
  const { node, setNodeRef, transform, transition, attributes, listeners, isDragging } =
    useSortable({
      id: sidebarMarkerId(props.marker),
      disabled:
        props.draggable === true ? SIDEBAR_SORTABLE_DRAG_ENABLED : SIDEBAR_SORTABLE_DRAG_DISABLED,
      animateLayoutChanges: animateSidebarLayoutChanges,
    });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the projected drop box inside the scroll viewport as drag transforms move it
  useLayoutEffect(() => {
    if (props.revealOverflow && transform?.y !== undefined) {
      node.current?.firstElementChild?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [node, props.revealOverflow, transform?.y]);
  return (
    <li
      ref={setNodeRef}
      data-thread-selection-safe
      data-testid={props["data-testid"]}
      className={cn(
        "list-none",
        isDragging && "relative z-20 rounded-md bg-sidebar-row-hover",
        props.draggable === true && "cursor-grab active:cursor-grabbing",
        props.className,
      )}
      style={{
        transform: CSS.Translate.toString(transform),
        transition: props.marker.includes("-placeholder") ? "none" : transition,
        visibility: transform?.scaleY === 0 ? "hidden" : undefined,
      }}
      {...(props.draggable === true ? attributes : {})}
      {...(props.draggable === true ? listeners : {})}
    >
      {props.children}
    </li>
  );
}

export function SidebarSectionPlaceholder(props: {
  marker: "active-placeholder" | "settled-placeholder";
  label: string;
  showHint: boolean;
  isDropTarget: boolean;
}) {
  return (
    <SortableSidebarMarker
      marker={props.marker}
      data-testid={`sidebar-${props.marker}`}
      className="relative mx-0.5 -mb-px h-0"
      // Revealing on every drag scrolls the list out from under the pointer.
      revealOverflow={
        props.marker === "settled-placeholder" && props.showHint && props.isDropTarget
      }
    >
      {props.showHint ? (
        <div
          className={cn(
            "absolute inset-x-0 top-0 flex h-9 items-center justify-center rounded-md border border-dashed border-sidebar-foreground/25 text-xs text-sidebar-foreground/80",
            props.isDropTarget && "border-primary/40 bg-primary/5 text-primary",
          )}
        >
          {props.label}
        </div>
      ) : null}
    </SortableSidebarMarker>
  );
}

/**
 * An empty thread folder's stand-in row. Unlike the shelf placeholders, which
 * sit at the end of their block and are the only candidate there, this one
 * sits between other rows: it keeps a real height so the drop layer measures
 * it where the dashed line is drawn, and the folder can be hit at all.
 */
export function SidebarFolderPlaceholder(props: {
  readonly marker: SidebarListMarker;
  readonly label: string;
  readonly isDropTarget: boolean;
}) {
  return (
    <SortableSidebarMarker marker={props.marker} className="mx-0.5 h-9 pb-0.5">
      <div
        className={cn(
          "flex h-full items-center justify-center rounded-md border border-dashed text-xs",
          props.isDropTarget
            ? "border-primary/40 bg-primary/5 text-primary"
            : "border-sidebar-border/60 text-sidebar-muted-foreground/60",
        )}
      >
        {props.label}
      </div>
    </SortableSidebarMarker>
  );
}

/** A user-made thread folder's heading: a toggle, a drag handle, a menu, and a hover "+". */
export function SidebarFolderHeader(props: {
  marker: SidebarListMarker;
  label: string;
  /** Shown after the name while the folder is closed. */
  count: number | null;
  draggable: boolean;
  onContextMenu: (event: ReactMouseEvent) => void;
  onNewThread: (event: ReactMouseEvent) => void;
  dragging: boolean;
  isDropTarget: boolean;
  toggle: { expanded: boolean; onToggle: () => void };
}) {
  const gt = useGT();
  const { onNewThread } = props;
  const label = (
    <span className="flex items-center gap-1.5">
      <FolderIcon aria-hidden className="size-3 shrink-0" />
      <span className="max-w-40 truncate">{props.label}</span>
      {props.count === null ? null : (
        <span className="font-normal tabular-nums">{props.count}</span>
      )}
    </span>
  );
  return (
    <SortableSidebarMarker
      marker={props.marker}
      draggable={props.draggable}
      data-testid={`sidebar-${props.marker}`}
      className="group/folder-header relative mx-0.5 h-8"
    >
      <CollapsibleSectionHeader
        data-sidebar-row={`shelf:${props.marker}`}
        onClick={props.toggle.onToggle}
        onContextMenu={props.onContextMenu}
        expanded={props.toggle.expanded}
        tone={props.isDropTarget ? "accent" : props.dragging ? "emphasized" : "muted"}
        data-testid="sidebar-folder-shelf-toggle"
      >
        {label}
      </CollapsibleSectionHeader>
      {/* The header is itself a button, so the plus sits on a layer above it.
          An invisible copy of the label puts the plus right after the name. */}
      <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center gap-1 px-2 text-xs font-medium">
        <span aria-hidden className="invisible">
          {label}
        </span>
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label={gt("New thread in folder")}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  onNewThread(event);
                }}
                className="pointer-events-none inline-flex size-5 cursor-pointer items-center justify-center rounded-md bg-sidebar text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:pointer-events-auto focus-visible:opacity-100 group-hover/folder-header:pointer-events-auto group-hover/folder-header:opacity-100"
              />
            }
          >
            <PlusIcon className="size-3" />
          </TooltipTrigger>
          <TooltipPopup side="top">{gt("New thread in folder")}</TooltipPopup>
        </Tooltip>
      </span>
    </SortableSidebarMarker>
  );
}

export function SidebarDragBoundary(props: {
  marker: "pinned-header" | "pinned-divider";
  label: string;
  visible: boolean;
  isDropTarget: boolean;
}) {
  return (
    <SortableSidebarMarker
      marker={props.marker}
      data-testid={`sidebar-${props.marker}`}
      className={cn("pointer-events-none relative mx-0.5 -mb-px", props.visible ? "h-6" : "h-0")}
    >
      {props.visible ? (
        <div className="sidebar-drag-boundary-label absolute inset-x-2 top-1 flex h-4 items-center gap-2">
          <span
            className={cn(
              "shrink-0 text-xs font-medium",
              props.isDropTarget ? "text-primary" : "text-sidebar-foreground/80",
            )}
          >
            {props.label}
          </span>
          <span
            aria-hidden
            className={cn(
              "h-px flex-1",
              props.isDropTarget ? "bg-primary/50" : "bg-sidebar-foreground/25",
            )}
          />
        </div>
      ) : null}
    </SortableSidebarMarker>
  );
}

export function SidebarSectionHeader(props: {
  marker: "working-header" | "snoozed-header" | "settled-header";
  label: string;
  /** A muted trailing count. */
  count: number;
  className?: string;
  dragging?: boolean;
  isDropTarget?: boolean;
  toggle: { expanded: boolean; onToggle: () => void };
}) {
  const shelf =
    props.marker === "working-header"
      ? "working"
      : props.marker === "snoozed-header"
        ? "snoozed"
        : "settled";
  return (
    <SortableSidebarMarker
      marker={props.marker}
      data-testid={`sidebar-${props.marker}`}
      className={cn("relative mx-0.5 h-8", props.className)}
    >
      <CollapsibleSectionHeader
        data-sidebar-row={`shelf:${shelf}`}
        onClick={props.toggle.onToggle}
        expanded={props.toggle.expanded}
        tone={props.isDropTarget ? "accent" : props.dragging ? "emphasized" : "muted"}
        data-testid={`sidebar-${shelf}-shelf-toggle`}
        accessory={<span className="font-normal tabular-nums">{props.count}</span>}
      >
        {props.label}
      </CollapsibleSectionHeader>
    </SortableSidebarMarker>
  );
}
