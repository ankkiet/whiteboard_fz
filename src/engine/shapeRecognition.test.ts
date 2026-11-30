import test from 'node:test';
import assert from 'node:assert/strict';
import { recognizeHandDrawnShape } from './shapeRecognition';

const baseOpts = {
  id: 'sh_1',
  color: '#1e293b',
  strokeWidth: 4,
  fillColor: 'transparent',
  zIndex: 1,
};

function sampleLoop(
  fn: (t: number) => [number, number],
  steps = 48
): [number, number, number][] {
  const pts: [number, number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const [x, y] = fn(t);
    pts.push([x, y, 0.5]);
  }
  return pts;
}

test('recognizeHandDrawnShape snaps near-straight open strokes to magnetic lines', () => {
  const pts: [number, number, number][] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    pts.push([100 + t * 200, 150 + Math.sin(t * Math.PI) * 3, 0.5]);
  }

  const res = recognizeHandDrawnShape(pts, baseOpts);
  assert.ok(res);
  assert.equal(res.kind, 'line');
  assert.equal(res.element.type, 'line');
  assert.ok(res.element.startPoint && res.element.endPoint);
  // Nearly horizontal (3px wobble at midpoint, endpoints at y=150) -> snaps cleanly to horizontal
  assert.ok(Math.abs(res.element.endPoint.y - 150) < 1e-6);
});

test('recognizeHandDrawnShape recognizes hand-drawn circles and ellipses', () => {
  const circlePts = sampleLoop((t) => {
    const a = t * Math.PI * 2;
    const r = 60 + Math.sin(a * 3) * 2.5;
    return [200 + Math.cos(a) * r, 200 + Math.sin(a) * r];
  });

  const circleRes = recognizeHandDrawnShape(circlePts, baseOpts);
  assert.ok(circleRes);
  assert.equal(circleRes.kind, 'ellipse');
  assert.ok(Math.abs(circleRes.element.width - circleRes.element.height) < 1e-6);

  const ellipsePts = sampleLoop((t) => {
    const a = t * Math.PI * 2;
    return [200 + Math.cos(a) * 110, 200 + Math.sin(a) * 55];
  });

  const ellipseRes = recognizeHandDrawnShape(ellipsePts, baseOpts);
  assert.ok(ellipseRes);
  assert.equal(ellipseRes.kind, 'ellipse');
  assert.ok(ellipseRes.element.width > ellipseRes.element.height * 1.6);
});

test('recognizeHandDrawnShape recognizes hand-drawn rectangles, diamonds, and triangles', () => {
  const interpEdges = (corners: [number, number][], perEdge = 10): [number, number, number][] => {
    const out: [number, number, number][] = [];
    for (let e = 0; e < corners.length; e++) {
      const a = corners[e];
      const b = corners[(e + 1) % corners.length];
      for (let i = 0; i < perEdge; i++) {
        const t = i / perEdge;
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 0.5]);
      }
    }
    out.push([corners[0][0], corners[0][1], 0.5]);
    return out;
  };

  const rectPts = interpEdges([
    [100, 100],
    [280, 102],
    [278, 198],
    [102, 200],
  ]);
  const rectRes = recognizeHandDrawnShape(rectPts, baseOpts);
  assert.ok(rectRes);
  assert.equal(rectRes.kind, 'rectangle');

  const diamondPts = interpEdges([
    [200, 80],
    [290, 170],
    [200, 260],
    [110, 170],
  ]);
  const diamondRes = recognizeHandDrawnShape(diamondPts, baseOpts);
  assert.ok(diamondRes);
  assert.equal(diamondRes.kind, 'diamond');

  const trianglePts = interpEdges([
    [200, 80],
    [290, 220],
    [110, 220],
  ]);
  const triangleRes = recognizeHandDrawnShape(trianglePts, baseOpts);
  assert.ok(triangleRes);
  assert.equal(triangleRes.kind, 'triangle');
});

test('recognizeHandDrawnShape ignores ordinary curved handwriting and tiny taps', () => {
  // Tiny stroke
  const tiny = recognizeHandDrawnShape(
    [
      [10, 10, 0.5],
      [15, 14, 0.5],
    ],
    baseOpts
  );
  assert.equal(tiny, null);

  // S-shaped handwriting wave
  const wave: [number, number, number][] = [];
  for (let i = 0; i <= 30; i++) {
    const t = i / 30;
    wave.push([100 + t * 140, 150 + Math.sin(t * Math.PI * 2) * 35, 0.5]);
  }
  assert.equal(recognizeHandDrawnShape(wave, baseOpts), null);
});
