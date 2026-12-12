import React, { useEffect, useRef } from 'react';
import { useBoardStore } from '../../store/useBoardStore';
import {
  computeResizedRect,
  getArrowEndpoints,
  getElementBounds,
  getSelectionRect,
  resizeElementToRect,
  screenToWorld,
} from '../../engine/geometry';
import {
  getGroupMembers,
  getSelectedGroupRects,
  getSelectedGroupSummary,
} from '../../engine/groupUtils';
import {
  collectSnapTargetRects,
  computeResizeSmartGuides,
  DEFAULT_SNAP_THRESHOLD_PX,
  getNotebookPageReferenceRect,
} from '../../engine/smartGuides';
import { BoardElement, Point, Rect, ResizeHandle, ShapeElement } from '../../types/board';
import { useI18n } from '../../i18n/useI18n';
import { Group, Lock } from 'lucide-react';

const HANDLE_CONFIGS: { id: ResizeHandle; style: React.CSSProperties; cursor: string }[] = [
  { id: 'nw', style: { top: -5, left: -5 }, cursor: 'nwse-resize' },
  { id: 'n', style: { top: -5, left: '50%', transform: 'translateX(-50%)' }, cursor: 'ns-resize' },
  { id: 'ne', style: { top: -5, right: -5 }, cursor: 'nesw-resize' },
  { id: 'e', style: { top: '50%', right: -5, transform: 'translateY(-50%)' }, cursor: 'ew-resize' },
  { id: 'se', style: { bottom: -5, right: -5 }, cursor: 'nwse-resize' },
  { id: 's', style: { bottom: -5, left: '50%', transform: 'translateX(-50%)' }, cursor: 'ns-resize' },
  { id: 'sw', style: { bottom: -5, left: -5 }, cursor: 'nesw-resize' },
  { id: 'w', style: { top: '50%', left: -5, transform: 'translateY(-50%)' }, cursor: 'ew-resize' },
];

export const SelectionOverlay: React.FC = () => {
  const { t } = useI18n();
  const elements = useBoardStore((s) => s.elements);
  const selectedIds = useBoardStore((s) => s.selectedIds);
  const editingGroupId = useBoardStore((s) => s.editingGroupId);
  const editingElementId = useBoardStore((s) => s.editingElementId);
  const camera = useBoardStore((s) => s.camera);
  const isDarkMode = useBoardStore((s) => s.isDarkMode);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const editorMountedAtRef = useRef<number>(0);

  const selectedElements = elements.filter((el) => selectedIds.includes(el.id));
  const singleElement = selectedElements.length === 1 ? selectedElements[0] : null;
  const editingElement = editingElementId
    ? elements.find((el) => el.id === editingElementId) || null
    : null;

  const isLockedSelection =
    selectedElements.length > 0 && selectedElements.every((el) => el.isLocked);

  const selectionRect = getSelectionRect(elements, selectedIds);
  const groupSummary = getSelectedGroupSummary(elements, selectedIds, editingGroupId);
  const selectedGroupRects = getSelectedGroupRects(elements, selectedIds, editingGroupId);
  const editingGroupRect = editingGroupId
    ? getSelectionRect(
        elements,
        getGroupMembers(elements, editingGroupId).map((el) => el.id)
      )
    : null;

  useEffect(() => {
    if (!editingElement) return;
    editorMountedAtRef.current = Date.now();
    const raf = requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        const len = el.value.length;
        el.setSelectionRange(len, len);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [editingElement?.id]);

  // Resize handle drag session
  const startResize = (handle: ResizeHandle, e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!selectionRect || isLockedSelection) return;

    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);

    const store = useBoardStore.getState();
    const startWorld = screenToWorld(e.clientX, e.clientY, store.camera, { left: 0, top: 0 });
    const initialRect: Rect = { ...selectionRect };
    const initialMap = new Map<string, BoardElement>();
    const unlockedIds: string[] = [];
    for (const el of store.elements) {
      if (store.selectedIds.includes(el.id)) {
        initialMap.set(el.id, el);
        if (!el.isLocked) {
          unlockedIds.push(el.id);
        }
      }
    }
    const snapTargets = collectSnapTargetRects(
      store.elements,
      unlockedIds,
      store.editingGroupId,
      initialRect
    );
    const defaultAspectLock = singleElement?.type === 'image';
    let didResize = false;

    const onMove = (moveEvent: PointerEvent) => {
      const currentCam = useBoardStore.getState().camera;
      const currWorld = screenToWorld(moveEvent.clientX, moveEvent.clientY, currentCam, {
        left: 0,
        top: 0,
      });
      const dx = currWorld.x - startWorld.x;
      const dy = currWorld.y - startWorld.y;
      const preserveAspect = defaultAspectLock ? !moveEvent.shiftKey : moveEvent.shiftKey;
      const rawRect = computeResizedRect(initialRect, handle, dx, dy, preserveAspect);
      let nextRect = rawRect;

      const latest = useBoardStore.getState();
      if (latest.smartGuidesEnabled && !moveEvent.altKey) {
        const referenceRects =
          latest.boardType === 'notebook'
            ? [getNotebookPageReferenceRect(rawRect, latest.notebookPaperSize)]
            : undefined;
        const res = computeResizeSmartGuides({
          rect: rawRect,
          initialRect,
          handle,
          preserveAspectRatio: preserveAspect,
          targets: snapTargets,
          referenceRects,
          threshold: DEFAULT_SNAP_THRESHOLD_PX / currentCam.zoom,
        });
        nextRect = res.rect;
        if (res.alignmentGuides.length > 0 || res.spacingGuides.length > 0) {
          latest.setActiveSmartGuides({
            alignmentGuides: res.alignmentGuides,
            spacingGuides: res.spacingGuides,
          });
        } else if (latest.activeSmartGuides) {
          latest.setActiveSmartGuides(null);
        }
      } else if (latest.activeSmartGuides) {
        latest.setActiveSmartGuides(null);
      }

      didResize = true;

      useBoardStore.getState().setElements(
        (prev) =>
          prev.map((el) => {
            const orig = initialMap.get(el.id);
            if (!orig || orig.isLocked) return el;
            return resizeElementToRect(orig, initialRect, nextRect);
          }),
        false
      );
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      const latest = useBoardStore.getState();
      if (latest.activeSmartGuides) {
        latest.setActiveSmartGuides(null);
      }
      if (didResize) {
        latest.commitHistory();
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Endpoint drag session for single arrow
  const startArrowEndpointDrag = (
    endpoint: 'start' | 'end',
    arrowEl: ShapeElement,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    e.stopPropagation();
    if (arrowEl.isLocked) return;

    const { start: origStart, end: origEnd } = getArrowEndpoints(arrowEl);
    let didMove = false;

    const onMove = (moveEvent: PointerEvent) => {
      const currentCam = useBoardStore.getState().camera;
      const worldPt: Point = screenToWorld(moveEvent.clientX, moveEvent.clientY, currentCam, {
        left: 0,
        top: 0,
      });
      const nextStart = endpoint === 'start' ? worldPt : origStart;
      const nextEnd = endpoint === 'end' ? worldPt : origEnd;
      didMove = true;

      useBoardStore.getState().updateElement(
        arrowEl.id,
        {
          x: Math.min(nextStart.x, nextEnd.x),
          y: Math.min(nextStart.y, nextEnd.y),
          width: Math.abs(nextEnd.x - nextStart.x),
          height: Math.abs(nextEnd.y - nextStart.y),
          startPoint: nextStart,
          endPoint: nextEnd,
        },
        false
      );
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (didMove) {
        useBoardStore.getState().commitHistory();
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const commitTextEdit = () => {
    const store = useBoardStore.getState();
    if (store.editingElementId) {
      store.setEditingElementId(null);
      store.commitHistory();
    }
  };

  const handleTextChange = (el: BoardElement, value: string) => {
    if (el.type === 'text') {
      const lines = value.split('\n');
      const longest = Math.max(...lines.map((l) => l.length), 6);
      const estimatedW = Math.max(el.width, Math.min(longest * el.fontSize * 0.62 + 24, 680));
      const estimatedH = Math.max(44, lines.length * el.fontSize * 1.45 + 16);
      useBoardStore.getState().updateElement(
        el.id,
        { text: value, width: estimatedW, height: estimatedH },
        false
      );
    } else if (el.type === 'sticky') {
      useBoardStore.getState().updateElement(el.id, { text: value }, false);
    }
  };

  const isSingleArrow =
    singleElement && (singleElement.type === 'arrow' || singleElement.type === 'line');

  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {/* Arrow endpoint handles */}
      {isSingleArrow && !editingElement && (
        (() => {
          const { start, end } = getArrowEndpoints(singleElement);
          const sX = start.x * camera.zoom + camera.x;
          const sY = start.y * camera.zoom + camera.y;
          const eX = end.x * camera.zoom + camera.x;
          const eY = end.y * camera.zoom + camera.y;
          return (
            <>
              <div
                data-testid="arrow-handle-start"
                onPointerDown={(e) => startArrowEndpointDrag('start', singleElement, e)}
                className="pointer-events-auto absolute w-3.5 h-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white border-2 border-[#1d5fbf] shadow-xs cursor-grab active:cursor-grabbing"
                style={{ left: sX, top: sY }}
              />
              <div
                data-testid="arrow-handle-end"
                onPointerDown={(e) => startArrowEndpointDrag('end', singleElement, e)}
                className="pointer-events-auto absolute w-3.5 h-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white border-2 border-[#1d5fbf] shadow-xs cursor-grab active:cursor-grabbing"
                style={{ left: eX, top: eY }}
              />
            </>
          );
        })()
      )}

      {/* Parent group isolation frame when double-clicking inside a group */}
      {editingGroupRect && (
        <div
          data-testid="editing-group-frame"
          className="absolute border border-dashed border-[#1d5fbf]/75 dark:border-[#669df6]/70 rounded-lg bg-[#1d5fbf]/[0.02]"
          style={{
            left: editingGroupRect.x * camera.zoom + camera.x - 6,
            top: editingGroupRect.y * camera.zoom + camera.y - 6,
            width: Math.max(editingGroupRect.width * camera.zoom + 12, 24),
            height: Math.max(editingGroupRect.height * camera.zoom + 12, 24),
          }}
        >
          <div className="absolute -top-6 left-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-800/90 dark:bg-slate-200/90 text-white dark:text-slate-900 text-[10px] font-medium whitespace-nowrap shadow-xs">
            <Group className="w-3 h-3" strokeWidth={1.5} />
            <span>{t('Đang sửa trong nhóm · Esc để thoát', 'Editing inside group · Esc to exit')}</span>
          </div>
        </div>
      )}

      {/* Subtle inner outlines for grouped members or sub-groups inside a multi-selection */}
      {!editingElement && groupSummary.isSingleGroup && selectedElements.length > 1 && (
        <>
          {selectedElements.map((member) => {
            const b = getElementBounds(member);
            return (
              <div
                key={`member-${member.id}`}
                className="absolute border border-dashed border-[#1d5fbf]/55 dark:border-[#669df6]/45 rounded-[4px]"
                style={{
                  left: b.minX * camera.zoom + camera.x,
                  top: b.minY * camera.zoom + camera.y,
                  width: Math.max((b.maxX - b.minX) * camera.zoom, 8),
                  height: Math.max((b.maxY - b.minY) * camera.zoom, 8),
                }}
              />
            );
          })}
        </>
      )}

      {!editingElement && !groupSummary.isSingleGroup && selectedGroupRects.length > 0 && (
        <>
          {selectedGroupRects.map(({ groupId, rect }) => (
            <div
              key={`subgrp-${groupId}`}
              className="absolute border border-dashed border-[#1d5fbf]/70 dark:border-[#669df6]/60 rounded-md"
              style={{
                left: rect.x * camera.zoom + camera.x - 2,
                top: rect.y * camera.zoom + camera.y - 2,
                width: Math.max(rect.width * camera.zoom + 4, 14),
                height: Math.max(rect.height * camera.zoom + 4, 14),
              }}
            />
          ))}
        </>
      )}

      {/* Standard bounding box + 8 resize handles */}
      {selectionRect && !isSingleArrow && !editingElement && (
        <div
          data-testid="selection-box"
          data-grouped={groupSummary.isSingleGroup ? 'true' : 'false'}
          data-member-count={selectedElements.length}
          className={`absolute border-[1.5px] rounded-md ${
            isLockedSelection
              ? 'border-amber-500 border-dashed'
              : groupSummary.isSingleGroup
              ? 'border-[#1d5fbf] dark:border-[#669df6]'
              : 'border-[#1d5fbf] dark:border-[#669df6]'
          }`}
          style={{
            left: selectionRect.x * camera.zoom + camera.x,
            top: selectionRect.y * camera.zoom + camera.y,
            width: Math.max(selectionRect.width * camera.zoom, 12),
            height: Math.max(selectionRect.height * camera.zoom, 12),
          }}
        >
          {isLockedSelection ? (
            <div className="absolute -top-7 left-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500 text-white text-[11px] font-medium shadow-xs whitespace-nowrap">
              <Lock className="w-3 h-3" strokeWidth={1.5} />
              <span>
                {groupSummary.isSingleGroup
                  ? t(
                      `Đã khóa · Nhóm (${selectedElements.length})`,
                      `Locked · Group (${selectedElements.length})`
                    )
                  : t('Đã khóa', 'Locked')}
              </span>
            </div>
          ) : (
            <>
              {groupSummary.isSingleGroup && !editingGroupRect && (
                <div
                  data-testid="group-selection-badge"
                  className="absolute -top-7 left-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#1d5fbf] text-white text-[11px] font-medium shadow-xs whitespace-nowrap tabular-nums"
                >
                  <Group className="w-3 h-3" strokeWidth={1.5} />
                  <span>
                    {t(
                      `Nhóm · ${selectedElements.length} mục`,
                      `Group · ${selectedElements.length} items`
                    )}
                  </span>
                </div>
              )}
              {HANDLE_CONFIGS.map((h) => (
                <div
                  key={h.id}
                  data-testid={`resize-handle-${h.id}`}
                  onPointerDown={(e) => startResize(h.id, e)}
                  className="pointer-events-auto absolute w-2.5 h-2.5 bg-white border-[1.5px] border-[#1d5fbf] rounded-[3px] shadow-xs transition-colors duration-150 hover:bg-[#1d5fbf]"
                  style={{ ...h.style, cursor: h.cursor }}
                />
              ))}
            </>
          )}
        </div>
      )}

      {/* Inline Editor for Text & Sticky Notes */}
      {editingElement && (editingElement.type === 'text' || editingElement.type === 'sticky') && (
        <div
          className="pointer-events-auto absolute z-30"
          style={{
            left: editingElement.x * camera.zoom + camera.x,
            top: editingElement.y * camera.zoom + camera.y,
            width: Math.max(editingElement.width * camera.zoom, 160),
            height: Math.max(editingElement.height * camera.zoom, 48),
          }}
        >
          <textarea
            ref={textareaRef}
            data-testid="inline-text-editor"
            aria-label={
              editingElement.type === 'sticky'
                ? t('Nội dung ghi chú dán', 'Sticky note content')
                : t('Nội dung văn bản', 'Text content')
            }
            value={editingElement.text}
            placeholder={
              editingElement.type === 'sticky'
                ? t('Nhập ghi chú...', 'Enter note...')
                : t('Nhập văn bản...', 'Enter text...')
            }
            onChange={(e) => handleTextChange(editingElement, e.target.value)}
            onBlur={() => {
              if (Date.now() - editorMountedAtRef.current < 120) {
                textareaRef.current?.focus();
                return;
              }
              commitTextEdit();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) {
                e.preventDefault();
                commitTextEdit();
              }
            }}
            className={`w-full h-full resize-none outline-none rounded-lg border-[1.5px] border-[#1d5fbf] leading-[1.45] ${
              editingElement.type === 'sticky'
                ? 'p-4 text-slate-900 font-medium shadow-md'
                : 'px-2 py-1 bg-white dark:bg-slate-900 shadow-xs'
            }`}
            style={{
              backgroundColor:
                editingElement.type === 'sticky'
                  ? editingElement.color
                  : editingElement.backgroundColor && editingElement.backgroundColor !== 'transparent'
                  ? editingElement.backgroundColor
                  : undefined,
              color:
                editingElement.type === 'text'
                  ? isDarkMode && editingElement.color === '#1e293b'
                    ? '#f1f5f9'
                    : editingElement.color
                  : '#1e293b',
              fontSize: `${Math.max(editingElement.fontSize * camera.zoom, 12)}px`,
              fontWeight:
                editingElement.type === 'text' && editingElement.fontWeight === 'bold'
                  ? 700
                  : 500,
              fontStyle:
                editingElement.type === 'text' && editingElement.fontStyle === 'italic'
                  ? 'italic'
                  : 'normal',
              textAlign: editingElement.type === 'text' ? editingElement.textAlign ?? 'left' : 'left',
              fontFamily:
                editingElement.type === 'text'
                  ? editingElement.fontFamily === 'serif'
                    ? 'Georgia, "Times New Roman", serif'
                    : editingElement.fontFamily === 'mono'
                    ? '"JetBrains Mono", ui-monospace, monospace'
                    : 'var(--font-sans)'
                  : 'var(--font-sans)',
            }}
          />
          <div className="pointer-events-none mt-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap select-none">
            {t('Nhấn Esc hoặc Ctrl+Enter để xong', 'Press Esc or Ctrl+Enter when done')}
          </div>
        </div>
      )}
    </div>
  );
};
