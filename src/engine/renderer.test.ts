import test from 'node:test';
import assert from 'node:assert/strict';
import { drawBoardElement } from './renderer';
import { ShapeElement } from '../types/board';

function createMockCanvasContext() {
  const ops: Array<{ op: string; args: unknown[] }> = [];
  const ctx = {
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    save: () => ops.push({ op: 'save', args: [] }),
    restore: () => ops.push({ op: 'restore', args: [] }),
    beginPath: () => ops.push({ op: 'beginPath', args: [] }),
    rect: (...args: number[]) => ops.push({ op: 'rect', args }),
    moveTo: (...args: number[]) => ops.push({ op: 'moveTo', args }),
    lineTo: (...args: number[]) => ops.push({ op: 'lineTo', args }),
    quadraticCurveTo: (...args: number[]) => ops.push({ op: 'quadraticCurveTo', args }),
    closePath: () => ops.push({ op: 'closePath', args: [] }),
    fill: () => ops.push({ op: 'fill', args: [] }),
    stroke: () => ops.push({ op: 'stroke', args: [ctx.lineJoin] }),
    setLineDash: (segments: number[]) => ops.push({ op: 'setLineDash', args: [segments] }),
  };

  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}

test('drawBoardElement renders rectangles with sharp 90-degree corners (no border rounding)', () => {
  const { ctx, ops } = createMockCanvasContext();
  const rectangle: ShapeElement = {
    id: 'rect-sharp',
    type: 'rectangle',
    x: 40,
    y: 60,
    width: 180,
    height: 110,
    color: '#19191b',
    fillColor: '#e0ecff',
    strokeWidth: 4,
    zIndex: 1,
  };

  drawBoardElement(ctx, rectangle, { isDarkMode: false, assets: {} });

  const rectCall = ops.find((entry) => entry.op === 'rect');
  const curveCalls = ops.filter((entry) => entry.op === 'quadraticCurveTo');
  const strokeCall = ops.find((entry) => entry.op === 'stroke');

  assert.deepEqual(rectCall?.args, [40, 60, 180, 110]);
  assert.equal(curveCalls.length, 0);
  assert.deepEqual(strokeCall?.args, ['miter']);
  assert.ok(ops.some((entry) => entry.op === 'fill'));
});
