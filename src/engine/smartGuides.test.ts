import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectSnapTargetRects,
  computeMoveSmartGuides,
  computeResizeSmartGuides,
  getNotebookPageReferenceRect,
} from './smartGuides';
import { getNotebookConfig, getNotebookMargins } from './notebookEngine';
import { Rect, ShapeElement, StrokeElement } from '../types/board';

function makeBox(id: string, x: number, y: number, width: number, height: number, groupIds?: string[]): ShapeElement {
  return {
    id,
    type: 'rectangle',
    x,
    y,
    width,
    height,
    color: '#1e293b',
    strokeWidth: 2,
    zIndex: 1,
    ...(groupIds ? { groupIds } : {}),
  };
}

test('computeMoveSmartGuides snaps edges and centers within threshold and skips outside threshold', () => {
  const target: Rect = { x: 100, y: 200, width: 120, height: 80 };

  // Left-to-left within 6px
  const leftSnap = computeMoveSmartGuides({
    movingRect: { x: 104, y: 350, width: 80, height: 60 },
    targets: [target],
    threshold: 6,
  });
  assert.equal(leftSnap.snappedX, true);
  assert.equal(leftSnap.dx, -4);
  assert.equal(leftSnap.snappedY, false);
  assert.equal(leftSnap.alignmentGuides.length, 1);
  assert.equal(leftSnap.alignmentGuides[0].axis, 'x');
  assert.equal(leftSnap.alignmentGuides[0].position, 100);

  // Left-to-right flush alignment + top-to-top simultaneously
  const flushSnap = computeMoveSmartGuides({
    movingRect: { x: 217, y: 197, width: 90, height: 50 },
    targets: [target],
    threshold: 6,
  });
  assert.equal(flushSnap.snappedX, true);
  assert.equal(flushSnap.dx, 3);
  assert.equal(flushSnap.snappedY, true);
  assert.equal(flushSnap.dy, 3);
  assert.equal(flushSnap.alignmentGuides.length, 2);

  // Center-to-center X and Y
  const centerSnap = computeMoveSmartGuides({
    movingRect: { x: 128, y: 213, width: 60, height: 50 }, // center=(158, 238) vs target center=(160, 240)
    targets: [target],
    threshold: 6,
  });
  assert.equal(centerSnap.snappedX, true);
  assert.equal(centerSnap.dx, 2);
  assert.equal(centerSnap.snappedY, true);
  assert.equal(centerSnap.dy, 2);
  assert.ok(centerSnap.alignmentGuides.some((g) => g.axis === 'x' && g.kind === 'center'));
  assert.ok(centerSnap.alignmentGuides.some((g) => g.axis === 'y' && g.kind === 'center'));

  // Outside threshold -> no snap
  const noSnap = computeMoveSmartGuides({
    movingRect: { x: 112, y: 350, width: 80, height: 60 },
    targets: [target],
    threshold: 6,
  });
  assert.equal(noSnap.snappedX, false);
  assert.equal(noSnap.snappedY, false);
  assert.equal(noSnap.dx, 0);
  assert.equal(noSnap.dy, 0);
  assert.equal(noSnap.alignmentGuides.length, 0);
});

test('computeMoveSmartGuides detects equal spacing across Cases 1, 2, 3 and multi-item chains', () => {
  const boxA: Rect = { x: 0, y: 100, width: 100, height: 80 };
  const boxB: Rect = { x: 130, y: 100, width: 100, height: 80 }; // gap A->B = 30
  const boxC: Rect = { x: 260, y: 100, width: 100, height: 80 }; // gap B->C = 30

  // Case 1: centered between A and C (gap = (260 - 100 - 100)/2 = 30 -> x = 130)
  const case1 = computeMoveSmartGuides({
    movingRect: { x: 133, y: 100, width: 100, height: 80 },
    targets: [boxA, boxC],
    threshold: 6,
  });
  assert.equal(case1.snappedX, true);
  assert.equal(case1.dx, -3);
  assert.equal(case1.spacingGuides.length, 1);
  assert.equal(case1.spacingGuides[0].axis, 'x');
  assert.equal(case1.spacingGuides[0].distance, 30);
  assert.equal(case1.spacingGuides[0].segments.length, 2);

  // Case 2: placed to the right of [A, B] -> x = 230 + 30 = 260
  const case2 = computeMoveSmartGuides({
    movingRect: { x: 256, y: 100, width: 100, height: 80 },
    targets: [boxA, boxB],
    threshold: 6,
  });
  assert.equal(case2.snappedX, true);
  assert.equal(case2.dx, 4);
  assert.equal(case2.spacingGuides.length, 1);
  assert.equal(case2.spacingGuides[0].distance, 30);
  assert.equal(case2.spacingGuides[0].segments.length, 2);

  // Case 3: placed to the left of [B, C] -> x = 130 - 30 - 100 = 0
  const case3 = computeMoveSmartGuides({
    movingRect: { x: 4, y: 100, width: 100, height: 80 },
    targets: [boxB, boxC],
    threshold: 6,
  });
  assert.equal(case3.snappedX, true);
  assert.equal(case3.dx, -4);
  assert.equal(case3.spacingGuides.length, 1);
  assert.equal(case3.spacingGuides[0].distance, 30);
  assert.equal(case3.spacingGuides[0].segments.length, 2);

  // 4-box chain [A, B, moving, D] highlighting all 3 equal gaps of 30
  const boxD: Rect = { x: 390, y: 100, width: 100, height: 80 };
  const chain4 = computeMoveSmartGuides({
    movingRect: { x: 262, y: 100, width: 100, height: 80 },
    targets: [boxA, boxB, boxD],
    threshold: 6,
  });
  assert.equal(chain4.dx, -2);
  assert.equal(chain4.spacingGuides.length, 1);
  assert.equal(chain4.spacingGuides[0].segments.length, 3);
  assert.equal(chain4.spacingGuides[0].distance, 30);

  // Vertical equal spacing
  const v1: Rect = { x: 50, y: 0, width: 100, height: 60 };
  const v2: Rect = { x: 50, y: 85, width: 100, height: 60 }; // gap = 25
  const vert = computeMoveSmartGuides({
    movingRect: { x: 50, y: 167, width: 100, height: 60 }, // target y = 145 + 25 = 170
    targets: [v1, v2],
    threshold: 6,
  });
  assert.equal(vert.snappedY, true);
  assert.equal(vert.dy, 3);
  assert.equal(vert.spacingGuides.length, 1);
  assert.equal(vert.spacingGuides[0].axis, 'y');
  assert.equal(vert.spacingGuides[0].distance, 25);

  // Non-overlapping row must NOT produce horizontal spacing guide
  const noOverlap = computeMoveSmartGuides({
    movingRect: { x: 258, y: 300, width: 100, height: 80 },
    targets: [boxA, boxB],
    threshold: 6,
  });
  assert.equal(noOverlap.spacingGuides.length, 0);
});

test('collectSnapTargetRects excludes moving IDs, collapses groups, and respects editingGroupId', () => {
  const g1a = makeBox('g1a', 10, 10, 40, 40, ['grp1']);
  const g1b = makeBox('g1b', 70, 30, 50, 60, ['grp1']);
  const solo = makeBox('solo', 200, 100, 80, 50);
  const tinyDot: StrokeElement = {
    id: 'dot',
    type: 'stroke',
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    points: [[0, 0, 0.5]],
    color: '#1e293b',
    strokeWidth: 2,
    zIndex: 1,
  };

  // Normal mode: grp1 collapsed to single rect [10..120, 10..90]
  const normalTargets = collectSnapTargetRects([g1a, g1b, solo, tinyDot], ['solo'], null);
  assert.equal(normalTargets.length, 1);
  assert.deepEqual(normalTargets[0], { x: 10, y: 10, width: 110, height: 80 });

  // Inside group isolation: moving g1a, sibling g1b appears individually
  const isolatedTargets = collectSnapTargetRects([g1a, g1b, solo], ['g1a'], 'grp1');
  assert.equal(isolatedTargets.length, 2);
  assert.ok(isolatedTargets.some((r) => r.x === 70 && r.y === 30 && r.width === 50));
  assert.ok(isolatedTargets.some((r) => r.x === 200 && r.y === 100 && r.width === 80));
});

test('computeResizeSmartGuides snaps active edges, enforces minSize, and preserves aspect ratio', () => {
  const refBox: Rect = { x: 300, y: 200, width: 100, height: 100 };

  // East handle snaps right edge to refBox.left (300)
  const eastSnap = computeResizeSmartGuides({
    rect: { x: 100, y: 50, width: 197, height: 80 }, // right = 297 -> snap to 300
    initialRect: { x: 100, y: 50, width: 120, height: 80 },
    handle: 'e',
    preserveAspectRatio: false,
    targets: [refBox],
    threshold: 6,
  });
  assert.equal(eastSnap.snappedX, true);
  assert.equal(eastSnap.rect.width, 200);
  assert.equal(eastSnap.alignmentGuides[0].position, 300);

  // Corner handle with preserveAspectRatio keeps anchor fixed and scales coupled dimension
  const cornerAspect = computeResizeSmartGuides({
    rect: { x: 100, y: 50, width: 196, height: 98 }, // 2:1 aspect -> right=296 snaps to 300 (w=200, h=100)
    initialRect: { x: 100, y: 50, width: 100, height: 50 },
    handle: 'se',
    preserveAspectRatio: true,
    targets: [refBox],
    threshold: 6,
  });
  assert.equal(cornerAspect.snappedX, true);
  assert.equal(cornerAspect.rect.x, 100);
  assert.equal(cornerAspect.rect.y, 50);
  assert.equal(cornerAspect.rect.width, 200);
  assert.equal(cornerAspect.rect.height, 100);

  // Refuses snap that would shrink below minSize
  const tooSmall = computeResizeSmartGuides({
    rect: { x: 100, y: 50, width: 25, height: 50 },
    initialRect: { x: 100, y: 50, width: 100, height: 50 },
    handle: 'e',
    preserveAspectRatio: false,
    targets: [{ x: 120, y: 50, width: 40, height: 50 }], // right=125 vs 120 -> width 20 < 24
    threshold: 6,
    minSize: 24,
  });
  assert.equal(tooSmall.snappedX, false);
  assert.equal(tooSmall.rect.width, 25);
});

test('notebook reference rect aligns to margins and center without producing spacing guides', () => {
  const config = getNotebookConfig('a4');
  const margins = getNotebookMargins(0, config);
  const refRect = getNotebookPageReferenceRect({ x: 100, y: 120, width: 80, height: 40 }, 'a4');
  assert.deepEqual(refRect, {
    x: margins.left,
    y: margins.top,
    width: margins.contentWidth,
    height: margins.contentHeight,
  });

  // Snap moving rect to page horizontal center
  const pageCenterX = margins.left + margins.contentWidth / 2;
  const res = computeMoveSmartGuides({
    movingRect: { x: pageCenterX - 40 + 3, y: 200, width: 80, height: 40 },
    targets: [],
    referenceRects: [refRect],
    threshold: 6,
  });
  assert.equal(res.snappedX, true);
  assert.equal(res.dx, -3);
  assert.equal(res.spacingGuides.length, 0);
  assert.equal(res.alignmentGuides.length, 1);
  assert.equal(res.alignmentGuides[0].kind, 'center');
});
