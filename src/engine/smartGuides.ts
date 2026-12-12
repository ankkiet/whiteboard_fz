import { BoardElement, NotebookPaperSize, Point, Rect, ResizeHandle } from '../types/board';
import { getElementBounds, MIN_ELEMENT_SIZE } from './geometry';
import { getEffectiveGroupId } from './groupUtils';
import { getNotebookConfig, getNotebookMargins } from './notebookEngine';

export const SMART_GUIDES_STORAGE_KEY = 'fzink_smart_guides_enabled';
export const DEFAULT_SNAP_THRESHOLD_PX = 6;
const MATCH_EPSILON = 0.75;
const MIN_SPACING_GAP = 2;

export function readSavedSmartGuidesEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SMART_GUIDES_STORAGE_KEY);
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function saveSmartGuidesEnabledPreference(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SMART_GUIDES_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

export type AlignmentGuideAxis = 'x' | 'y';
export type AlignmentAnchorKind = 'start' | 'center' | 'end';

export interface AlignmentGuide {
  axis: AlignmentGuideAxis;
  position: number;
  from: number;
  to: number;
  kind: AlignmentAnchorKind;
  points: Point[];
}

export interface SpacingGuideSegment {
  from: number;
  to: number;
  crossPos: number;
  gap: number;
}

export interface SpacingGuide {
  axis: 'x' | 'y';
  distance: number;
  segments: SpacingGuideSegment[];
}

export interface ActiveSmartGuides {
  alignmentGuides: AlignmentGuide[];
  spacingGuides: SpacingGuide[];
}

export interface MoveSmartGuidesResult {
  dx: number;
  dy: number;
  snappedX: boolean;
  snappedY: boolean;
  alignmentGuides: AlignmentGuide[];
  spacingGuides: SpacingGuide[];
}

export interface ResizeSmartGuidesResult {
  rect: Rect;
  snappedX: boolean;
  snappedY: boolean;
  alignmentGuides: AlignmentGuide[];
  spacingGuides: SpacingGuide[];
}

/**
 * Collects bounding rectangles of candidate snap targets from board elements,
 * collapsing grouped elements into single group bounding boxes and skipping
 * excluded IDs and degenerate tiny strokes.
 */
export function collectSnapTargetRects(
  elements: BoardElement[],
  excludeIds: Iterable<string>,
  editingGroupId: string | null = null,
  focusRect?: Rect | null,
  maxTargets = 160
): Rect[] {
  const excludeSet = new Set(excludeIds);
  const groupBounds = new Map<string, { minX: number; minY: number; maxX: number; maxY: number }>();
  const targets: Rect[] = [];

  for (const el of elements) {
    if (excludeSet.has(el.id)) continue;

    const b = getElementBounds(el);
    const width = b.maxX - b.minX;
    const height = b.maxY - b.minY;

    if ((el.type === 'stroke' || el.type === 'highlighter') && el.width < 2 && el.height < 2) {
      continue;
    }
    if (width < 2 && height < 2) {
      continue;
    }

    const gid = getEffectiveGroupId(el, editingGroupId);
    if (gid) {
      const existing = groupBounds.get(gid);
      if (existing) {
        if (b.minX < existing.minX) existing.minX = b.minX;
        if (b.minY < existing.minY) existing.minY = b.minY;
        if (b.maxX > existing.maxX) existing.maxX = b.maxX;
        if (b.maxY > existing.maxY) existing.maxY = b.maxY;
      } else {
        groupBounds.set(gid, { minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY });
      }
    } else {
      targets.push({ x: b.minX, y: b.minY, width, height });
    }
  }

  for (const gb of groupBounds.values()) {
    const w = gb.maxX - gb.minX;
    const h = gb.maxY - gb.minY;
    if (w >= 2 || h >= 2) {
      targets.push({ x: gb.minX, y: gb.minY, width: w, height: h });
    }
  }

  if (targets.length > maxTargets && focusRect) {
    const focusCx = focusRect.x + focusRect.width / 2;
    const focusCy = focusRect.y + focusRect.height / 2;
    targets.sort((a, b) => {
      const da = Math.hypot(a.x + a.width / 2 - focusCx, a.y + a.height / 2 - focusCy);
      const db = Math.hypot(b.x + b.width / 2 - focusCx, b.y + b.height / 2 - focusCy);
      return da - db;
    });
    return targets.slice(0, maxTargets);
  }

  return targets;
}

/**
 * Returns the content margin rectangle of the notebook page containing `rect`'s center.
 */
export function getNotebookPageReferenceRect(rect: Rect, paperSize: NotebookPaperSize): Rect {
  const config = getNotebookConfig(paperSize);
  const centerY = rect.y + rect.height / 2;
  const pageIndex = Math.max(0, Math.floor(centerY / config.height));
  const margins = getNotebookMargins(pageIndex, config);
  return {
    x: margins.left,
    y: margins.top,
    width: margins.contentWidth,
    height: margins.contentHeight,
  };
}

function getAxisStart(r: Rect, axis: AlignmentGuideAxis): number {
  return axis === 'x' ? r.x : r.y;
}

function getAxisSize(r: Rect, axis: AlignmentGuideAxis): number {
  return axis === 'x' ? r.width : r.height;
}

function getAxisEnd(r: Rect, axis: AlignmentGuideAxis): number {
  return getAxisStart(r, axis) + getAxisSize(r, axis);
}

function getAxisCenter(r: Rect, axis: AlignmentGuideAxis): number {
  return getAxisStart(r, axis) + getAxisSize(r, axis) / 2;
}

function getCrossAxis(axis: AlignmentGuideAxis): AlignmentGuideAxis {
  return axis === 'x' ? 'y' : 'x';
}

function overlapsOnCrossAxis(a: Rect, b: Rect, axis: AlignmentGuideAxis): boolean {
  const cross = getCrossAxis(axis);
  const aStart = getAxisStart(a, cross);
  const aEnd = getAxisEnd(a, cross);
  const bStart = getAxisStart(b, cross);
  const bEnd = getAxisEnd(b, cross);
  return aStart < bEnd && aEnd > bStart;
}

function computeCrossMidpoint(a: Rect, b: Rect, axis: AlignmentGuideAxis): number {
  const cross = getCrossAxis(axis);
  const aStart = getAxisStart(a, cross);
  const aEnd = getAxisEnd(a, cross);
  const bStart = getAxisStart(b, cross);
  const bEnd = getAxisEnd(b, cross);
  const overlapStart = Math.max(aStart, bStart);
  const overlapEnd = Math.min(aEnd, bEnd);
  if (overlapEnd > overlapStart) {
    return (overlapStart + overlapEnd) / 2;
  }
  return (getAxisCenter(a, cross) + getAxisCenter(b, cross)) / 2;
}

function findBestAlignmentDeltaForAxis(
  movingRect: Rect,
  targets: Rect[],
  axis: AlignmentGuideAxis,
  threshold: number
): number | null {
  const mStart = getAxisStart(movingRect, axis);
  const mEnd = getAxisEnd(movingRect, axis);
  const mCenter = getAxisCenter(movingRect, axis);

  let bestDelta: number | null = null;
  let bestAbs = threshold + 1e-9;

  const tryCandidate = (delta: number) => {
    const abs = Math.abs(delta);
    if (abs <= threshold && abs < bestAbs) {
      bestAbs = abs;
      bestDelta = delta;
    }
  };

  for (const t of targets) {
    const tStart = getAxisStart(t, axis);
    const tEnd = getAxisEnd(t, axis);
    const tCenter = getAxisCenter(t, axis);

    tryCandidate(tStart - mStart);
    tryCandidate(tEnd - mStart);
    tryCandidate(tEnd - mEnd);
    tryCandidate(tStart - mEnd);
    tryCandidate(tCenter - mCenter);
  }

  return bestDelta;
}

function findImmediateLeftNeighbor(
  rect: Rect,
  candidates: Rect[],
  axis: AlignmentGuideAxis,
  tolerance: number
): Rect | null {
  const rStart = getAxisStart(rect, axis);
  let best: Rect | null = null;
  let bestEnd = -Infinity;
  for (const t of candidates) {
    if (t === rect) continue;
    const tEnd = getAxisEnd(t, axis);
    if (tEnd <= rStart + tolerance && tEnd > bestEnd) {
      bestEnd = tEnd;
      best = t;
    }
  }
  return best;
}

function findImmediateRightNeighbor(
  rect: Rect,
  candidates: Rect[],
  axis: AlignmentGuideAxis,
  tolerance: number
): Rect | null {
  const rEnd = getAxisEnd(rect, axis);
  let best: Rect | null = null;
  let bestStart = Infinity;
  for (const t of candidates) {
    if (t === rect) continue;
    const tStart = getAxisStart(t, axis);
    if (tStart >= rEnd - tolerance && tStart < bestStart) {
      bestStart = tStart;
      best = t;
    }
  }
  return best;
}

function findImmediateChainPrev(
  anchor: Rect,
  movingRect: Rect,
  allTargets: Rect[],
  axis: AlignmentGuideAxis
): Rect | null {
  const anchorStart = getAxisStart(anchor, axis);
  let best: Rect | null = null;
  let bestEnd = -Infinity;
  for (const t of allTargets) {
    if (t === anchor) continue;
    if (!overlapsOnCrossAxis(t, anchor, axis) && !overlapsOnCrossAxis(t, movingRect, axis)) {
      continue;
    }
    const tEnd = getAxisEnd(t, axis);
    if (tEnd < anchorStart - 1 && tEnd > bestEnd) {
      bestEnd = tEnd;
      best = t;
    }
  }
  return best;
}

function findImmediateChainNext(
  anchor: Rect,
  movingRect: Rect,
  allTargets: Rect[],
  axis: AlignmentGuideAxis
): Rect | null {
  const anchorEnd = getAxisEnd(anchor, axis);
  let best: Rect | null = null;
  let bestStart = Infinity;
  for (const t of allTargets) {
    if (t === anchor) continue;
    if (!overlapsOnCrossAxis(t, anchor, axis) && !overlapsOnCrossAxis(t, movingRect, axis)) {
      continue;
    }
    const tStart = getAxisStart(t, axis);
    if (tStart > anchorEnd + 1 && tStart < bestStart) {
      bestStart = tStart;
      best = t;
    }
  }
  return best;
}

function findBestSpacingDeltaForAxis(
  movingRect: Rect,
  targets: Rect[],
  axis: AlignmentGuideAxis,
  threshold: number
): number | null {
  const rowTargets = targets.filter((t) => overlapsOnCrossAxis(t, movingRect, axis));
  if (rowTargets.length < 2 && targets.length < 2) return null;

  const movingStart = getAxisStart(movingRect, axis);
  const movingSize = getAxisSize(movingRect, axis);

  let bestDelta: number | null = null;
  let bestAbs = threshold + 1e-9;

  const tryCandidate = (delta: number) => {
    const abs = Math.abs(delta);
    if (abs <= threshold && abs < bestAbs) {
      bestAbs = abs;
      bestDelta = delta;
    }
  };

  const leftNeighbor = findImmediateLeftNeighbor(movingRect, rowTargets, axis, threshold);
  const rightNeighbor = findImmediateRightNeighbor(movingRect, rowTargets, axis, threshold);

  // Case 1: movingRect centered evenly between leftNeighbor and rightNeighbor
  if (leftNeighbor && rightNeighbor && leftNeighbor !== rightNeighbor) {
    const leftEnd = getAxisEnd(leftNeighbor, axis);
    const rightStart = getAxisStart(rightNeighbor, axis);
    const available = rightStart - leftEnd - movingSize;
    if (available >= MIN_SPACING_GAP * 2) {
      const gap = available / 2;
      tryCandidate(leftEnd + gap - movingStart);
    }
  }

  // Case 2: movingRect placed to the right of an existing pair [A, B]
  if (leftNeighbor) {
    const prev = findImmediateChainPrev(leftNeighbor, movingRect, targets, axis);
    if (prev) {
      const gap = getAxisStart(leftNeighbor, axis) - getAxisEnd(prev, axis);
      if (gap >= MIN_SPACING_GAP) {
        tryCandidate(getAxisEnd(leftNeighbor, axis) + gap - movingStart);
      }
    }
  }

  // Case 3: movingRect placed to the left of an existing pair [B, C]
  if (rightNeighbor) {
    const next = findImmediateChainNext(rightNeighbor, movingRect, targets, axis);
    if (next) {
      const gap = getAxisStart(next, axis) - getAxisEnd(rightNeighbor, axis);
      if (gap >= MIN_SPACING_GAP) {
        tryCandidate(getAxisStart(rightNeighbor, axis) - gap - movingSize - movingStart);
      }
    }
  }

  return bestDelta;
}

function deduplicatePoints(points: Point[]): Point[] {
  const result: Point[] = [];
  for (const pt of points) {
    if (!result.some((p) => Math.abs(p.x - pt.x) < 0.5 && Math.abs(p.y - pt.y) < 0.5)) {
      result.push(pt);
    }
  }
  return result;
}

function collectAlignmentGuidesForAxis(
  snappedRect: Rect,
  targets: Rect[],
  axis: AlignmentGuideAxis,
  allowedKinds: AlignmentAnchorKind[]
): AlignmentGuide[] {
  const cross = getCrossAxis(axis);
  const anchors: { kind: AlignmentAnchorKind; pos: number }[] = [];

  if (allowedKinds.includes('start')) {
    anchors.push({ kind: 'start', pos: getAxisStart(snappedRect, axis) });
  }
  if (allowedKinds.includes('center')) {
    anchors.push({ kind: 'center', pos: getAxisCenter(snappedRect, axis) });
  }
  if (allowedKinds.includes('end')) {
    anchors.push({ kind: 'end', pos: getAxisEnd(snappedRect, axis) });
  }

  interface Bucket {
    position: number;
    kind: AlignmentAnchorKind;
    from: number;
    to: number;
    points: Point[];
  }

  const buckets: Bucket[] = [];

  const addRectToBucket = (bucket: Bucket, rect: Rect, anchorKind: AlignmentAnchorKind) => {
    const cStart = getAxisStart(rect, cross);
    const cEnd = getAxisEnd(rect, cross);
    const cMid = getAxisCenter(rect, cross);
    if (cStart < bucket.from) bucket.from = cStart;
    if (cEnd > bucket.to) bucket.to = cEnd;

    if (anchorKind === 'center') {
      bucket.points.push(
        axis === 'x' ? { x: bucket.position, y: cMid } : { x: cMid, y: bucket.position }
      );
    } else {
      bucket.points.push(
        axis === 'x' ? { x: bucket.position, y: cStart } : { x: cStart, y: bucket.position },
        axis === 'x' ? { x: bucket.position, y: cEnd } : { x: cEnd, y: bucket.position }
      );
    }
  };

  for (const anchor of anchors) {
    const matched: { rect: Rect; targetKind: AlignmentAnchorKind }[] = [];
    for (const t of targets) {
      const tStart = getAxisStart(t, axis);
      const tEnd = getAxisEnd(t, axis);
      const tCenter = getAxisCenter(t, axis);

      if (anchor.kind === 'center') {
        if (Math.abs(tCenter - anchor.pos) <= MATCH_EPSILON) {
          matched.push({ rect: t, targetKind: 'center' });
        }
      } else {
        if (Math.abs(tStart - anchor.pos) <= MATCH_EPSILON) {
          matched.push({ rect: t, targetKind: 'start' });
        } else if (Math.abs(tEnd - anchor.pos) <= MATCH_EPSILON) {
          matched.push({ rect: t, targetKind: 'end' });
        }
      }
    }

    if (matched.length === 0) continue;

    let bucket = buckets.find((b) => Math.abs(b.position - anchor.pos) <= 0.5);
    if (!bucket) {
      bucket = {
        position: anchor.pos,
        kind: anchor.kind,
        from: getAxisStart(snappedRect, cross),
        to: getAxisEnd(snappedRect, cross),
        points: [],
      };
      buckets.push(bucket);
    }

    addRectToBucket(bucket, snappedRect, anchor.kind);
    for (const item of matched) {
      addRectToBucket(bucket, item.rect, item.targetKind);
    }
  }

  return buckets.map((b) => ({
    axis,
    position: b.position,
    from: b.from,
    to: b.to,
    kind: b.kind,
    points: deduplicatePoints(b.points),
  }));
}

function makeSpacingSegment(
  leftRect: Rect,
  rightRect: Rect,
  axis: 'x' | 'y'
): SpacingGuideSegment {
  const from = getAxisEnd(leftRect, axis);
  const to = getAxisStart(rightRect, axis);
  return {
    from,
    to,
    crossPos: computeCrossMidpoint(leftRect, rightRect, axis),
    gap: to - from,
  };
}

function extendSpacingLeft(
  startRect: Rect,
  movingRect: Rect,
  targets: Rect[],
  axis: 'x' | 'y',
  targetGap: number,
  segments: SpacingGuideSegment[],
  visited: Set<Rect>
): void {
  let curr = startRect;
  while (true) {
    const prev = findImmediateChainPrev(curr, movingRect, targets, axis);
    if (!prev || visited.has(prev)) break;
    const gap = getAxisStart(curr, axis) - getAxisEnd(prev, axis);
    if (Math.abs(gap - targetGap) > MATCH_EPSILON) break;
    visited.add(prev);
    segments.unshift(makeSpacingSegment(prev, curr, axis));
    curr = prev;
  }
}

function extendSpacingRight(
  startRect: Rect,
  movingRect: Rect,
  targets: Rect[],
  axis: 'x' | 'y',
  targetGap: number,
  segments: SpacingGuideSegment[],
  visited: Set<Rect>
): void {
  let curr = startRect;
  while (true) {
    const next = findImmediateChainNext(curr, movingRect, targets, axis);
    if (!next || visited.has(next)) break;
    const gap = getAxisStart(next, axis) - getAxisEnd(curr, axis);
    if (Math.abs(gap - targetGap) > MATCH_EPSILON) break;
    visited.add(next);
    segments.push(makeSpacingSegment(curr, next, axis));
    curr = next;
  }
}

function collectSpacingGuidesForAxis(
  snappedRect: Rect,
  targets: Rect[],
  axis: 'x' | 'y'
): SpacingGuide[] {
  const rowTargets = targets.filter((t) => overlapsOnCrossAxis(t, snappedRect, axis));
  if (rowTargets.length === 0) return [];

  const leftNeighbor = findImmediateLeftNeighbor(snappedRect, rowTargets, axis, MATCH_EPSILON);
  const rightNeighbor = findImmediateRightNeighbor(snappedRect, rowTargets, axis, MATCH_EPSILON);

  const gapLeft = leftNeighbor
    ? getAxisStart(snappedRect, axis) - getAxisEnd(leftNeighbor, axis)
    : null;
  const gapRight = rightNeighbor
    ? getAxisStart(rightNeighbor, axis) - getAxisEnd(snappedRect, axis)
    : null;

  // Case 1: sandwiched equally between leftNeighbor and rightNeighbor
  if (
    leftNeighbor &&
    rightNeighbor &&
    leftNeighbor !== rightNeighbor &&
    gapLeft !== null &&
    gapRight !== null &&
    gapLeft >= MIN_SPACING_GAP &&
    gapRight >= MIN_SPACING_GAP &&
    Math.abs(gapLeft - gapRight) <= MATCH_EPSILON
  ) {
    const avgGap = (gapLeft + gapRight) / 2;
    const segments: SpacingGuideSegment[] = [
      makeSpacingSegment(leftNeighbor, snappedRect, axis),
      makeSpacingSegment(snappedRect, rightNeighbor, axis),
    ];
    const visited = new Set<Rect>([leftNeighbor, rightNeighbor]);
    extendSpacingLeft(leftNeighbor, snappedRect, targets, axis, avgGap, segments, visited);
    extendSpacingRight(rightNeighbor, snappedRect, targets, axis, avgGap, segments, visited);
    return [{ axis, distance: avgGap, segments }];
  }

  const guides: SpacingGuide[] = [];

  // Case 2: chain extending to the left [A, B, snappedRect]
  if (leftNeighbor && gapLeft !== null && gapLeft >= MIN_SPACING_GAP) {
    const prev = findImmediateChainPrev(leftNeighbor, snappedRect, targets, axis);
    if (prev) {
      const prevGap = getAxisStart(leftNeighbor, axis) - getAxisEnd(prev, axis);
      if (prevGap >= MIN_SPACING_GAP && Math.abs(gapLeft - prevGap) <= MATCH_EPSILON) {
        const avgGap = (gapLeft + prevGap) / 2;
        const segments: SpacingGuideSegment[] = [
          makeSpacingSegment(prev, leftNeighbor, axis),
          makeSpacingSegment(leftNeighbor, snappedRect, axis),
        ];
        const visited = new Set<Rect>([prev, leftNeighbor]);
        extendSpacingLeft(prev, snappedRect, targets, axis, avgGap, segments, visited);
        guides.push({ axis, distance: avgGap, segments });
      }
    }
  }

  // Case 3: chain extending to the right [snappedRect, B, C]
  if (rightNeighbor && gapRight !== null && gapRight >= MIN_SPACING_GAP) {
    const next = findImmediateChainNext(rightNeighbor, snappedRect, targets, axis);
    if (next) {
      const nextGap = getAxisStart(next, axis) - getAxisEnd(rightNeighbor, axis);
      if (nextGap >= MIN_SPACING_GAP && Math.abs(gapRight - nextGap) <= MATCH_EPSILON) {
        const avgGap = (gapRight + nextGap) / 2;
        const segments: SpacingGuideSegment[] = [
          makeSpacingSegment(snappedRect, rightNeighbor, axis),
          makeSpacingSegment(rightNeighbor, next, axis),
        ];
        const visited = new Set<Rect>([rightNeighbor, next]);
        extendSpacingRight(next, snappedRect, targets, axis, avgGap, segments, visited);
        guides.push({ axis, distance: avgGap, segments });
      }
    }
  }

  return guides;
}

/**
 * Computes magnetic alignment and equal-spacing snap deltas and visual guides
 * when dragging a selection rectangle.
 */
export function computeMoveSmartGuides(params: {
  movingRect: Rect;
  targets: Rect[];
  referenceRects?: Rect[];
  threshold: number;
}): MoveSmartGuidesResult {
  const { movingRect, targets, referenceRects, threshold } = params;
  const allAlignmentTargets = referenceRects?.length
    ? [...targets, ...referenceRects]
    : targets;

  const chooseAxisDelta = (axis: AlignmentGuideAxis): number => {
    const alignDelta = findBestAlignmentDeltaForAxis(
      movingRect,
      allAlignmentTargets,
      axis,
      threshold
    );
    const spacingDelta = findBestSpacingDeltaForAxis(movingRect, targets, axis, threshold);

    if (alignDelta !== null && spacingDelta !== null) {
      return Math.abs(alignDelta) <= Math.abs(spacingDelta) ? alignDelta : spacingDelta;
    }
    if (alignDelta !== null) return alignDelta;
    if (spacingDelta !== null) return spacingDelta;
    return 0;
  };

  const alignDx = findBestAlignmentDeltaForAxis(movingRect, allAlignmentTargets, 'x', threshold);
  const spaceDx = findBestSpacingDeltaForAxis(movingRect, targets, 'x', threshold);
  const alignDy = findBestAlignmentDeltaForAxis(movingRect, allAlignmentTargets, 'y', threshold);
  const spaceDy = findBestSpacingDeltaForAxis(movingRect, targets, 'y', threshold);

  const snappedX = alignDx !== null || spaceDx !== null;
  const snappedY = alignDy !== null || spaceDy !== null;
  const dx = snappedX ? chooseAxisDelta('x') : 0;
  const dy = snappedY ? chooseAxisDelta('y') : 0;

  const snappedRect: Rect = {
    x: movingRect.x + dx,
    y: movingRect.y + dy,
    width: movingRect.width,
    height: movingRect.height,
  };

  const allKinds: AlignmentAnchorKind[] = ['start', 'center', 'end'];
  const alignmentGuides: AlignmentGuide[] = [
    ...collectAlignmentGuidesForAxis(snappedRect, allAlignmentTargets, 'x', allKinds),
    ...collectAlignmentGuidesForAxis(snappedRect, allAlignmentTargets, 'y', allKinds),
  ];

  const spacingGuides: SpacingGuide[] = [
    ...collectSpacingGuidesForAxis(snappedRect, targets, 'x'),
    ...collectSpacingGuidesForAxis(snappedRect, targets, 'y'),
  ];

  return {
    dx,
    dy,
    snappedX,
    snappedY,
    alignmentGuides,
    spacingGuides,
  };
}

/**
 * Computes edge-alignment snapping and visual guides when resizing a bounding box
 * or dragging out a new box shape from an anchor corner.
 */
export function computeResizeSmartGuides(params: {
  rect: Rect;
  initialRect: Rect;
  handle: ResizeHandle;
  preserveAspectRatio: boolean;
  aspectRatio?: number;
  targets: Rect[];
  referenceRects?: Rect[];
  threshold: number;
  minSize?: number;
}): ResizeSmartGuidesResult {
  const {
    rect,
    initialRect,
    handle,
    preserveAspectRatio,
    aspectRatio,
    targets,
    referenceRects,
    threshold,
    minSize = MIN_ELEMENT_SIZE,
  } = params;

  const allTargets = referenceRects?.length ? [...targets, ...referenceRects] : targets;
  const hasW = handle.includes('w');
  const hasE = handle.includes('e');
  const hasN = handle.includes('n');
  const hasS = handle.includes('s');

  const anchorX = hasW ? initialRect.x + initialRect.width : initialRect.x;
  const anchorY = hasN ? initialRect.y + initialRect.height : initialRect.y;

  let bestXDelta: number | null = null;
  let bestXAbs = threshold + 1e-9;

  if (hasW || hasE) {
    const movingEdgeX = hasW ? rect.x : rect.x + rect.width;
    for (const t of allTargets) {
      for (const targetEdge of [t.x, t.x + t.width]) {
        const delta = targetEdge - movingEdgeX;
        const abs = Math.abs(delta);
        if (abs > threshold || abs >= bestXAbs) continue;
        const candidateWidth = hasW ? anchorX - (rect.x + delta) : rect.x + rect.width + delta - anchorX;
        if (candidateWidth < minSize) continue;
        bestXAbs = abs;
        bestXDelta = delta;
      }
    }
  }

  let bestYDelta: number | null = null;
  let bestYAbs = threshold + 1e-9;

  if (hasN || hasS) {
    const movingEdgeY = hasN ? rect.y : rect.y + rect.height;
    for (const t of allTargets) {
      for (const targetEdge of [t.y, t.y + t.height]) {
        const delta = targetEdge - movingEdgeY;
        const abs = Math.abs(delta);
        if (abs > threshold || abs >= bestYAbs) continue;
        const candidateHeight = hasN ? anchorY - (rect.y + delta) : rect.y + rect.height + delta - anchorY;
        if (candidateHeight < minSize) continue;
        bestYAbs = abs;
        bestYDelta = delta;
      }
    }
  }

  let nextRect: Rect = { ...rect };
  let snappedX = false;
  let snappedY = false;

  if (preserveAspectRatio && handle.length === 2) {
    const resolvedAspect =
      aspectRatio ?? (initialRect.height > 0 ? initialRect.width / initialRect.height : 1);
    const safeAspect = resolvedAspect > 0 ? resolvedAspect : 1;

    let useX = bestXDelta !== null;
    let useY = bestYDelta !== null;
    if (useX && useY) {
      if (bestXAbs <= bestYAbs) {
        useY = false;
      } else {
        useX = false;
      }
    }

    if (useX && bestXDelta !== null) {
      const snappedWidth = hasW
        ? anchorX - (rect.x + bestXDelta)
        : rect.x + rect.width + bestXDelta - anchorX;
      const coupledHeight = snappedWidth / safeAspect;
      if (snappedWidth >= minSize && coupledHeight >= minSize) {
        snappedX = true;
        nextRect = {
          x: hasW ? anchorX - snappedWidth : anchorX,
          y: hasN ? anchorY - coupledHeight : anchorY,
          width: snappedWidth,
          height: coupledHeight,
        };
      }
    } else if (useY && bestYDelta !== null) {
      const snappedHeight = hasN
        ? anchorY - (rect.y + bestYDelta)
        : rect.y + rect.height + bestYDelta - anchorY;
      const coupledWidth = snappedHeight * safeAspect;
      if (snappedHeight >= minSize && coupledWidth >= minSize) {
        snappedY = true;
        nextRect = {
          x: hasW ? anchorX - coupledWidth : anchorX,
          y: hasN ? anchorY - snappedHeight : anchorY,
          width: coupledWidth,
          height: snappedHeight,
        };
      }
    }
  } else {
    if (bestXDelta !== null) {
      snappedX = true;
      if (hasW) {
        const nextX = rect.x + bestXDelta;
        nextRect.x = nextX;
        nextRect.width = anchorX - nextX;
      } else if (hasE) {
        nextRect.width = rect.width + bestXDelta;
      }
    }
    if (bestYDelta !== null) {
      snappedY = true;
      if (hasN) {
        const nextY = rect.y + bestYDelta;
        nextRect.y = nextY;
        nextRect.height = anchorY - nextY;
      } else if (hasS) {
        nextRect.height = rect.height + bestYDelta;
      }
    }
  }

  const xKinds: AlignmentAnchorKind[] = [];
  if (hasW) xKinds.push('start');
  if (hasE) xKinds.push('end');

  const yKinds: AlignmentAnchorKind[] = [];
  if (hasN) yKinds.push('start');
  if (hasS) yKinds.push('end');

  const alignmentGuides: AlignmentGuide[] = [
    ...(xKinds.length > 0
      ? collectAlignmentGuidesForAxis(nextRect, allTargets, 'x', xKinds)
      : []),
    ...(yKinds.length > 0
      ? collectAlignmentGuidesForAxis(nextRect, allTargets, 'y', yKinds)
      : []),
  ];

  return {
    rect: nextRect,
    snappedX,
    snappedY,
    alignmentGuides,
    spacingGuides: [],
  };
}
