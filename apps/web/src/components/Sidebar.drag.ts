import { closestCenter, type CollisionDetection, type Modifier } from "@dnd-kit/core";
import type { SortingStrategy } from "@dnd-kit/sortable";
import {
  folderHeaderMarker,
  folderIdOfDragId,
  folderIdOfListId,
  folderIdOfMarker,
  folderIdOfSection,
  folderPlaceholderMarker,
  resolveSidebarDropTarget,
  sidebarFolderSection,
  sidebarListItemId,
  sidebarMarkerId,
  type SidebarListItem,
  type SidebarListMarker,
  type SidebarSection,
} from "./Sidebar.logic";

const stationary = { x: 0, y: 0, scaleX: 1, scaleY: 1 };
const hidden = { ...stationary, scaleY: 0 };
// A row re-renders when its transform is a new object. Most rows keep their offset when the drop
// slot changes, so each offset has one object.
const offsets = new Map<number, typeof stationary>([[0, stationary]]);
function offsetBy(y: number) {
  let offset = offsets.get(y);
  if (!offset) {
    if (offsets.size > 2000) offsets.clear();
    offsets.set(y, (offset = { ...stationary, y }));
  }
  return offset;
}
type Row = Exclude<SidebarListItem, { kind: "marker" }>;
type Layout = Parameters<SortingStrategy>[0];
const isShelfHeader = (item: SidebarListItem | undefined) =>
  item?.kind === "marker" &&
  (item.marker === "working-header" ||
    item.marker === "snoozed-header" ||
    item.marker === "settled-header");
const isFolderHeader = (item: SidebarListItem | undefined) =>
  item?.kind === "marker" && item.marker.startsWith("folder-header:");
// Folder rows keep the card shape, like the rest of the live work.
const isCardSection = (section: SidebarSection) =>
  section === "pinned" ||
  section === "active" ||
  section === "working" ||
  folderIdOfSection(section) !== null;

const endsSection = (item: SidebarListItem) =>
  item.kind === "marker" && (item.marker === "pinned-divider" || isShelfHeader(item));

/**
 * The row a dragged group is over. A heading and its member rows move as one block, which can be
 * taller than the room it has to travel. So its leading edge picks the slot: the top edge on the
 * way up, the bottom edge on the way down. Crossing the middle of a row moves the block past it.
 * The block stays in its section, and its own members are not targets.
 */
function groupDragOver(
  items: readonly SidebarListItem[],
  heading: Extract<Row, { kind: "group" }>,
  { droppableRects: rects, collisionRect }: Parameters<CollisionDetection>[0],
  valid: (id: string) => boolean,
) {
  const home = rects.get(heading.key);
  if (!home) return heading.key;
  const start = items.indexOf(heading);
  let end = start + 1;
  let height = home.height;
  for (let item = items[end]; item?.kind === "thread" && item.group === heading.group;) {
    height = Math.max(height, (rects.get(item.key)?.bottom ?? home.bottom) - home.top);
    item = items[++end];
  }
  const up = collisionRect.top < home.top;
  const edge = collisionRect.top + (up ? 0 : height);
  // The rows whose middle the edge crossed, nearest first.
  const crossed: string[] = [];
  for (let index = up ? start - 1 : end; index >= 0 && index < items.length; index += up ? -1 : 1) {
    const item = items[index]!;
    if (endsSection(item)) break;
    const id = sidebarListItemId(item);
    const rect = rects.get(id);
    if (!rect) continue;
    const middle = rect.top + rect.height / 2;
    if (up ? middle < edge : middle > edge) break;
    crossed.push(id);
  }
  return crossed.findLast(valid) ?? heading.key;
}

export function restrictBelowSidebarLabel(
  { transform, containerNodeRect, draggingNodeRect }: Parameters<Modifier>[0],
  offset: number,
) {
  if (!containerNodeRect || !draggingNodeRect) return transform;
  const minimumY = containerNodeRect.top + offset - draggingNodeRect.top;
  return transform.y < minimumY ? { ...transform, y: minimumY } : transform;
}

/**
 * Keeps the rows a lifted group heading carries above the end of the scroll content, measured at
 * pickup. Carried rows past it grow the scroll range, and autoscroll then chases them without end.
 */
export function restrictCarriedRowsToScrollContent(
  {
    transform,
    draggingNodeRect,
    scrollableAncestors,
    scrollableAncestorRects,
  }: Parameters<Modifier>[0],
  carried: { height: number; contentHeight: number } | null,
) {
  const scroller = scrollableAncestors[0];
  const bounds = scrollableAncestorRects[0];
  if (!carried || !scroller || !bounds || !draggingNodeRect) return transform;
  // Modifiers see the on-screen offset; dnd-kit adds the scroll delta afterwards.
  const contentBottom = bounds.top + carried.contentHeight - scroller.scrollTop;
  const maximumY = contentBottom - carried.height - draggingNodeRect.bottom;
  return transform.y > maximumY ? { ...transform, y: maximumY } : transform;
}

interface SlotRect {
  readonly top: number;
  readonly bottom: number;
}

/**
 * The slot a drop at `y` lands on inside a folder, or null outside them all. Each folder
 * owns its heading and rows plus half the gap to each neighbour, so the bands tile the
 * list and a few pixels of movement cannot fall into a seam and flap the target.
 */
export interface FolderBandHit {
  readonly slotId: string;
  readonly top: number;
  readonly bottom: number;
}

export function folderSlotAtY(
  items: readonly SidebarListItem[],
  rects: { readonly get: (id: string) => SlotRect | undefined },
  y: number,
): FolderBandHit | null {
  const measured = items.flatMap((item) => {
    const id = sidebarListItemId(item);
    const rect = rects.get(id);
    return rect === undefined ? [] : [{ item, id, rect }];
  });
  for (const [index, entry] of measured.entries()) {
    if (!isFolderHeader(entry.item) || entry.item.kind !== "marker") continue;
    const folderId = folderIdOfMarker(entry.item.marker);
    if (folderId === null) continue;
    let last = index;
    const slotIds: string[] = [];
    for (let next = index + 1; next < measured.length; next += 1) {
      const candidate = measured[next]!;
      const belongs =
        candidate.item.kind === "marker"
          ? folderIdOfMarker(candidate.item.marker) === folderId
          : folderIdOfSection(candidate.item.section) === folderId;
      if (!belongs) break;
      slotIds.push(candidate.id);
      last = next;
    }
    const top = measured[index - 1]?.rect.bottom;
    // The inbox's stand-in row has no height and the preview leaves it in place while it
    // pushes the last folder's rows down, so the band below runs to the next real row.
    const bottom = measured
      .slice(last + 1)
      .find((candidate) => candidate.rect.bottom > candidate.rect.top)?.rect.top;
    const bandTop = top === undefined ? entry.rect.top : (top + entry.rect.top) / 2;
    const bandBottom =
      bottom === undefined
        ? measured[last]!.rect.bottom
        : (measured[last]!.rect.bottom + bottom) / 2;
    if (y < bandTop || y > bandBottom) continue;
    const under = slotIds.find((id) => {
      const rect = rects.get(id);
      return rect !== undefined && y >= rect.top && y <= rect.bottom;
    });
    return { slotId: under ?? slotIds[0] ?? entry.id, top: bandTop, bottom: bandBottom };
  }
  return null;
}

export function createSidebarCollisionDetection(
  isValidTarget: (id: string) => boolean,
  options: {
    items?: readonly SidebarListItem[];
    activationY?: number | null;
  } = {},
): CollisionDetection {
  const validity = new Map<string, boolean>();
  const { items, activationY } = options;
  const dividerId = sidebarMarkerId("pinned-divider");
  const divider = items?.findIndex((item) => sidebarListItemId(item) === dividerId) ?? -1;
  const shelf = items?.findIndex(isShelfHeader) ?? -1;
  const shelfId = items && shelf >= 0 ? sidebarListItemId(items[shelf]!) : null;
  let previousY = activationY;
  let previousTop: number | undefined;
  let section: "pinned" | "active" | undefined;
  let heldFolder: FolderBandHit | null = null;
  return (args) => {
    const { active, pointerCoordinates: pointer, droppableRects: rects, collisionRect } = args;
    const valid = (id: string) => {
      const known = validity.get(id) ?? isValidTarget(id);
      validity.set(id, known);
      return known;
    };
    // A folder heading can only land among folders, so the nearest slot is
    // chosen from those alone rather than rejected after the fact.
    const draggedFolderId = items ? folderIdOfDragId(String(active.id)) : null;
    if (items && draggedFolderId !== null) {
      const folderCollisions = closestCenter(args).filter((collision) => {
        const folderId = folderIdOfListId(items, String(collision.id));
        return folderId !== null && folderId !== draggedFolderId;
      });
      return folderCollisions.length > 0 ? folderCollisions : [{ id: active.id }];
    }
    // True while the lifted card is over a folder's band. The divider gesture below must then
    // stand aside, or it would pull the nearest inbox slot in front of the folder's own rows.
    let overFolder = false;
    // Folder slots are claimed by the pointer, not by the nearest centre: a
    // folder sits between rows, so a card's centre is usually over a
    // neighbour while the pointer is plainly on the folder.
    if (items && pointer) {
      // Live rects, not the ones measured at pickup: the preview opens the
      // drag labels above the folders, which slides them down the screen.
      const liveRects = {
        get: (id: string) => {
          const node = args.droppableContainers.find((container) => container.id === id)?.node
            .current;
          const rect =
            typeof node?.getBoundingClientRect === "function"
              ? node.getBoundingClientRect()
              : undefined;
          return rect ?? rects.get(id);
        },
      };
      // The lifted card decides, not the cursor: the card is what the user
      // sees over the folder, and the cursor sits wherever the drag happened
      // to start inside it, which on a tall card is most of a row away.
      const cardCenter = collisionRect.top + collisionRect.height / 2;
      // Claiming a folder opens space inside it, which moves the band the claim was based
      // on and would drop the claim again. The band is held relative to the pinned divider,
      // which sits above every folder: it follows real layout shifts, not the folder's growth.
      const dividerRect = liveRects.get(dividerId);
      const dividerTop = dividerRect?.top ?? 0;
      // The pinned block is reached with the cursor, not the card: the card
      // is clamped below the Pinned label, so its centre can never rise into
      // the pins. Above the divider the cursor decides and folders stand aside.
      const abovePins = pointer.y <= (dividerRect?.bottom ?? dividerTop);
      const held =
        heldFolder === null
          ? null
          : {
              slotId: heldFolder.slotId,
              top: dividerTop + heldFolder.top,
              bottom: dividerTop + heldFolder.bottom,
            };
      const hit = abovePins
        ? null
        : held !== null && cardCenter >= held.top && cardCenter <= held.bottom
          ? held
          : folderSlotAtY(items, liveRects, cardCenter);
      heldFolder =
        hit === null
          ? null
          : { slotId: hit.slotId, top: hit.top - dividerTop, bottom: hit.bottom - dividerTop };
      overFolder = hit !== null;
      const slotId = hit?.slotId ?? null;
      if (slotId !== null && slotId !== String(active.id) && valid(slotId)) {
        return [{ id: slotId }];
      }
    }
    const source = items?.find(
      (item): item is Row => item.kind !== "marker" && item.key === active.id,
    );
    const boundary = args.droppableContainers
      .find((container) => container.id === dividerId)
      ?.node.current?.querySelector(".sidebar-drag-boundary-label")
      ?.getBoundingClientRect();
    let nearest: string | number | undefined;
    if (items && source?.kind === "group")
      return [{ id: groupDragOver(items, source, args, valid) }];
    if (items && pointer && boundary && source && divider >= 0 && !overFolder) {
      section ??= source.section === "pinned" ? "pinned" : "active";
      // Scroll moves the pointer through the list too. Opening a gap moves only the label.
      const top = rects.get(sidebarMarkerId("pinned-header"))?.top ?? 0;
      const delta = pointer.y - (previousY ?? pointer.y) - (top - (previousTop ?? top));
      previousY = pointer.y;
      previousTop = top;
      if (delta < 0 && pointer.y <= boundary.bottom) section = "pinned";
      else if (delta > 0 && pointer.y >= boundary.top) section = "active";

      const shelfTop =
        shelfId === null
          ? undefined
          : args.droppableContainers
              .find((container) => container.id === shelfId)
              ?.node.current?.getBoundingClientRect().top;
      // The divider itself is a slot on the far side of the source.
      const firstActive = divider + (source.section === "pinned" ? 0 : 1);
      const from = section === "pinned" ? 0 : firstActive;
      const fromShelf = source.section === "settled" || source.section === "snoozed";
      const to = section === "pinned" ? firstActive : shelf + (fromShelf ? 1 : 0);
      if (section === "pinned" || (shelfTop !== undefined && pointer.y < shelfTop)) {
        const y = collisionRect.top + collisionRect.height / 2;
        let distance = Infinity;
        for (let i = from; i < to; i++) {
          const id = sidebarListItemId(items[i]!);
          const rect = rects.get(id);
          if (!rect) continue;
          const next = Math.abs(rect.top + rect.height / 2 - y);
          if (next > distance) break;
          nearest = id;
          distance = next;
        }
      }
    }
    nearest ??= closestCenter(args)[0]?.id;
    if (nearest === undefined) return [];
    if (nearest === active.id) return [{ id: nearest }];
    return [{ id: valid(String(nearest)) ? nearest : active.id }];
  };
}

export function createSidebarSortingStrategy(input: {
  items: readonly SidebarListItem[];
  enabled?: boolean;
  settledOrder: readonly string[];
  activeOrder?: readonly string[];
  settledExpanded: boolean;
  settledVisibleCount?: number;
  routeThreadKey?: string | null;
  snoozedThreadCount?: number;
  cardHeight?: number;
  slimHeight?: number;
}): SortingStrategy {
  if (input.enabled === false) return () => stationary;
  const { items } = input;
  const indices = new Map(items.map((item, index) => [sidebarListItemId(item), index]));
  let previous: Pick<Layout, "rects" | "activeIndex" | "overIndex"> | undefined;
  let transforms: ReturnType<SortingStrategy>[] = [];

  /**
   * A folder drag moves a whole block: its heading and the rows under it.
   * The other folders slide to show where it lands, which is the feedback a
   * heading drag can give; the heading itself follows the pointer.
   */
  function projectFolderMove({ rects, activeIndex, overIndex }: Layout) {
    const first = rects[0];
    const active = items[activeIndex];
    const over = items[overIndex];
    if (!first || active?.kind !== "marker") return [];
    const activeFolderId = folderIdOfMarker(active.marker);
    if (activeFolderId === null) return [];
    // Blocks: a folder heading and everything that belongs to it, and every
    // other slot on its own.
    const blocks: Array<{ readonly folderId: string | null; readonly entries: SidebarListItem[] }> =
      [];
    for (const item of items) {
      const headerFolderId =
        item.kind === "marker" && isFolderHeader(item) ? folderIdOfMarker(item.marker) : null;
      if (headerFolderId !== null) {
        blocks.push({ folderId: headerFolderId, entries: [item] });
        continue;
      }
      const owner =
        item.kind === "marker" ? folderIdOfMarker(item.marker) : folderIdOfSection(item.section);
      const last = blocks.at(-1);
      if (owner !== null && last?.folderId === owner) last.entries.push(item);
      else blocks.push({ folderId: null, entries: [item] });
    }
    const from = blocks.findIndex((block) => block.folderId === activeFolderId);
    const overFolderId =
      over === undefined
        ? null
        : over.kind === "marker"
          ? folderIdOfMarker(over.marker)
          : folderIdOfSection(over.section);
    const to = blocks.findIndex((block) => block.folderId === overFolderId);
    if (from < 0 || to < 0 || from === to) return [];
    const moved = [...blocks];
    const [block] = moved.splice(from, 1);
    if (block === undefined) return [];
    moved.splice(to, 0, block);
    // Only the folders move: reordering them leaves the region's height
    // unchanged, so the pins, the inbox and the shelves stay where they are.
    const folderItems = moved
      .filter((entry) => entry.folderId !== null)
      .flatMap((entry) => entry.entries);
    const regionTop = Math.min(
      ...blocks
        .filter((entry) => entry.folderId !== null)
        .flatMap((entry) => entry.entries)
        .flatMap((item) => {
          const index = indices.get(sidebarListItemId(item));
          const rect = index === undefined ? undefined : rects[index];
          return rect === undefined ? [] : [rect.top];
        }),
    );
    if (!Number.isFinite(regionTop)) return [];
    const result = items.map(() => stationary);
    let top = regionTop;
    for (const item of folderItems) {
      const index = indices.get(sidebarListItemId(item));
      const rect = index === undefined ? undefined : rects[index];
      if (rect === undefined || index === undefined) continue;
      result[index] = { ...stationary, y: top - rect.top };
      top += rect.height + 1;
    }
    result[activeIndex] = stationary;
    return result;
  }

  function project(layout: Layout) {
    const { rects, activeIndex, overIndex } = layout;
    const active = items[activeIndex];
    const over = items[overIndex] ?? active;
    if (isFolderHeader(active)) return projectFolderMove(layout);
    if (!active || active.kind === "marker" || !over || !rects[0]) return [];
    const target = resolveSidebarDropTarget(items, active.key, sidebarListItemId(over));
    if (!target) return [];
    // A heading drags its members with it.
    const block: Row[] = [active];
    if (active.kind === "group") {
      for (const item of items.slice(activeIndex + 1)) {
        if (item.kind !== "thread" || item.group !== active.group) break;
        block.push(item);
      }
    }
    // One bucket per section, folders included: a folder is a section here
    // too, so the preview needs no rule of its own.
    const groups: Record<string, Row[]> = {
      pinned: [],
      active: [],
      working: [],
      snoozed: [],
      settled: [],
    };
    const folderIds: string[] = [];
    for (const item of items) {
      if (item.kind !== "marker" || !isFolderHeader(item)) continue;
      const folderId = folderIdOfMarker(item.marker);
      if (folderId === null) continue;
      groups[sidebarFolderSection(folderId)] = [];
      folderIds.push(folderId);
    }
    let cardHeight = input.cardHeight;
    let slimHeight = input.slimHeight;
    let headerScale: number | undefined;
    for (const [index, item] of items.entries()) {
      if (item.kind === "marker") {
        if (isShelfHeader(item) || isFolderHeader(item)) {
          const height = rects[index]?.height;
          if (height) headerScale ??= height / 32;
        }
        continue;
      }
      if (item.kind === "thread" && item.hidden) continue;
      // Rows under a group heading have their own height.
      if (item.kind === "thread" && item.group === undefined) {
        if (isCardSection(item.section)) cardHeight ??= rects[index]?.height;
        else slimHeight ??= rects[index]?.height;
      }
      // A heading whose last listed member is leaving has no row after the drop.
      const emptied =
        item.kind === "group" &&
        active.kind === "thread" &&
        active.group === item.group &&
        active.section === item.section &&
        target.group !== item.group &&
        !items.some(
          (other) =>
            other.kind === "thread" &&
            other !== active &&
            other.group === item.group &&
            other.section === item.section,
        );
      if (!block.includes(item) && !emptied) (groups[item.section] ??= []).push(item);
    }
    const scale =
      slimHeight !== undefined ? slimHeight / 36 : (headerScale ?? (cardHeight ?? 82) / 82);
    cardHeight ??= 82 * scale;
    slimHeight ??= 36 * scale;
    const group = (groups[target.section] ??= []);
    const order =
      target.section === "settled"
        ? input.settledOrder
        : folderIdOfSection(target.section) !== null
          ? (target.folderOrder ?? [])
          : target.section === "active" && input.activeOrder
            ? input.activeOrder
            : target.rows;
    const ranks = new Map(order.map((key, index) => [key, index]));
    const rank = ranks.get(active.key) ?? Number.POSITIVE_INFINITY;
    // The settled order has no headings. There, a thread that sorts first in a group goes above it.
    let index = group.findIndex(
      (item) =>
        (ranks.get(item.key) ?? (item.kind === "group" ? -1 : Number.POSITIVE_INFINITY)) > rank,
    );
    const heading = group[index - 1];
    if (target.section === "settled" && heading?.kind === "group" && heading.group !== target.group)
      index -= 1;
    group.splice(
      index < 0 ? group.length : index,
      0,
      ...block.flatMap((item) =>
        item.kind === "thread" && item.hidden ? [] : [{ ...item, section: target.section }],
      ),
    );
    const settledOrder = (
      input.settledOrder.length > 0
        ? input.settledOrder
        : (groups.settled ?? []).map((item) => item.key)
    ).filter((key) => key !== active.key || target.section === "settled");
    const visible = input.settledExpanded
      ? settledOrder.slice(0, input.settledVisibleCount ?? settledOrder.length)
      : [];
    const routeKey = input.routeThreadKey;
    if (routeKey && settledOrder.includes(routeKey) && !visible.includes(routeKey)) {
      visible.push(routeKey);
    }
    // The settled order names threads only, so a shelf with group headings keeps its rows as listed.
    if (!(groups.settled ?? []).some((item) => item.kind === "group")) {
      groups.settled = visible.map((key) => ({ kind: "thread", key, section: "settled" }));
    }
    const projected: SidebarListItem[] = [];
    const marker = (name: SidebarListMarker) => projected.push({ kind: "marker", marker: name });
    const section = (name: "active" | "settled") => {
      const rows = groups[name] ?? [];
      if (rows.length > 0) projected.push(...rows);
      else marker(`${name}-placeholder`);
    };
    marker("pinned-header");
    projected.push(...(groups.pinned ?? []));
    marker("pinned-divider");
    for (const folderId of folderIds) {
      marker(folderHeaderMarker(folderId));
      const rows = groups[sidebarFolderSection(folderId)] ?? [];
      if (rows.length > 0) projected.push(...rows);
      else marker(folderPlaceholderMarker(folderId));
    }
    section("active");
    if (items.some((item) => item.kind === "marker" && item.marker === "working-header")) {
      marker("working-header");
      projected.push(...(groups.working ?? []));
    }
    if (
      (groups.snoozed ?? []).length > 0 ||
      ((active.section !== "snoozed" || (input.snoozedThreadCount ?? 0) > 1) &&
        items.some((item) => item.kind === "marker" && item.marker === "snoozed-header"))
    ) {
      marker("snoozed-header");
      projected.push(...(groups.snoozed ?? []));
    }
    marker("settled-header");
    section("settled");
    const heights = projected.map((item) => {
      const index = indices.get(sidebarListItemId(item));
      const rect = index === undefined ? undefined : rects[index];
      const fallback =
        item.kind === "thread" && item.group === undefined && isCardSection(item.section)
          ? cardHeight
          : slimHeight;
      const moved =
        item.kind === "thread" && item.key === active.key && active.section !== item.section;
      if (
        item.kind === "marker" &&
        (item.marker === "pinned-header" || item.marker === "pinned-divider")
      ) {
        // Each boundary cancels the list's 1px gap with a negative margin.
        return (rect?.height ?? 0) - 1;
      }
      // A group drag shows no drop hints, so its placeholders keep their empty height.
      return item.kind === "marker" && item.marker.includes("placeholder")
        ? active.kind === "group"
          ? (rect?.height ?? 0)
          : slimHeight
        : moved
          ? fallback
          : (rect?.height ?? fallback);
    });
    const firstShelf = items.findIndex(isShelfHeader);
    const shelfRect = rects[firstShelf];
    // Collapsed group members mount no row, so their rects are holes.
    const beforeShelf = rects.slice(0, firstShelf).findLast(Boolean);
    const lastRect = rects.findLast(Boolean);
    let shelfSpace =
      shelfRect && beforeShelf && lastRect && shelfRect.top > beforeShelf.bottom + 1
        ? Math.max(
            0,
            lastRect.bottom - rects[0].top - heights.reduce((sum, height) => sum + height + 1, -1),
          )
        : 0;
    const result = items.map(() => hidden);
    let top = rects[0].top;
    for (const [projectedIndex, item] of projected.entries()) {
      if (isShelfHeader(item)) {
        top += shelfSpace;
        shelfSpace = 0;
      }
      const index = indices.get(sidebarListItemId(item));
      const rect = index === undefined ? undefined : rects[index];
      if (index !== undefined && rect) result[index] = offsetBy(top - rect.top);
      top += heights[projectedIndex]! + 1;
    }
    result[activeIndex] = stationary;
    return result;
  }

  return (args) => {
    if (
      previous?.rects !== args.rects ||
      previous.activeIndex !== args.activeIndex ||
      previous.overIndex !== args.overIndex
    ) {
      previous = args;
      transforms = project(args);
    }
    return transforms[args.index] ?? stationary;
  };
}
