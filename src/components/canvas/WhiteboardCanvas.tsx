import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useBoardStore } from '../../store/useBoardStore';
import {
  constrainShapeEndPoint,
  doesPolygonIntersectElement,
  doesRectIntersectElement,
  doesSegmentHitElement,
  getElementBounds,
  getSelectionRect,
  isPointInElement,
  screenToWorld,
  translateElement,
  worldToScreen,
} from '../../engine/geometry';
import {
  drawBoardElement,
  drawEraserTrail,
  drawFreehandPoints,
  drawLaserTrail,
  drawLassoPolygon,
  drawMarqueeRect,
  drawNotebookLayout,
  drawSmartGuides,
  drawWorldBackgroundPattern,
  getCanvasBackgroundColor,
} from '../../engine/renderer';
import {
  clampNotebookCamera,
  clampPointToNotebookMargins,
  computeTotalNotebookPages,
  getNotebookConfig,
} from '../../engine/notebookEngine';
import {
  buildStraightStrokePoints,
  magneticSnapLineEnd,
} from '../../engine/drawingUtils';
import { recognizeHandDrawnShape } from '../../engine/shapeRecognition';
import {
  createDynamicEraserState,
  DynamicEraserState,
  eraseElementsInArea,
  stepDynamicEraserState,
} from '../../engine/eraserUtils';
import {
  cleanupOrphanGroups,
  expandSelectionWithGroups,
  getEffectiveGroupId,
  isElementInGroup,
} from '../../engine/groupUtils';
import { subscribeImageCache } from '../../engine/imageCache';
import { snapPointToVirtualToolEdge } from '../../engine/mathCurriculum';
import {
  getStabilizerConfigForPenStyle,
  StrokeStabilizer,
} from '../../engine/strokeStabilizer';
import {
  getTabletTelemetry,
  isHighFrequencyInput,
  isStylusEraserAction,
  recordTabletPointerSample,
  shouldAcceptPenLiftPoint,
} from '../../engine/tabletInput';
import {
  collectSnapTargetRects,
  computeMoveSmartGuides,
  computeResizeSmartGuides,
  DEFAULT_SNAP_THRESHOLD_PX,
  getNotebookPageReferenceRect,
} from '../../engine/smartGuides';
import { BoardElement, LaserPoint, Point, Rect, ResizeHandle, ShapeElement, ToolType } from '../../types/board';
import { useI18n } from '../../i18n/useI18n';
import { useCanvasKeyboard } from './useCanvasKeyboard';
import { useCanvasWheel } from './useCanvasWheel';
import { useCanvasCursor } from './useCanvasCursor';
import { CanvasEmptyOverlay } from './CanvasEmptyOverlay';

interface WhiteboardCanvasProps {
  onTriggerImageUpload: () => void;
  onFilesDropped: (files: File[], worldDropPoint?: { x: number; y: number }) => void;
  onToggleFocusMode?: () => void;
}

export const WhiteboardCanvas: React.FC<WhiteboardCanvasProps> = ({
  onTriggerImageUpload,
  onFilesDropped,
  onToggleFocusMode,
}) => {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const elements = useBoardStore((s) => s.elements);
  const currentTool = useBoardStore((s) => s.currentTool);
  const color = useBoardStore((s) => s.color);
  const highlighterColor = useBoardStore((s) => s.highlighterColor);
  const fillColor = useBoardStore((s) => s.fillColor);
  const strokeWidth = useBoardStore((s) => s.strokeWidth);
  const strokeStyle = useBoardStore((s) => s.strokeStyle);
  const strokeOpacity = useBoardStore((s) => s.strokeOpacity);
  const eraserMode = useBoardStore((s) => s.eraserMode);
  const eraserSize = useBoardStore((s) => s.eraserSize);
  const camera = useBoardStore((s) => s.camera);
  const boardType = useBoardStore((s) => s.boardType);
  const boardPattern = useBoardStore((s) => s.boardPattern);
  const paperBackground = useBoardStore((s) => s.paperBackground);
  const notebookPaperSize = useBoardStore((s) => s.notebookPaperSize);
  const isDarkMode = useBoardStore((s) => s.isDarkMode);
  const selectedIds = useBoardStore((s) => s.selectedIds);
  const editingElementId = useBoardStore((s) => s.editingElementId);
  const assets = useBoardStore((s) => s.assets);
  const smartGuidesEnabled = useBoardStore((s) => s.smartGuidesEnabled);
  const activeSmartGuides = useBoardStore((s) => s.activeSmartGuides);

  const [viewportSize, setViewportSize] = useState({ width: 1280, height: 800 });
  const [isPanning, setIsPanning] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [renderTick, setRenderTick] = useState(0);

  // Ephemeral interaction refs for 60fps rendering without React state churn
  const modeRef = useRef<
    | 'idle'
    | 'pan'
    | 'draw'
    | 'shape'
    | 'eraser'
    | 'area-eraser'
    | 'drag-select'
    | 'marquee'
    | 'lasso'
    | 'laser'
  >('idle');
  const panOriginRef = useRef<Point>({ x: 0, y: 0 });
  const interactionStartWorldRef = useRef<Point>({ x: 0, y: 0 });
  const dragInitialElementsRef = useRef<Map<string, BoardElement>>(new Map());
  const dragInitialRectRef = useRef<Rect | null>(null);
  const dragSnapTargetsRef = useRef<Rect[]>([]);
  const didDragMoveRef = useRef(false);

  const activeStrokeRef = useRef<[number, number, number][]>([]);
  const strokeStabilizerRef = useRef<StrokeStabilizer>(new StrokeStabilizer());
  const drawStartPointRef = useRef<[number, number, number] | null>(null);
  const brushCursorWorldRef = useRef<Point | null>(null);
  const activeShapeRef = useRef<ShapeElement | null>(null);
  const autoSnappedShapeRef = useRef<ShapeElement | null>(null);
  const autoSnappedHighlighterLineRef = useRef(false);
  const holdToShapeTimerRef = useRef<number | null>(null);
  const holdAnchorScreenRef = useRef<Point | null>(null);
  const prevNonEyedropperToolRef = useRef<ToolType>('pen');
  const eraserTrailRef = useRef<Point[]>([]);
  const erasingIdsRef = useRef<Set<string>>(new Set());
  const eraserCursorWorldRef = useRef<Point | null>(null);
  const lastAreaEraserPosRef = useRef<Point | null>(null);
  const areaErasedDirtyRef = useRef(false);
  const dynamicEraserRef = useRef<DynamicEraserState>(createDynamicEraserState(24));
  const eraserDecayRafRef = useRef<number | null>(null);
  const marqueeRef = useRef<Rect | null>(null);
  const lassoPointsRef = useRef<Point[]>([]);

  // Laser animation state
  const laserPointsRef = useRef<LaserPoint[]>([]);
  const laserStrokeIdRef = useRef(0);
  const laserRafRef = useRef<number | null>(null);
  const rafIdRef = useRef<number | null>(null);

  // Offscreen static layer cache during active stroke drawing (eliminates O(N) redraw lag)
  const staticLayerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticLayerValidRef = useRef(false);

  // Palm rejection & pointer lock refs (prevents jumping or zooming while writing)
  const activePointerIdRef = useRef<number | null>(null);
  const activePointerTypeRef = useRef<string | null>(null);
  const lastPenActiveTimeRef = useRef<number>(0);
  const stylusEraserOverrideRef = useRef<boolean>(false);
  const predictedPointsRef = useRef<[number, number, number][]>([]);
  const lastRawUpdateTimeRef = useRef<number>(0);
  const lastDrawSampleTimestampRef = useRef<number>(0);

  const isInteractionIdle = useCallback(() => modeRef.current === 'idle', []);
  const isPanningMode = useCallback(() => modeRef.current === 'pan', []);

  const resolveCustomScreenPos = useCallback((clientX: number, clientY: number): Point | undefined => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const store = useBoardStore.getState();
    const hasVirtualEdge =
      store.currentTool === 'pen' &&
      (store.virtualTools.ruler.active || store.virtualTools.setSquare.active);
    if (!hasVirtualEdge) return undefined;

    const rect = canvas.getBoundingClientRect();
    const worldPos = screenToWorld(clientX, clientY, store.camera, rect);
    const snapThresh = 16 / store.camera.zoom;
    const snapped = snapPointToVirtualToolEdge(worldPos, store.virtualTools, snapThresh);
    if (!snapped.snapped) return undefined;
    return worldToScreen(snapped.point.x, snapped.point.y, store.camera, rect);
  }, []);

  // Modular hooks: keyboard shortcuts, smooth wheel zoom/scroll, hardware cursor ring
  const { spacePressed } = useCanvasKeyboard({
    viewportSize,
    onTriggerImageUpload,
    onToggleFocusMode,
  });

  useCanvasWheel({ canvasRef, isInteractionIdle });

  const {
    cursorOverlayRef,
    cursorCircleRef,
    cursorDotRef,
    updateCursorOverlayPos,
    hideCursorOverlay,
    setCursorDrawingState,
  } = useCanvasCursor({
    canvasRef,
    isPanningMode,
    isPanning,
    spacePressed,
    resolveCustomScreenPos,
  });

  const syncIdleCursorOverlay = useCallback(
    (clientX: number, clientY: number) => {
      updateCursorOverlayPos(clientX, clientY, resolveCustomScreenPos(clientX, clientY));
    },
    [resolveCustomScreenPos, updateCursorOverlayPos]
  );

  // Trigger redraw when cached images finish decoding
  useEffect(() => {
    return subscribeImageCache(() => {
      setRenderTick((t) => t + 1);
    });
  }, []);

  // Track container dimensions accurately via ResizeObserver
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateSize = () => {
      setViewportSize({
        width: container.clientWidth || window.innerWidth,
        height: container.clientHeight || window.innerHeight,
      });
    };
    updateSize();

    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // Keep notebook page centered and clamped when viewport or paper size changes
  useEffect(() => {
    if (boardType === 'notebook') {
      const config = getNotebookConfig(notebookPaperSize);
      const totalPages = computeTotalNotebookPages(elements, camera, viewportSize.height, config);
      useBoardStore.getState().setCamera((prev) => clampNotebookCamera(prev, viewportSize, config, totalPages));
    }
  }, [viewportSize, boardType, notebookPaperSize]);

  const renderStaticScene = useCallback(
    (
      targetCtx: CanvasRenderingContext2D,
      state: ReturnType<typeof useBoardStore.getState>,
      dpr: number,
      width: number,
      height: number
    ) => {
      targetCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      targetCtx.fillStyle = getCanvasBackgroundColor(
        state.isDarkMode,
        state.boardType,
        state.paperBackground
      );
      targetCtx.fillRect(0, 0, width, height);

      targetCtx.save();
      targetCtx.translate(state.camera.x, state.camera.y);
      targetCtx.scale(state.camera.zoom, state.camera.zoom);

      if (state.boardType === 'notebook') {
        drawNotebookLayout(
          targetCtx,
          state.camera,
          width,
          height,
          state.isDarkMode,
          state.elements,
          state.notebookPaperSize,
          state.title,
          state.boardPattern,
          state.paperBackground
        );
      } else {
        drawWorldBackgroundPattern(
          targetCtx,
          state.camera,
          width,
          height,
          state.boardPattern,
          state.isDarkMode
        );
      }

      const sorted = [...state.elements].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));
      const erasingIds = erasingIdsRef.current;

      const zoom = Math.max(state.camera.zoom, 0.05);
      const cullMargin = 96 / zoom;
      const viewMinX = -state.camera.x / zoom - cullMargin;
      const viewMinY = -state.camera.y / zoom - cullMargin;
      const viewMaxX = (-state.camera.x + width) / zoom + cullMargin;
      const viewMaxY = (-state.camera.y + height) / zoom + cullMargin;
      const displayScale = zoom * dpr;
      const lowQualityImages = modeRef.current !== 'idle' || zoom < 0.65;

      for (const el of sorted) {
        const b = getElementBounds(el);
        if (b.maxX < viewMinX || b.minX > viewMaxX || b.maxY < viewMinY || b.minY > viewMaxY) {
          continue;
        }
        drawBoardElement(targetCtx, el, {
          isDarkMode: state.isDarkMode,
          assets: state.assets,
          dimmed: erasingIds.has(el.id),
          editingId: state.editingElementId,
          displayScale,
          lowQualityImages,
        });
      }

      targetCtx.restore();
    },
    []
  );

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false }) || canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const { width, height } = viewportSize;
    const targetW = Math.max(1, Math.round(width * dpr));
    const targetH = Math.max(1, Math.round(height * dpr));

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      staticLayerValidRef.current = false;
    }

    const state = useBoardStore.getState();

    if (modeRef.current === 'draw' && typeof document !== 'undefined') {
      if (!staticLayerCanvasRef.current) {
        staticLayerCanvasRef.current = document.createElement('canvas');
      }
      const staticCanvas = staticLayerCanvasRef.current;
      if (staticCanvas.width !== targetW || staticCanvas.height !== targetH) {
        staticCanvas.width = targetW;
        staticCanvas.height = targetH;
        staticLayerValidRef.current = false;
      }
      if (!staticLayerValidRef.current) {
        const staticCtx =
          staticCanvas.getContext('2d', { alpha: false }) || staticCanvas.getContext('2d');
        if (staticCtx) {
          renderStaticScene(staticCtx, state, dpr, width, height);
          staticLayerValidRef.current = true;
        }
      }
      if (staticLayerValidRef.current) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(staticCanvas, 0, 0);
      } else {
        renderStaticScene(ctx, state, dpr, width, height);
      }
    } else {
      staticLayerValidRef.current = false;
      renderStaticScene(ctx, state, dpr, width, height);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();
    ctx.translate(state.camera.x, state.camera.y);
    ctx.scale(state.camera.zoom, state.camera.zoom);

    if (autoSnappedShapeRef.current) {
      drawBoardElement(ctx, autoSnappedShapeRef.current, {
        isDarkMode: state.isDarkMode,
        assets: state.assets,
      });
    } else if (
      activeStrokeRef.current.length > 0 &&
      (state.currentTool === 'pen' || state.currentTool === 'highlighter')
    ) {
      const previewPoints =
        predictedPointsRef.current.length > 0
          ? [...activeStrokeRef.current, ...predictedPointsRef.current]
          : activeStrokeRef.current;
      drawFreehandPoints(
        ctx,
        previewPoints,
        state.currentTool === 'highlighter' ? state.highlighterColor : state.color,
        state.strokeWidth,
        state.currentTool === 'highlighter',
        state.isDarkMode,
        state.currentTool === 'pen' ? state.strokeOpacity : 1,
        state.currentTool === 'pen' ? state.penStyle : undefined,
        false
      );
    }

    if (activeShapeRef.current) {
      drawBoardElement(ctx, activeShapeRef.current, {
        isDarkMode: state.isDarkMode,
        assets: state.assets,
      });
    }

    if (eraserTrailRef.current.length > 1) {
      drawEraserTrail(ctx, eraserTrailRef.current, state.camera.zoom);
    }

    if (marqueeRef.current) {
      drawMarqueeRect(ctx, marqueeRef.current, state.camera.zoom);
    }

    if (lassoPointsRef.current.length > 1) {
      drawLassoPolygon(ctx, lassoPointsRef.current, state.camera.zoom);
    }

    if (laserPointsRef.current.length > 0) {
      drawLaserTrail(ctx, laserPointsRef.current, Date.now(), state.camera.zoom);
    }

    if (state.activeSmartGuides) {
      drawSmartGuides(ctx, state.activeSmartGuides, state.camera.zoom, state.isDarkMode);
    }

    ctx.restore();
  }, [renderStaticScene, viewportSize]);

  // Remember the tool before switching to eyedropper
  useEffect(() => {
    if (currentTool !== 'eyedropper') {
      prevNonEyedropperToolRef.current = currentTool;
    }
  }, [currentTool]);

  const clearHoldToShapeTimer = useCallback(() => {
    if (holdToShapeTimerRef.current !== null) {
      window.clearTimeout(holdToShapeTimerRef.current);
      holdToShapeTimerRef.current = null;
    }
    holdAnchorScreenRef.current = null;
  }, []);

  const scheduleHoldToShapeCheck = useCallback(
    (clientX: number, clientY: number) => {
      const store = useBoardStore.getState();
      if (!store.autoShapeEnabled) return;
      if (autoSnappedShapeRef.current || autoSnappedHighlighterLineRef.current) return;

      if (holdAnchorScreenRef.current) {
        const moved = Math.hypot(
          clientX - holdAnchorScreenRef.current.x,
          clientY - holdAnchorScreenRef.current.y
        );
        if (moved < 5 && holdToShapeTimerRef.current !== null) {
          return;
        }
      }

      if (holdToShapeTimerRef.current !== null) {
        window.clearTimeout(holdToShapeTimerRef.current);
      }
      holdAnchorScreenRef.current = { x: clientX, y: clientY };

      holdToShapeTimerRef.current = window.setTimeout(() => {
        holdToShapeTimerRef.current = null;
        if (modeRef.current !== 'draw') return;
        const latest = useBoardStore.getState();
        if (!latest.autoShapeEnabled) return;
        const pts = activeStrokeRef.current;
        if (pts.length < 4) return;

        const maxZ = latest.elements.reduce((max, el) => Math.max(max, el.zIndex || 0), 0);
        const recognized = recognizeHandDrawnShape(pts, {
          id: `el_${Math.random().toString(36).slice(2, 10)}`,
          color: latest.currentTool === 'highlighter' ? latest.highlighterColor : latest.color,
          strokeWidth: latest.strokeWidth,
          fillColor: latest.fillColor,
          strokeStyle: latest.strokeStyle,
          opacity: latest.currentTool === 'pen' && latest.strokeOpacity < 1 ? latest.strokeOpacity : undefined,
          zIndex: maxZ + 1,
        });
        if (!recognized) return;

        if (latest.currentTool === 'highlighter') {
          if (recognized.kind === 'line' && recognized.element.startPoint && recognized.element.endPoint) {
            activeStrokeRef.current = buildStraightStrokePoints(
              [recognized.element.startPoint.x, recognized.element.startPoint.y, 0.5],
              [recognized.element.endPoint.x, recognized.element.endPoint.y, 0.5],
              Math.max(3, 6 / latest.camera.zoom)
            );
            autoSnappedHighlighterLineRef.current = true;
            drawFrame();
          }
          return;
        }

        if (latest.currentTool === 'pen') {
          autoSnappedShapeRef.current = recognized.element;
          drawFrame();
        }
      }, 420);
    },
    [drawFrame]
  );

  // Redraw whenever reactive state changes
  useEffect(() => {
    staticLayerValidRef.current = false;
    drawFrame();
  }, [
    drawFrame,
    elements,
    camera,
    boardPattern,
    boardType,
    paperBackground,
    notebookPaperSize,
    isDarkMode,
    selectedIds,
    editingElementId,
    assets,
    color,
    highlighterColor,
    fillColor,
    strokeWidth,
    strokeStyle,
    strokeOpacity,
    currentTool,
    eraserMode,
    eraserSize,
    activeSmartGuides,
    renderTick,
  ]);

  const requestRedraw = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      drawFrame();
    });
  }, [drawFrame]);

  const ingestDrawSamples = useCallback(
    (nativeEvent: PointerEvent, isRawUpdate: boolean) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      if (modeRef.current !== 'draw') return;
      if (activePointerIdRef.current !== null && nativeEvent.pointerId !== activePointerIdRef.current) {
        return;
      }
      if (autoSnappedShapeRef.current || nativeEvent.shiftKey) return;

      const now = performance.now();
      if (isRawUpdate) {
        lastRawUpdateTimeRef.current = now;
      }

      const store = useBoardStore.getState();
      const rect = canvas.getBoundingClientRect();
      const isNotebook = store.boardType === 'notebook';
      const notebookConfig = isNotebook ? getNotebookConfig(store.notebookPaperSize) : null;
      const hasVirtualEdge =
        store.currentTool === 'pen' &&
        (store.virtualTools.ruler.active || store.virtualTools.setSquare.active);
      const snapThresh = 16 / store.camera.zoom;

      strokeStabilizerRef.current.updateConfig({
        bypassSpatial: hasVirtualEdge || store.stabilizerLevel === 'off',
      });

      const pts = activeStrokeRef.current;
      const minStep = 0.75 / store.camera.zoom;
      let added = false;

      if (isRawUpdate || now - lastRawUpdateTimeRef.current >= 80) {
        const coalesced = nativeEvent.getCoalescedEvents?.();
        const samples = coalesced && coalesced.length > 0 ? coalesced : [nativeEvent];

        for (const sample of samples) {
          const sampleTs = sample.timeStamp || performance.now();
          if (sampleTs < lastDrawSampleTimestampRef.current) continue;
          lastDrawSampleTimestampRef.current = sampleTs;

          recordTabletPointerSample({
            pointerType: sample.pointerType,
            pressure: sample.pointerType === 'pen' ? sample.pressure : 0.5,
            tiltX: sample.tiltX,
            tiltY: sample.tiltY,
            timestampMs: sampleTs,
          });

          const rawWorld = screenToWorld(sample.clientX, sample.clientY, store.camera, rect);
          let sampleWorld = hasVirtualEdge
            ? snapPointToVirtualToolEdge(rawWorld, store.virtualTools, snapThresh).point
            : rawWorld;
          if (!Number.isFinite(sampleWorld.x) || !Number.isFinite(sampleWorld.y)) continue;
          if (notebookConfig) {
            sampleWorld = clampPointToNotebookMargins(sampleWorld, notebookConfig);
          }
          const stabilized = strokeStabilizerRef.current.process({
            x: sampleWorld.x,
            y: sampleWorld.y,
            pressure: sample.pointerType === 'pen' ? sample.pressure : 0.5,
            pointerType: sample.pointerType,
            timestampMs: sampleTs,
            zoom: store.camera.zoom,
          });
          const last = pts[pts.length - 1];
          if (!last || Math.hypot(stabilized[0] - last[0], stabilized[1] - last[1]) >= minStep) {
            pts.push(stabilized);
            brushCursorWorldRef.current = { x: stabilized[0], y: stabilized[1] };
            added = true;
          }
        }
      }

      if (!hasVirtualEdge && store.currentTool === 'pen' && pts.length >= 2) {
        const predEvents = (
          nativeEvent as PointerEvent & { getPredictedEvents?: () => PointerEvent[] }
        ).getPredictedEvents?.();
        if (predEvents && predEvents.length > 0) {
          const nextPredicted: [number, number, number][] = [];
          let anchor = pts[pts.length - 1];
          const maxPredCount = Math.min(2, predEvents.length);
          for (let i = 0; i < maxPredCount; i++) {
            const pred = predEvents[i];
            let predWorld = screenToWorld(pred.clientX, pred.clientY, store.camera, rect);
            if (!Number.isFinite(predWorld.x) || !Number.isFinite(predWorld.y)) break;
            if (notebookConfig) {
              predWorld = clampPointToNotebookMargins(predWorld, notebookConfig);
            }
            const distScreen = Math.hypot(predWorld.x - anchor[0], predWorld.y - anchor[1]) * store.camera.zoom;
            const maxStepScreen = i === 0 ? 32 : 20;
            if (distScreen <= 0.5 || distScreen > maxStepScreen) break;
            const pt: [number, number, number] = [predWorld.x, predWorld.y, anchor[2]];
            nextPredicted.push(pt);
            anchor = pt;
          }
          predictedPointsRef.current = nextPredicted;
        } else {
          predictedPointsRef.current = [];
        }
      } else {
        predictedPointsRef.current = [];
      }

      if (added || (!isRawUpdate && predictedPointsRef.current.length > 0)) {
        requestRedraw();
      }
    },
    [requestRedraw]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onRawUpdate = (ev: Event) => {
      const pe = ev as PointerEvent;
      if (modeRef.current === 'draw' && pe.pointerId === activePointerIdRef.current) {
        ingestDrawSamples(pe, true);
      }
    };
    canvas.addEventListener('pointerrawupdate', onRawUpdate);
    return () => {
      canvas.removeEventListener('pointerrawupdate', onRawUpdate);
    };
  }, [ingestDrawSamples]);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  const ensureLaserLoop = useCallback(() => {
    if (laserRafRef.current !== null) return;
    const step = () => {
      const now = Date.now();
      laserPointsRef.current = laserPointsRef.current.filter((p) => now - p.timestamp < 1500);
      drawFrame();
      if (laserPointsRef.current.length > 0) {
        laserRafRef.current = requestAnimationFrame(step);
      } else {
        laserRafRef.current = null;
      }
    };
    laserRafRef.current = requestAnimationFrame(step);
  }, [drawFrame]);

  const ensureEraserDecayLoop = useCallback(() => {
    if (eraserDecayRafRef.current !== null) return;
    const step = () => {
      if (modeRef.current !== 'area-eraser') {
        eraserDecayRafRef.current = null;
        return;
      }
      const store = useBoardStore.getState();
      const dyn = dynamicEraserRef.current;
      if (dyn.lastScreenPos && (dyn.energy > 0.01 || dyn.currentSize > store.eraserSize + 0.5)) {
        const now = performance.now();
        if (now - dyn.lastTimestamp >= 65) {
          dynamicEraserRef.current = stepDynamicEraserState(
            dyn,
            dyn.lastScreenPos,
            now,
            store.eraserSize
          );
          if (canvasRef.current) {
            canvasRef.current.setAttribute(
              'data-eraser-active-size',
              String(Math.round(dynamicEraserRef.current.currentSize))
            );
          }
          drawFrame();
        }
        eraserDecayRafRef.current = requestAnimationFrame(step);
      } else {
        eraserDecayRafRef.current = null;
      }
    };
    eraserDecayRafRef.current = requestAnimationFrame(step);
  }, [drawFrame]);

  useEffect(() => {
    return () => {
      if (laserRafRef.current !== null) {
        cancelAnimationFrame(laserRafRef.current);
      }
      if (eraserDecayRafRef.current !== null) {
        cancelAnimationFrame(eraserDecayRafRef.current);
      }
      if (holdToShapeTimerRef.current !== null) {
        window.clearTimeout(holdToShapeTimerRef.current);
      }
      if (useBoardStore.getState().activeSmartGuides) {
        useBoardStore.getState().setActiveSmartGuides(null);
      }
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const store = useBoardStore.getState();

    // Smart palm rejection:
    // 1. If a stylus lands shortly after an accidental palm touch started a tiny stroke, hand over to pen.
    if (e.pointerType === 'pen') {
      lastPenActiveTimeRef.current = Date.now();
      if (
        activePointerIdRef.current !== null &&
        activePointerIdRef.current !== e.pointerId &&
        activePointerTypeRef.current === 'touch' &&
        modeRef.current === 'draw' &&
        activeStrokeRef.current.length <= 8
      ) {
        if (canvas.hasPointerCapture(activePointerIdRef.current)) {
          canvas.releasePointerCapture(activePointerIdRef.current);
        }
        activeStrokeRef.current = [];
        drawStartPointRef.current = null;
        strokeStabilizerRef.current.reset();
        modeRef.current = 'idle';
        activePointerIdRef.current = null;
        activePointerTypeRef.current = null;
      }
    }

    // 2. Multi-touch isolation
    if (activePointerIdRef.current !== null && activePointerIdRef.current !== e.pointerId) {
      return;
    }

    // 3. Reject palm/touch within 550ms of stylus activity (hover continuously refreshes this)
    if (e.pointerType === 'touch' && Date.now() - lastPenActiveTimeRef.current < 550) {
      return;
    }

    activePointerIdRef.current = e.pointerId;
    activePointerTypeRef.current = e.pointerType;

    const rect = canvas.getBoundingClientRect();
    const worldPos = screenToWorld(e.clientX, e.clientY, store.camera, rect);
    const isStylusEraser = isStylusEraserAction(e);

    recordTabletPointerSample({
      pointerType: e.pointerType,
      pressure: e.pointerType === 'pen' ? e.pressure : 0.5,
      tiltX: e.tiltX,
      tiltY: e.tiltY,
      timestampMs: e.timeStamp || performance.now(),
      isHardwareEraser: isStylusEraser,
    });

    canvas.setPointerCapture(e.pointerId);

    const startEraserSession = () => {
      if (store.eraserMode === 'area') {
        modeRef.current = 'area-eraser';
        lastAreaEraserPosRef.current = worldPos;
        eraserCursorWorldRef.current = worldPos;
        areaErasedDirtyRef.current = false;
        dynamicEraserRef.current = stepDynamicEraserState(
          createDynamicEraserState(store.eraserSize),
          { x: e.clientX, y: e.clientY },
          performance.now(),
          store.eraserSize
        );
        canvas.setAttribute('data-eraser-active-size', String(Math.round(store.eraserSize)));
        const res = eraseElementsInArea(
          store.elements,
          worldPos,
          worldPos,
          dynamicEraserRef.current.currentSize / 2,
          () => `el_${Math.random().toString(36).slice(2, 10)}`
        );
        if (res.changed) {
          store.setElements(res.elements, false);
          areaErasedDirtyRef.current = true;
        }
        drawFrame();
        return;
      }

      modeRef.current = 'eraser';
      eraserTrailRef.current = [worldPos];
      erasingIdsRef.current = new Set();
      for (const el of store.elements) {
        if (el.isLocked) continue;
        if (store.eraserFilter === 'ink-only' && el.type !== 'stroke' && el.type !== 'highlighter') {
          continue;
        }
        if (isPointInElement(worldPos, el, 10 / store.camera.zoom)) {
          erasingIdsRef.current.add(el.id);
        }
      }
      drawFrame();
    };

    const isPenOnlyTouchPan =
      store.penOnlyMode &&
      e.pointerType === 'touch' &&
      (store.currentTool === 'pen' ||
        store.currentTool === 'highlighter' ||
        store.currentTool === 'eraser');

    // Right mouse button, Middle mouse button, Space+Drag, Hand tool, or Pen-only touch pan => Pan
    if (
      e.button === 2 ||
      e.button === 1 ||
      spacePressed ||
      store.currentTool === 'hand' ||
      isPenOnlyTouchPan
    ) {
      modeRef.current = 'pan';
      setIsPanning(true);
      hideCursorOverlay();
      panOriginRef.current = { x: e.clientX - store.camera.x, y: e.clientY - store.camera.y };
      return;
    }

    if (isStylusEraser) {
      stylusEraserOverrideRef.current = true;
      if (store.editingElementId) {
        store.setEditingElementId(null);
      }
      startEraserSession();
      return;
    }
    stylusEraserOverrideRef.current = false;

    if (e.button !== 0) return;

    if (store.editingElementId) {
      store.setEditingElementId(null);
    }

    if (store.currentTool === 'laser') {
      modeRef.current = 'laser';
      laserStrokeIdRef.current += 1;
      laserPointsRef.current.push({
        x: worldPos.x,
        y: worldPos.y,
        timestamp: Date.now(),
        strokeId: laserStrokeIdRef.current,
      });
      ensureLaserLoop();
      return;
    }

    if (store.currentTool === 'eyedropper') {
      e.preventDefault();
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
      activePointerIdRef.current = null;
      activePointerTypeRef.current = null;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const dpr = window.devicePixelRatio || 1;
        const px = Math.max(0, Math.min(canvas.width - 1, Math.round((e.clientX - rect.left) * dpr)));
        const py = Math.max(0, Math.min(canvas.height - 1, Math.round((e.clientY - rect.top) * dpr)));
        const data = ctx.getImageData(px, py, 1, 1).data;
        const toHex = (n: number) => n.toString(16).padStart(2, '0');
        const pickedHex = `#${toHex(data[0])}${toHex(data[1])}${toHex(data[2])}`;
        const targetTool = prevNonEyedropperToolRef.current || 'pen';
        if (targetTool === 'highlighter') {
          store.setHighlighterColor(pickedHex);
        } else {
          store.setColor(pickedHex);
        }
        store.addToast(t(`Đã hút màu ${pickedHex}`, `Picked color ${pickedHex}`), 'success');
        store.setCurrentTool(targetTool);
      }
      return;
    }

    if (store.currentTool === 'pen' || store.currentTool === 'highlighter') {
      modeRef.current = 'draw';
      staticLayerValidRef.current = false;
      autoSnappedShapeRef.current = null;
      autoSnappedHighlighterLineRef.current = false;
      predictedPointsRef.current = [];
      lastDrawSampleTimestampRef.current = e.timeStamp || performance.now();
      clearHoldToShapeTimer();
      const isHighlighter = store.currentTool === 'highlighter';
      const hasVirtualEdge =
        !isHighlighter && (store.virtualTools.ruler.active || store.virtualTools.setSquare.active);
      let snappedStart = hasVirtualEdge
        ? snapPointToVirtualToolEdge(worldPos, store.virtualTools, 16 / store.camera.zoom).point
        : worldPos;
      if (store.boardType === 'notebook') {
        snappedStart = clampPointToNotebookMargins(snappedStart, getNotebookConfig(store.notebookPaperSize));
      }
      const highFreqBoost = isHighFrequencyInput(getTabletTelemetry().estimatedHz);
      const baseConfig = getStabilizerConfigForPenStyle(
        store.penStyle,
        isHighlighter,
        store.stabilizerLevel,
        {
          highFreqBoost,
          pressureSensitivity: store.pressureSensitivity,
          pressureCalibration: store.pressureCalibration,
        }
      );
      strokeStabilizerRef.current.reset({
        ...baseConfig,
        bypassSpatial: hasVirtualEdge || Boolean(baseConfig.bypassSpatial),
      });
      const startPt = strokeStabilizerRef.current.process({
        x: snappedStart.x,
        y: snappedStart.y,
        pressure: e.pointerType === 'pen' ? e.pressure : 0.5,
        pointerType: e.pointerType,
        timestampMs: e.timeStamp || performance.now(),
        zoom: store.camera.zoom,
      });
      drawStartPointRef.current = startPt;
      brushCursorWorldRef.current = snappedStart;
      activeStrokeRef.current = [startPt];
      setCursorDrawingState(true);
      updateCursorOverlayPos(e.clientX, e.clientY);
      if (!hasVirtualEdge) {
        scheduleHoldToShapeCheck(e.clientX, e.clientY);
      }
      drawFrame();
      return;
    }

    if (store.currentTool === 'eraser') {
      startEraserSession();
      return;
    }

    if (
      store.currentTool === 'rectangle' ||
      store.currentTool === 'ellipse' ||
      store.currentTool === 'diamond' ||
      store.currentTool === 'triangle' ||
      store.currentTool === 'line' ||
      store.currentTool === 'arrow'
    ) {
      modeRef.current = 'shape';
      const shapeStart = store.boardType === 'notebook'
        ? clampPointToNotebookMargins(worldPos, getNotebookConfig(store.notebookPaperSize))
        : worldPos;
      interactionStartWorldRef.current = shapeStart;
      if (
        store.currentTool === 'rectangle' ||
        store.currentTool === 'ellipse' ||
        store.currentTool === 'diamond' ||
        store.currentTool === 'triangle'
      ) {
        dragSnapTargetsRef.current = collectSnapTargetRects(
          store.elements,
          [],
          store.editingGroupId,
          { x: shapeStart.x, y: shapeStart.y, width: 1, height: 1 }
        );
      } else {
        dragSnapTargetsRef.current = [];
      }
      const maxZ = store.elements.reduce((max, el) => Math.max(max, el.zIndex || 0), 0);
      const isLineLike = store.currentTool === 'arrow' || store.currentTool === 'line';
      activeShapeRef.current = {
        id: `el_${Math.random().toString(36).slice(2, 10)}`,
        type: store.currentTool,
        x: shapeStart.x,
        y: shapeStart.y,
        width: 0,
        height: 0,
        color: store.color,
        fillColor: isLineLike ? 'transparent' : store.fillColor,
        strokeWidth: store.strokeWidth,
        strokeStyle: store.strokeStyle,
        arrowEndStyle: store.currentTool === 'arrow' ? store.arrowEndStyle : undefined,
        opacity: store.strokeOpacity < 1 ? store.strokeOpacity : undefined,
        startPoint: isLineLike ? shapeStart : undefined,
        endPoint: isLineLike ? shapeStart : undefined,
        zIndex: maxZ + 1,
      };
      drawFrame();
      return;
    }

    if (store.currentTool === 'text') {
      e.preventDefault();
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
      const maxZ = store.elements.reduce((max, el) => Math.max(max, el.zIndex || 0), 0);
      const id = `el_${Math.random().toString(36).slice(2, 10)}`;
      const textPos = store.boardType === 'notebook'
        ? clampPointToNotebookMargins(worldPos, getNotebookConfig(store.notebookPaperSize))
        : worldPos;
      store.addElement(
        {
          id,
          type: 'text',
          x: textPos.x,
          y: textPos.y,
          width: 240,
          height: 44,
          text: '',
          color: store.color,
          fontSize: store.fontSize,
          fontWeight: store.textBold ? 'bold' : 'normal',
          fontStyle: store.textItalic ? 'italic' : 'normal',
          textAlign: store.textAlign,
          fontFamily: store.textFontFamily,
          opacity: store.strokeOpacity < 1 ? store.strokeOpacity : undefined,
          zIndex: maxZ + 1,
        },
        true
      );
      store.setCurrentTool('select');
      store.setSelectedIds([id]);
      store.setEditingElementId(id);
      return;
    }

    if (store.currentTool === 'sticky') {
      e.preventDefault();
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
      const maxZ = store.elements.reduce((max, el) => Math.max(max, el.zIndex || 0), 0);
      const id = `el_${Math.random().toString(36).slice(2, 10)}`;
      const w = 210;
      const h = 210;
      store.addElement(
        {
          id,
          type: 'sticky',
          x: worldPos.x - w / 2,
          y: worldPos.y - h / 2,
          width: w,
          height: h,
          text: '',
          color: store.stickyColor,
          fontSize: 16,
          zIndex: maxZ + 1,
        },
        true
      );
      store.setCurrentTool('select');
      store.setSelectedIds([id]);
      store.setEditingElementId(id);
      return;
    }

    if (store.currentTool === 'select') {
      const sortedTopDown = [...store.elements].sort((a, b) => (b.zIndex || 0) - (a.zIndex || 0));
      const hit = sortedTopDown.find((el) =>
        isPointInElement(worldPos, el, 8 / store.camera.zoom)
      );

      if (hit) {
        let activeEditingGroupId = store.editingGroupId;
        if (activeEditingGroupId && !isElementInGroup(hit, activeEditingGroupId)) {
          activeEditingGroupId = null;
          store.setEditingGroupId(null);
        }

        const hitUnitIds = expandSelectionWithGroups(
          store.elements,
          [hit.id],
          activeEditingGroupId
        );
        const hitUnitSet = new Set(hitUnitIds);

        let nextSelected: string[];
        if (e.shiftKey) {
          const allAlreadySelected = hitUnitIds.every((id) => store.selectedIds.includes(id));
          nextSelected = allAlreadySelected
            ? store.selectedIds.filter((id) => !hitUnitSet.has(id))
            : Array.from(new Set([...store.selectedIds, ...hitUnitIds]));
        } else if (store.selectedIds.includes(hit.id)) {
          nextSelected = expandSelectionWithGroups(
            store.elements,
            store.selectedIds,
            activeEditingGroupId
          );
        } else {
          nextSelected = hitUnitIds;
        }

        store.setSelectedIds(nextSelected);
        modeRef.current = 'drag-select';
        interactionStartWorldRef.current = worldPos;
        didDragMoveRef.current = false;

        const snapshot = new Map<string, BoardElement>();
        const unlockedIds: string[] = [];
        for (const el of store.elements) {
          if (nextSelected.includes(el.id)) {
            snapshot.set(el.id, el);
            if (!el.isLocked) {
              unlockedIds.push(el.id);
            }
          }
        }
        dragInitialElementsRef.current = snapshot;
        const initialRect = getSelectionRect(store.elements, unlockedIds);
        dragInitialRectRef.current = initialRect;
        dragSnapTargetsRef.current =
          unlockedIds.length > 0
            ? collectSnapTargetRects(store.elements, unlockedIds, store.editingGroupId, initialRect)
            : [];
      } else {
        if (!e.shiftKey) {
          store.setEditingGroupId(null);
          store.setSelectedIds([]);
        }
        modeRef.current = 'marquee';
        interactionStartWorldRef.current = worldPos;
        marqueeRef.current = { x: worldPos.x, y: worldPos.y, width: 0, height: 0 };
        drawFrame();
      }
    }

    if (store.currentTool === 'lasso') {
      const existingRect = !e.shiftKey ? getSelectionRect(store.elements, store.selectedIds) : null;
      const insideSelection =
        existingRect !== null &&
        worldPos.x >= existingRect.x &&
        worldPos.x <= existingRect.x + existingRect.width &&
        worldPos.y >= existingRect.y &&
        worldPos.y <= existingRect.y + existingRect.height;

      if (insideSelection && store.selectedIds.length > 0) {
        modeRef.current = 'drag-select';
        interactionStartWorldRef.current = worldPos;
        didDragMoveRef.current = false;
        const snapshot = new Map<string, BoardElement>();
        const unlockedIds: string[] = [];
        for (const el of store.elements) {
          if (store.selectedIds.includes(el.id)) {
            snapshot.set(el.id, el);
            if (!el.isLocked) {
              unlockedIds.push(el.id);
            }
          }
        }
        dragInitialElementsRef.current = snapshot;
        const initialRect = getSelectionRect(store.elements, unlockedIds);
        dragInitialRectRef.current = initialRect;
        dragSnapTargetsRef.current =
          unlockedIds.length > 0
            ? collectSnapTargetRects(store.elements, unlockedIds, store.editingGroupId, initialRect)
            : [];
      } else {
        if (!e.shiftKey) {
          store.setEditingGroupId(null);
          store.setSelectedIds([]);
        }
        modeRef.current = 'lasso';
        interactionStartWorldRef.current = worldPos;
        lassoPointsRef.current = [worldPos];
        drawFrame();
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Track stylus hover so palm touch stays rejected even before nib touches glass
    if (e.pointerType === 'pen') {
      lastPenActiveTimeRef.current = Date.now();
    }

    if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) {
      return;
    }

    const mode = modeRef.current;
    const store = useBoardStore.getState();
    const rect = canvas.getBoundingClientRect();
    const worldPos = screenToWorld(e.clientX, e.clientY, store.camera, rect);

    if (mode === 'idle') {
      recordTabletPointerSample({
        pointerType: e.pointerType,
        pressure: e.pointerType === 'pen' ? e.pressure : 0.5,
        tiltX: e.tiltX,
        tiltY: e.tiltY,
        timestampMs: e.timeStamp || performance.now(),
        isHardwareEraser: isStylusEraserAction(e),
      });
      syncIdleCursorOverlay(e.clientX, e.clientY);
      return;
    }

    if (mode === 'pan') {
      hideCursorOverlay();
      const nextCam = {
        ...store.camera,
        x: e.clientX - panOriginRef.current.x,
        y: e.clientY - panOriginRef.current.y,
      };
      if (store.boardType === 'notebook') {
        const config = getNotebookConfig(store.notebookPaperSize);
        const totalPages = computeTotalNotebookPages(store.elements, nextCam, viewportSize.height, config);
        store.setCamera(clampNotebookCamera(nextCam, viewportSize, config, totalPages));
      } else {
        store.setCamera(nextCam);
      }
      return;
    }

    if (mode === 'laser') {
      laserPointsRef.current.push({
        x: worldPos.x,
        y: worldPos.y,
        timestamp: Date.now(),
        strokeId: laserStrokeIdRef.current,
      });
      ensureLaserLoop();
      return;
    }

    if (mode === 'draw') {
      updateCursorOverlayPos(e.clientX, e.clientY);
      const isNotebook = store.boardType === 'notebook';
      const notebookConfig = isNotebook ? getNotebookConfig(store.notebookPaperSize) : null;

      if (autoSnappedShapeRef.current) {
        predictedPointsRef.current = [];
        if (autoSnappedShapeRef.current.type === 'line' && autoSnappedShapeRef.current.startPoint) {
          const start = autoSnappedShapeRef.current.startPoint;
          const endWorld = notebookConfig
            ? clampPointToNotebookMargins(worldPos, notebookConfig)
            : worldPos;
          const snappedEnd = magneticSnapLineEnd(start, endWorld, e.shiftKey ? 22.5 : 6).point;
          autoSnappedShapeRef.current = {
            ...autoSnappedShapeRef.current,
            x: Math.min(start.x, snappedEnd.x),
            y: Math.min(start.y, snappedEnd.y),
            width: Math.abs(snappedEnd.x - start.x),
            height: Math.abs(snappedEnd.y - start.y),
            endPoint: snappedEnd,
          };
          requestRedraw();
        }
        return;
      }

      if (e.shiftKey && drawStartPointRef.current) {
        predictedPointsRef.current = [];
        clearHoldToShapeTimer();
        const startPt = drawStartPointRef.current;
        let lineEnd = worldPos;
        if (notebookConfig) {
          lineEnd = clampPointToNotebookMargins(lineEnd, notebookConfig);
        }
        const snapped = magneticSnapLineEnd(
          { x: startPt[0], y: startPt[1] },
          lineEnd
        );
        const finalEnd = notebookConfig
          ? clampPointToNotebookMargins(snapped.point, notebookConfig)
          : snapped.point;
        brushCursorWorldRef.current = finalEnd;
        activeStrokeRef.current = buildStraightStrokePoints(
          startPt,
          [finalEnd.x, finalEnd.y, 0.5],
          Math.max(3, 6 / store.camera.zoom)
        );
        requestRedraw();
        return;
      }

      const hasVirtualEdge =
        store.currentTool === 'pen' &&
        (store.virtualTools.ruler.active || store.virtualTools.setSquare.active);
      const snapThresh = 16 / store.camera.zoom;

      let rawCursorWorld = hasVirtualEdge
        ? snapPointToVirtualToolEdge(worldPos, store.virtualTools, snapThresh).point
        : worldPos;
      if (notebookConfig) {
        rawCursorWorld = clampPointToNotebookMargins(rawCursorWorld, notebookConfig);
      }
      brushCursorWorldRef.current = rawCursorWorld;

      ingestDrawSamples(e.nativeEvent, false);

      if (!hasVirtualEdge) {
        scheduleHoldToShapeCheck(e.clientX, e.clientY);
      }
      return;
    }

    if (mode === 'area-eraser') {
      updateCursorOverlayPos(e.clientX, e.clientY);
      const prevPos = lastAreaEraserPosRef.current ?? worldPos;
      lastAreaEraserPosRef.current = worldPos;
      eraserCursorWorldRef.current = worldPos;
      const now = performance.now();
      dynamicEraserRef.current = stepDynamicEraserState(
        dynamicEraserRef.current,
        { x: e.clientX, y: e.clientY },
        now,
        store.eraserSize
      );
      const activeSize = dynamicEraserRef.current.currentSize;
      canvas.setAttribute('data-eraser-active-size', String(Math.round(activeSize)));
      if (dynamicEraserRef.current.energy > 0.01) {
        ensureEraserDecayLoop();
      }
      const res = eraseElementsInArea(
        store.elements,
        prevPos,
        worldPos,
        activeSize / 2,
        () => `el_${Math.random().toString(36).slice(2, 10)}`
      );
      if (res.changed) {
        store.setElements(res.elements, false);
        areaErasedDirtyRef.current = true;
      }
      requestRedraw();
      return;
    }

    if (mode === 'eraser') {
      const trail = eraserTrailRef.current;
      const prevPt = trail[trail.length - 1] ?? worldPos;
      trail.push(worldPos);
      if (trail.length > 18) trail.shift();

      const tol = 10 / store.camera.zoom;
      for (const el of store.elements) {
        if (el.isLocked || erasingIdsRef.current.has(el.id)) continue;
        if (store.eraserFilter === 'ink-only' && el.type !== 'stroke' && el.type !== 'highlighter') {
          continue;
        }
        if (doesSegmentHitElement(prevPt, worldPos, el, tol)) {
          erasingIdsRef.current.add(el.id);
        }
      }
      requestRedraw();
      return;
    }

    if (mode === 'shape' && activeShapeRef.current) {
      const start = interactionStartWorldRef.current;
      const shapeType = activeShapeRef.current.type;
      let targetWorld = worldPos;
      if (store.boardType === 'notebook') {
        targetWorld = clampPointToNotebookMargins(targetWorld, getNotebookConfig(store.notebookPaperSize));
      }
      const end = constrainShapeEndPoint(start, targetWorld, shapeType, e.shiftKey);

      if (shapeType === 'arrow' || shapeType === 'line') {
        activeShapeRef.current = {
          ...activeShapeRef.current,
          x: Math.min(start.x, end.x),
          y: Math.min(start.y, end.y),
          width: Math.abs(end.x - start.x),
          height: Math.abs(end.y - start.y),
          startPoint: start,
          endPoint: end,
        };
      } else {
        const rawRect: Rect = {
          x: Math.min(start.x, end.x),
          y: Math.min(start.y, end.y),
          width: Math.abs(end.x - start.x),
          height: Math.abs(end.y - start.y),
        };
        let nextRect = rawRect;

        if (store.smartGuidesEnabled && !e.altKey && (rawRect.width > 4 || rawRect.height > 4)) {
          const handle = `${end.y >= start.y ? 's' : 'n'}${end.x >= start.x ? 'e' : 'w'}` as ResizeHandle;
          const referenceRects =
            store.boardType === 'notebook'
              ? [getNotebookPageReferenceRect(rawRect, store.notebookPaperSize)]
              : undefined;
          const res = computeResizeSmartGuides({
            rect: rawRect,
            initialRect: { x: start.x, y: start.y, width: 0, height: 0 },
            handle,
            preserveAspectRatio: e.shiftKey,
            aspectRatio: 1,
            targets: dragSnapTargetsRef.current,
            referenceRects,
            threshold: DEFAULT_SNAP_THRESHOLD_PX / store.camera.zoom,
            minSize: 0,
          });
          nextRect = res.rect;
          if (res.alignmentGuides.length > 0 || res.spacingGuides.length > 0) {
            store.setActiveSmartGuides({
              alignmentGuides: res.alignmentGuides,
              spacingGuides: res.spacingGuides,
            });
          } else if (store.activeSmartGuides) {
            store.setActiveSmartGuides(null);
          }
        } else if (store.activeSmartGuides) {
          store.setActiveSmartGuides(null);
        }

        activeShapeRef.current = {
          ...activeShapeRef.current,
          x: nextRect.x,
          y: nextRect.y,
          width: nextRect.width,
          height: nextRect.height,
        };
      }
      requestRedraw();
      return;
    }

    if (mode === 'drag-select') {
      const rawDx = worldPos.x - interactionStartWorldRef.current.x;
      const rawDy = worldPos.y - interactionStartWorldRef.current.y;
      if (Math.hypot(rawDx, rawDy) > 1.5 / store.camera.zoom) {
        didDragMoveRef.current = true;
      }
      const initialMap = dragInitialElementsRef.current;
      if (initialMap.size === 0) return;

      let appliedDx = rawDx;
      let appliedDy = rawDy;
      const initialRect = dragInitialRectRef.current;

      if (didDragMoveRef.current && store.smartGuidesEnabled && !e.altKey && initialRect) {
        const tentativeRect: Rect = {
          x: initialRect.x + rawDx,
          y: initialRect.y + rawDy,
          width: initialRect.width,
          height: initialRect.height,
        };
        const referenceRects =
          store.boardType === 'notebook'
            ? [getNotebookPageReferenceRect(tentativeRect, store.notebookPaperSize)]
            : undefined;
        const res = computeMoveSmartGuides({
          movingRect: tentativeRect,
          targets: dragSnapTargetsRef.current,
          referenceRects,
          threshold: DEFAULT_SNAP_THRESHOLD_PX / store.camera.zoom,
        });
        appliedDx = rawDx + res.dx;
        appliedDy = rawDy + res.dy;

        if (res.alignmentGuides.length > 0 || res.spacingGuides.length > 0) {
          store.setActiveSmartGuides({
            alignmentGuides: res.alignmentGuides,
            spacingGuides: res.spacingGuides,
          });
        } else if (store.activeSmartGuides) {
          store.setActiveSmartGuides(null);
        }
      } else if (store.activeSmartGuides) {
        store.setActiveSmartGuides(null);
      }

      store.setElements(
        (prev) =>
          prev.map((el) => {
            const orig = initialMap.get(el.id);
            if (!orig || orig.isLocked) return el;
            return translateElement(orig, appliedDx, appliedDy);
          }),
        false
      );
      return;
    }

    if (mode === 'marquee') {
      const start = interactionStartWorldRef.current;
      const nextRect: Rect = {
        x: Math.min(start.x, worldPos.x),
        y: Math.min(start.y, worldPos.y),
        width: Math.abs(worldPos.x - start.x),
        height: Math.abs(worldPos.y - start.y),
      };
      marqueeRef.current = nextRect;
      const rawHitIds = store.elements
        .filter((el) => doesRectIntersectElement(nextRect, el))
        .map((el) => el.id);
      const hitIds = expandSelectionWithGroups(store.elements, rawHitIds, store.editingGroupId);
      store.setSelectedIds(hitIds);
      requestRedraw();
      return;
    }

    if (mode === 'lasso') {
      const pts = lassoPointsRef.current;
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(worldPos.x - last.x, worldPos.y - last.y) >= 4 / store.camera.zoom) {
        pts.push(worldPos);
        if (pts.length >= 3) {
          const rawHitIds = store.elements
            .filter((el) => doesPolygonIntersectElement(pts, el))
            .map((el) => el.id);
          const hitIds = expandSelectionWithGroups(store.elements, rawHitIds, store.editingGroupId);
          store.setSelectedIds(hitIds);
        }
        requestRedraw();
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) {
      return;
    }
    activePointerIdRef.current = null;
    activePointerTypeRef.current = null;
    stylusEraserOverrideRef.current = false;
    predictedPointsRef.current = [];
    setCursorDrawingState(false);
    if (e.pointerType === 'pen') {
      lastPenActiveTimeRef.current = Date.now();
    }

    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }

    const canvas = canvasRef.current;
    if (canvas && canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }

    const mode = modeRef.current;
    modeRef.current = 'idle';
    const store = useBoardStore.getState();

    if (mode === 'pan') {
      setIsPanning(false);
      if (e.type !== 'pointercancel' && canvas) {
        const rect = canvas.getBoundingClientRect();
        const insideBounds =
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom;
        const hitTarget =
          typeof document.elementFromPoint === 'function'
            ? document.elementFromPoint(e.clientX, e.clientY)
            : canvas;
        if (insideBounds && (hitTarget === canvas || hitTarget === null)) {
          syncIdleCursorOverlay(e.clientX, e.clientY);
        } else {
          hideCursorOverlay();
        }
      } else {
        hideCursorOverlay();
      }
      return;
    }

    if (mode === 'draw') {
      clearHoldToShapeTimer();
      staticLayerValidRef.current = false;
      const snappedShape = autoSnappedShapeRef.current;
      autoSnappedShapeRef.current = null;
      const wasHighlighterLine = autoSnappedHighlighterLineRef.current;
      autoSnappedHighlighterLineRef.current = false;

      if (snappedShape) {
        activeStrokeRef.current = [];
        drawStartPointRef.current = null;
        strokeStabilizerRef.current.reset();
        store.addElement(snappedShape, false);
        drawFrame();
        return;
      }

      const pts = activeStrokeRef.current;
      if (e.type === 'pointerup' && !e.shiftKey && !wasHighlighterLine && canvas && pts.length > 0) {
        const rect = canvas.getBoundingClientRect();
        let endWorld = screenToWorld(e.clientX, e.clientY, store.camera, rect);
        if (Number.isFinite(endWorld.x) && Number.isFinite(endWorld.y)) {
          const hasVirtualEdge =
            store.currentTool === 'pen' &&
            (store.virtualTools.ruler.active || store.virtualTools.setSquare.active);
          if (hasVirtualEdge) {
            endWorld = snapPointToVirtualToolEdge(
              endWorld,
              store.virtualTools,
              16 / store.camera.zoom
            ).point;
          }
          if (store.boardType === 'notebook') {
            endWorld = clampPointToNotebookMargins(
              endWorld,
              getNotebookConfig(store.notebookPaperSize)
            );
          }
          const last = pts[pts.length - 1];
          const rawPressure = e.pointerType === 'pen' ? e.pressure : 0.5;
          if (
            shouldAcceptPenLiftPoint({
              lastPoint: last,
              endWorld,
              zoom: store.camera.zoom,
              pointerType: e.pointerType,
              rawPressure,
              prevDir: strokeStabilizerRef.current.getLastDirection(),
            })
          ) {
            const finalPt = strokeStabilizerRef.current.process({
              x: endWorld.x,
              y: endWorld.y,
              pressure: e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : last[2],
              pointerType: e.pointerType,
              timestampMs: e.timeStamp || performance.now(),
              zoom: store.camera.zoom,
            });
            if (Math.hypot(finalPt[0] - last[0], finalPt[1] - last[1]) >= 0.4 / store.camera.zoom) {
              pts.push(finalPt);
            }
          }
        }
      }
      activeStrokeRef.current = [];
      drawStartPointRef.current = null;
      strokeStabilizerRef.current.reset();
      if (pts.length > 0 && (store.currentTool === 'pen' || store.currentTool === 'highlighter')) {
        const tempEl: BoardElement = {
          id: `el_${Math.random().toString(36).slice(2, 10)}`,
          type: store.currentTool === 'pen' ? 'stroke' : 'highlighter',
          x: 0,
          y: 0,
          width: 0,
          height: 0,
          points: pts,
          color: store.currentTool === 'highlighter' ? store.highlighterColor : store.color,
          strokeWidth: store.strokeWidth,
          ...(store.currentTool === 'pen' ? { penStyle: store.penStyle } : {}),
          ...(store.currentTool === 'pen' && store.strokeOpacity < 1
            ? { opacity: store.strokeOpacity }
            : {}),
          zIndex: store.elements.reduce((max, el) => Math.max(max, el.zIndex || 0), 0) + 1,
        };
        const bounds = getElementBounds(tempEl);
        store.addElement({
          ...tempEl,
          x: bounds.minX,
          y: bounds.minY,
          width: bounds.maxX - bounds.minX,
          height: bounds.maxY - bounds.minY,
        });
      }
      drawFrame();
      return;
    }

    if (mode === 'area-eraser') {
      lastAreaEraserPosRef.current = null;
      dynamicEraserRef.current = createDynamicEraserState(store.eraserSize);
      if (canvas) {
        canvas.setAttribute('data-eraser-active-size', String(Math.round(store.eraserSize)));
      }
      if (eraserDecayRafRef.current !== null) {
        cancelAnimationFrame(eraserDecayRafRef.current);
        eraserDecayRafRef.current = null;
      }
      if (areaErasedDirtyRef.current) {
        areaErasedDirtyRef.current = false;
        const cleaned = cleanupOrphanGroups(useBoardStore.getState().elements);
        store.setElements(cleaned, true);
      }
      drawFrame();
      return;
    }

    if (mode === 'eraser') {
      const idsToDelete = Array.from(erasingIdsRef.current);
      erasingIdsRef.current = new Set();
      eraserTrailRef.current = [];
      if (idsToDelete.length > 0) {
        store.deleteElementsByIds(idsToDelete);
      }
      drawFrame();
      return;
    }

    if (mode === 'shape') {
      dragSnapTargetsRef.current = [];
      if (store.activeSmartGuides) {
        store.setActiveSmartGuides(null);
      }
      const shape = activeShapeRef.current;
      activeShapeRef.current = null;
      if (shape) {
        const hasSize =
          (shape.type === 'arrow' || shape.type === 'line') && shape.startPoint && shape.endPoint
            ? Math.hypot(
                shape.endPoint.x - shape.startPoint.x,
                shape.endPoint.y - shape.startPoint.y
              ) > 6
            : shape.width > 6 || shape.height > 6;
        if (hasSize) {
          store.addElement(shape, true);
        }
      }
      drawFrame();
      return;
    }

    if (mode === 'drag-select') {
      dragInitialElementsRef.current.clear();
      dragInitialRectRef.current = null;
      dragSnapTargetsRef.current = [];
      if (store.activeSmartGuides) {
        store.setActiveSmartGuides(null);
      }
      if (didDragMoveRef.current) {
        store.commitHistory();
      }
      didDragMoveRef.current = false;
      return;
    }

    if (mode === 'marquee') {
      marqueeRef.current = null;
      drawFrame();
      return;
    }

    if (mode === 'lasso') {
      const pts = lassoPointsRef.current;
      lassoPointsRef.current = [];
      if (pts.length <= 2 && canvas) {
        const rect = canvas.getBoundingClientRect();
        const tapWorld = screenToWorld(e.clientX, e.clientY, store.camera, rect);
        const sortedTopDown = [...store.elements].sort((a, b) => (b.zIndex || 0) - (a.zIndex || 0));
        const hit = sortedTopDown.find((el) =>
          isPointInElement(tapWorld, el, 8 / store.camera.zoom)
        );
        if (hit) {
          const unitIds = expandSelectionWithGroups(store.elements, [hit.id], store.editingGroupId);
          store.setSelectedIds(unitIds);
        }
      }
      drawFrame();
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const store = useBoardStore.getState();
    const rect = canvas.getBoundingClientRect();
    const worldPos = screenToWorld(e.clientX, e.clientY, store.camera, rect);

    const sortedTopDown = [...store.elements].sort((a, b) => (b.zIndex || 0) - (a.zIndex || 0));
    const hit = sortedTopDown.find((el) =>
      isPointInElement(worldPos, el, 8 / store.camera.zoom)
    );
    if (!hit) return;

    const effectiveGroupId = getEffectiveGroupId(hit, store.editingGroupId);

    if ((hit.type === 'text' || hit.type === 'sticky' || hit.type === 'formula') && !hit.isLocked) {
      store.setCurrentTool('select');
      if (effectiveGroupId) {
        store.setEditingGroupId(effectiveGroupId);
      }
      store.setSelectedIds([hit.id]);
      store.setEditingElementId(hit.id);
    } else if (hit.type === 'reveal' && !hit.isLocked) {
      store.setCurrentTool('select');
      store.setSelectedIds([hit.id]);
      store.updateElement(hit.id, { revealed: !hit.revealed }, true);
    } else if (effectiveGroupId) {
      store.setCurrentTool('select');
      store.setEditingGroupId(effectiveGroupId);
      const innerSelection = expandSelectionWithGroups(store.elements, [hit.id], effectiveGroupId);
      store.setSelectedIds(innerSelection);
    } else if (hit.type === 'file-card') {
      store.setCurrentTool('select');
      store.setSelectedIds([hit.id]);
      store.setPreviewFileCardId(hit.id);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!isDraggingFile) setIsDraggingFile(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.currentTarget === e.target) {
      setIsDraggingFile(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dropWorld = screenToWorld(
      e.clientX,
      e.clientY,
      useBoardStore.getState().camera,
      rect
    );

    const files = Array.from(e.dataTransfer.files);
    if (files.length === 0) return;
    onFilesDropped(files, dropWorld);
  };

  const cursorClass = isPanning
    ? 'cursor-grabbing-custom'
    : spacePressed || currentTool === 'hand'
    ? 'cursor-grab-custom'
    : currentTool === 'eraser'
    ? eraserMode === 'area'
      ? 'cursor-none'
      : 'cursor-eraser'
    : currentTool === 'pen' || currentTool === 'highlighter'
    ? 'cursor-none'
    : currentTool === 'laser'
    ? 'cursor-laser'
    : currentTool === 'rectangle' ||
      currentTool === 'ellipse' ||
      currentTool === 'diamond' ||
      currentTool === 'triangle' ||
      currentTool === 'line' ||
      currentTool === 'arrow' ||
      currentTool === 'lasso' ||
      currentTool === 'eyedropper'
    ? 'cursor-crosshair-custom'
    : currentTool === 'text'
    ? 'cursor-text'
    : 'cursor-default';

  return (
    <div
      ref={containerRef}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative w-full h-full overflow-hidden"
    >
      <canvas
        ref={canvasRef}
        data-testid="whiteboard-canvas"
        data-board-type={boardType}
        data-board-pattern={boardPattern}
        data-element-count={elements.length}
        data-selected-count={selectedIds.length}
        data-tool={currentTool}
        data-eraser-mode={eraserMode}
        data-eraser-active-size={eraserSize}
        data-stroke-width={strokeWidth}
        data-zoom={Math.round(camera.zoom * 100)}
        data-camera-x={Math.round(camera.x)}
        data-camera-y={Math.round(camera.y)}
        data-smart-guides={smartGuidesEnabled ? 'on' : 'off'}
        data-smart-guides-active={activeSmartGuides ? 'true' : 'false'}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={hideCursorOverlay}
        onDoubleClick={handleDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
        className={`block w-full h-full touch-none ${cursorClass}`}
      />

      {/* Hardware-accelerated cursor ring overlay */}
      <div
        ref={cursorOverlayRef}
        data-testid="cursor-ring-overlay"
        className="pointer-events-none absolute top-0 left-0 z-30 will-change-transform"
        style={{
          display: 'none',
          transform: 'translate3d(-9999px, -9999px, 0) translate(-50%, -50%)',
        }}
      >
        <div
          ref={cursorCircleRef}
          className="rounded-full flex items-center justify-center pointer-events-none"
          style={{
            width: 16,
            height: 16,
            border: '1.5px solid #1d5fbf',
            backgroundColor: 'rgba(29, 95, 191, 0.2)',
            boxShadow: '0 0 0 1px rgba(0, 0, 0, 0.25)',
          }}
        >
          <div
            ref={cursorDotRef}
            className="w-1 h-1 rounded-full pointer-events-none"
            style={{ backgroundColor: '#1d5fbf' }}
          />
        </div>
      </div>

      <CanvasEmptyOverlay viewportSize={viewportSize} isDraggingFile={isDraggingFile} />
    </div>
  );
};
