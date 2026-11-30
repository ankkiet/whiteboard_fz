import { Point, ShapeElement, StrokeLineStyle } from '../types/board';
import { magneticSnapLineEnd } from './drawingUtils';
import { distanceToSegment } from './geometry';

export interface RecognizedShapeResult {
  kind: 'line' | 'ellipse' | 'rectangle' | 'diamond' | 'triangle';
  element: ShapeElement;
}

export interface ShapeRecognitionOptions {
  id: string;
  color: string;
  strokeWidth: number;
  fillColor?: string;
  strokeStyle?: StrokeLineStyle;
  opacity?: number;
  zIndex: number;
}

function rdpSimplify(points: Point[], epsilon: number): Point[] {
  if (points.length <= 2) return points;

  const start = points[0];
  const end = points[points.length - 1];
  let maxDist = 0;
  let maxIdx = 0;

  for (let i = 1; i < points.length - 1; i++) {
    const d = distanceToSegment(points[i], start, end);
    if (d > maxDist) {
      maxDist = d;
      maxIdx = i;
    }
  }

  if (maxDist > epsilon) {
    const left = rdpSimplify(points.slice(0, maxIdx + 1), epsilon);
    const right = rdpSimplify(points.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }

  return [start, end];
}

function polygonArea(vertices: Point[]): number {
  let sum = 0;
  for (let i = 0; i < vertices.length; i++) {
    const curr = vertices[i];
    const next = vertices[(i + 1) % vertices.length];
    sum += curr.x * next.y - next.x * curr.y;
  }
  return Math.abs(sum) / 2;
}

function pruneCollinearClosedVertices(vertices: Point[], diag: number): Point[] {
  if (vertices.length <= 3) return vertices;
  const pts = [...vertices];

  // Merge closing endpoint if close to start
  if (pts.length > 3) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) < Math.max(12, diag * 0.09)) {
      pts.pop();
    }
  }

  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[(i - 1 + pts.length) % pts.length];
      const curr = pts[i];
      const next = pts[(i + 1) % pts.length];

      const segLen = Math.hypot(next.x - prev.x, next.y - prev.y);
      const dev = distanceToSegment(curr, prev, next);
      const closeToPrev = Math.hypot(curr.x - prev.x, curr.y - prev.y) < Math.max(10, diag * 0.08);

      if (closeToPrev || (segLen > 1 && dev <= Math.max(7, diag * 0.045))) {
        pts.splice(i, 1);
        changed = true;
        break;
      }
    }
  }

  return pts;
}

function simplifyClosedRing(rawPoints: Point[], cx: number, cy: number, diag: number): Point[] {
  if (rawPoints.length < 4) return rawPoints;

  // Rotate polyline to start at the point farthest from the centroid so we never split mid-edge
  let maxR = -1;
  let startIdx = 0;
  for (let i = 0; i < rawPoints.length; i++) {
    const r = Math.hypot(rawPoints[i].x - cx, rawPoints[i].y - cy);
    if (r > maxR) {
      maxR = r;
      startIdx = i;
    }
  }

  const rotated = [...rawPoints.slice(startIdx), ...rawPoints.slice(0, startIdx), rawPoints[startIdx]];
  const epsilon = Math.max(8, diag * 0.06);
  const simplified = rdpSimplify(rotated, epsilon);
  return pruneCollinearClosedVertices(simplified, diag);
}

/**
 * Analyzes a completed or held freehand stroke to recognize crisp geometric shapes:
 * straight line, circle/ellipse, rectangle/square, diamond, or triangle.
 * Returns null for ordinary cursive/handwriting strokes so handwriting stays untouched.
 */
export function recognizeHandDrawnShape(
  points: [number, number, number][],
  options: ShapeRecognitionOptions
): RecognizedShapeResult | null {
  if (points.length < 2) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let polyLen = 0;

  for (let i = 0; i < points.length; i++) {
    const [px, py] = points[i];
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
    if (i > 0) {
      polyLen += Math.hypot(px - points[i - 1][0], py - points[i - 1][1]);
    }
  }

  const w = maxX - minX;
  const h = maxY - minY;
  const diag = Math.hypot(w, h);
  if (polyLen < 24 || diag < 22) return null;

  const first = { x: points[0][0], y: points[0][1] };
  const last = { x: points[points.length - 1][0], y: points[points.length - 1][1] };
  const endDist = Math.hypot(last.x - first.x, last.y - first.y);

  // 1. Straight line check (open stroke with low deviation from chord)
  if (endDist >= 24 && polyLen / endDist <= 1.12) {
    let maxDev = 0;
    for (let i = 1; i < points.length - 1; i++) {
      const dev = distanceToSegment({ x: points[i][0], y: points[i][1] }, first, last);
      if (dev > maxDev) maxDev = dev;
    }
    if (maxDev <= Math.max(9, endDist * 0.06)) {
      const snapped = magneticSnapLineEnd(first, last, 6);
      const end = snapped.point;
      return {
        kind: 'line',
        element: {
          id: options.id,
          type: 'line',
          x: Math.min(first.x, end.x),
          y: Math.min(first.y, end.y),
          width: Math.abs(end.x - first.x),
          height: Math.abs(end.y - first.y),
          startPoint: first,
          endPoint: end,
          color: options.color,
          strokeWidth: options.strokeWidth,
          strokeStyle: options.strokeStyle ?? 'solid',
          opacity: options.opacity,
          zIndex: options.zIndex,
        },
      };
    }
  }

  // 2. Closed shape check
  const isClosed = endDist <= Math.max(28, diag * 0.3);
  if (!isClosed || w < 20 || h < 20 || polyLen < 55) {
    return null;
  }

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const plainPoints: Point[] = points.map(([x, y]) => ({ x, y }));

  // Check angular sweep around center (ensures a full loop across quadrants)
  const sectors = new Set<number>();
  for (const pt of plainPoints) {
    const ang = Math.atan2(pt.y - cy, pt.x - cx);
    const sector = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 8) % 8;
    sectors.add(sector);
  }
  if (sectors.size < 6) {
    return null;
  }

  // Evaluate simplified polygon vertices first so squares/diamonds don't get mistaken for ellipses
  const vertices = simplifyClosedRing(plainPoints, cx, cy, diag);
  const bboxArea = w * h;

  if (vertices.length === 3) {
    const area = polygonArea(vertices);
    if (area >= bboxArea * 0.22) {
      return {
        kind: 'triangle',
        element: {
          id: options.id,
          type: 'triangle',
          x: minX,
          y: minY,
          width: w,
          height: h,
          color: options.color,
          fillColor: options.fillColor ?? 'transparent',
          strokeWidth: options.strokeWidth,
          strokeStyle: options.strokeStyle ?? 'solid',
          opacity: options.opacity,
          zIndex: options.zIndex,
        },
      };
    }
  }

  if (vertices.length === 4) {
    const area = polygonArea(vertices);
    if (area >= bboxArea * 0.3) {
      const corners: Point[] = [
        { x: minX, y: minY },
        { x: maxX, y: minY },
        { x: maxX, y: maxY },
        { x: minX, y: maxY },
      ];
      const midpoints: Point[] = [
        { x: cx, y: minY },
        { x: maxX, y: cy },
        { x: cx, y: maxY },
        { x: minX, y: cy },
      ];

      const avgNormDist = (targets: Point[]) => {
        let total = 0;
        for (const v of vertices) {
          let best = Infinity;
          for (const t of targets) {
            const d = Math.hypot((v.x - t.x) / w, (v.y - t.y) / h);
            if (d < best) best = d;
          }
          total += best;
        }
        return total / vertices.length;
      };

      const cornerErr = avgNormDist(corners);
      const diamondErr = avgNormDist(midpoints);

      const isSquareLike = Math.abs(w - h) / Math.max(w, h) < 0.14;
      const side = (w + h) / 2;
      const outX = isSquareLike ? cx - side / 2 : minX;
      const outY = isSquareLike ? cy - side / 2 : minY;
      const outW = isSquareLike ? side : w;
      const outH = isSquareLike ? side : h;

      if (diamondErr < cornerErr && diamondErr < 0.22) {
        return {
          kind: 'diamond',
          element: {
            id: options.id,
            type: 'diamond',
            x: outX,
            y: outY,
            width: outW,
            height: outH,
            color: options.color,
            fillColor: options.fillColor ?? 'transparent',
            strokeWidth: options.strokeWidth,
            strokeStyle: options.strokeStyle ?? 'solid',
            opacity: options.opacity,
            zIndex: options.zIndex,
          },
        };
      }

      if (cornerErr < 0.23) {
        return {
          kind: 'rectangle',
          element: {
            id: options.id,
            type: 'rectangle',
            x: outX,
            y: outY,
            width: outW,
            height: outH,
            color: options.color,
            fillColor: options.fillColor ?? 'transparent',
            strokeWidth: options.strokeWidth,
            strokeStyle: options.strokeStyle ?? 'solid',
            opacity: options.opacity,
            zIndex: options.zIndex,
          },
        };
      }
    }
  }

  // Evaluate ellipse / circle fit
  const rx = w / 2;
  const ry = h / 2;
  let sqSum = 0;
  for (const pt of plainPoints) {
    const rNorm = Math.hypot((pt.x - cx) / rx, (pt.y - cy) / ry);
    const diff = rNorm - 1;
    sqSum += diff * diff;
  }
  const rmsErr = Math.sqrt(sqSum / plainPoints.length);

  if (rmsErr < 0.175) {
    const isCircle = Math.abs(w - h) / Math.max(w, h) < 0.16;
    const diameter = (w + h) / 2;
    return {
      kind: 'ellipse',
      element: {
        id: options.id,
        type: 'ellipse',
        x: isCircle ? cx - diameter / 2 : minX,
        y: isCircle ? cy - diameter / 2 : minY,
        width: isCircle ? diameter : w,
        height: isCircle ? diameter : h,
        color: options.color,
        fillColor: options.fillColor ?? 'transparent',
        strokeWidth: options.strokeWidth,
        strokeStyle: options.strokeStyle ?? 'solid',
        opacity: options.opacity,
        zIndex: options.zIndex,
      },
    };
  }

  return null;
}
