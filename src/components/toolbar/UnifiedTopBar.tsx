import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useBoardStore } from '../../store/useBoardStore';
import { DriveSyncStatus } from '../../services/driveSyncUtils';
import { BoardType, ToolType } from '../../types/board';
import { computeFitCamera, zoomCameraAtPoint } from '../../engine/geometry';
import {
  clampNotebookCamera,
  computeTotalNotebookPages,
  getNotebookConfig,
  getNotebookFitCamera,
} from '../../engine/notebookEngine';
import {
  getQuickHighlighterColors,
  getQuickInkColors,
  getQuickStrokeWidths,
  getShapeTools,
} from './toolbarConfig';
import { PenNibIcon, SmartShapeIcon } from './PenNibIcons';
import {
  ActivePopover,
  BoardSettingsPopover,
  EraserPopover,
  HighlighterPopover,
  InsertPopover,
  PenPopover,
  RulerToolsPopover,
  ShapesPopover,
  StickyPopover,
  TextStylePopover,
  ZoomPopover,
} from './ToolPopovers';
import { useI18n } from '../../i18n/useI18n';
import {
  Check,
  ChevronDown,
  Cloud,
  Download,
  Eraser,
  Eye,
  Hand,
  Highlighter,
  Home,
  Lasso,
  Loader2,
  MousePointer2,
  PlusSquare,
  Redo2,
  Ruler,
  Sigma,
  SlidersHorizontal,
  StickyNote,
  Type,
  Undo2,
  Wand2,
} from 'lucide-react';

interface UnifiedTopBarProps {
  onHomeClick: () => void;
  onExportClick: () => void;
  onDriveClick: () => void;
  onToggleFocusMode: () => void;
  onTriggerImageUpload: () => void;
  isDriveConnected?: boolean;
  syncStatus?: DriveSyncStatus;
  lastSyncedAt?: string | null;
  autoSaveEnabled?: boolean;
  boardType?: BoardType;
  isMathPanelOpen?: boolean;
  onToggleMathPanel?: () => void;
}

const POPOVER_WIDTHS: Record<Exclude<ActivePopover, null>, number> = {
  pen: 248,
  highlighter: 224,
  eraser: 224,
  shapes: 240,
  ruler: 224,
  text: 224,
  sticky: 208,
  insert: 240,
  board: 288,
  zoom: 192,
};

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.72;
}

export const UnifiedTopBar: React.FC<UnifiedTopBarProps> = ({
  onHomeClick,
  onExportClick,
  onDriveClick,
  onToggleFocusMode,
  onTriggerImageUpload,
  isDriveConnected = false,
  syncStatus = 'idle',
  boardType = 'basic',
  isMathPanelOpen = false,
  onToggleMathPanel,
}) => {
  const { language, t } = useI18n();
  const title = useBoardStore((s) => s.title);
  const setTitle = useBoardStore((s) => s.setTitle);
  const undo = useBoardStore((s) => s.undo);
  const redo = useBoardStore((s) => s.redo);
  const historyIndex = useBoardStore((s) => s.historyIndex);
  const historyLength = useBoardStore((s) => s.history.length);
  const elements = useBoardStore((s) => s.elements);

  const currentTool = useBoardStore((s) => s.currentTool);
  const setCurrentTool = useBoardStore((s) => s.setCurrentTool);
  const lastShapeTool = useBoardStore((s) => s.lastShapeTool);
  const penStyle = useBoardStore((s) => s.penStyle);
  const autoShapeEnabled = useBoardStore((s) => s.autoShapeEnabled);
  const setAutoShapeEnabled = useBoardStore((s) => s.setAutoShapeEnabled);
  const color = useBoardStore((s) => s.color);
  const setColor = useBoardStore((s) => s.setColor);
  const highlighterColor = useBoardStore((s) => s.highlighterColor);
  const setHighlighterColor = useBoardStore((s) => s.setHighlighterColor);
  const strokeWidth = useBoardStore((s) => s.strokeWidth);
  const setStrokeWidth = useBoardStore((s) => s.setStrokeWidth);
  const stickyColor = useBoardStore((s) => s.stickyColor);
  const isDarkMode = useBoardStore((s) => s.isDarkMode);
  const notebookPaperSize = useBoardStore((s) => s.notebookPaperSize);
  const camera = useBoardStore((s) => s.camera);
  const setCamera = useBoardStore((s) => s.setCamera);
  const virtualTools = useBoardStore((s) => s.virtualTools);
  const toggleVirtualTool = useBoardStore((s) => s.toggleVirtualTool);
  const addToast = useBoardStore((s) => s.addToast);

  const [activePopover, setActivePopover] = useState<ActivePopover>(null);
  const [popoverLeft, setPopoverLeft] = useState<number>(16);

  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!activePopover) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setActivePopover(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActivePopover(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [activePopover]);

  const openOrTogglePopover = useCallback(
    (id: Exclude<ActivePopover, null>, anchorEl: HTMLElement) => {
      if (activePopover === id) {
        setActivePopover(null);
        return;
      }
      const rect = anchorEl.getBoundingClientRect();
      const width = POPOVER_WIDTHS[id];
      const viewW = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const desiredLeft = rect.left + rect.width / 2 - width / 2;
      const clampedLeft = Math.max(12, Math.min(viewW - width - 12, desiredLeft));
      setPopoverLeft(Math.round(clampedLeft));
      setActivePopover(id);
    },
    [activePopover]
  );

  const handlePrimaryToolClick = (
    tool: ToolType,
    popoverId: Exclude<ActivePopover, null> | null,
    anchorEl: HTMLElement
  ) => {
    if (currentTool === tool && popoverId) {
      openOrTogglePopover(popoverId, anchorEl);
      return;
    }
    setCurrentTool(tool);
    setActivePopover(null);
  };

  const handleQuickInkClick = (hex: string) => {
    setColor(hex);
    const isShape =
      currentTool === 'line' ||
      currentTool === 'arrow' ||
      currentTool === 'rectangle' ||
      currentTool === 'ellipse' ||
      currentTool === 'diamond' ||
      currentTool === 'triangle' ||
      currentTool === 'text';
    if (!isShape && currentTool !== 'pen') {
      setCurrentTool('pen');
    }
    setActivePopover(null);
  };

  const handleQuickHighlighterClick = (hex: string) => {
    setHighlighterColor(hex);
    if (currentTool !== 'highlighter') {
      setCurrentTool('highlighter');
    }
    setActivePopover(null);
  };

  const handleZoomIn = () => {
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    setCamera((prev) => {
      const next = zoomCameraAtPoint(prev, prev.zoom * 1.2, cx, cy);
      if (boardType === 'notebook') {
        const config = getNotebookConfig(notebookPaperSize, language);
        const totalPages = computeTotalNotebookPages(elements, next, window.innerHeight, config);
        return clampNotebookCamera(next, { width: window.innerWidth, height: window.innerHeight }, config, totalPages);
      }
      return next;
    });
  };

  const handleZoomOut = () => {
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    setCamera((prev) => {
      const next = zoomCameraAtPoint(prev, prev.zoom / 1.2, cx, cy);
      if (boardType === 'notebook') {
        const config = getNotebookConfig(notebookPaperSize, language);
        const totalPages = computeTotalNotebookPages(elements, next, window.innerHeight, config);
        return clampNotebookCamera(next, { width: window.innerWidth, height: window.innerHeight }, config, totalPages);
      }
      return next;
    });
  };

  const handleResetZoom = () => {
    if (boardType === 'notebook') {
      const config = getNotebookConfig(notebookPaperSize, language);
      setCamera(getNotebookFitCamera({ width: window.innerWidth, height: window.innerHeight }, config));
      return;
    }
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    setCamera((prev) => zoomCameraAtPoint(prev, 1, cx, cy));
  };

  const handleFitToScreen = () => {
    if (boardType === 'notebook') {
      const config = getNotebookConfig(notebookPaperSize, language);
      setCamera(getNotebookFitCamera({ width: window.innerWidth, height: window.innerHeight }, config));
      return;
    }
    setCamera(computeFitCamera(elements, window.innerWidth, window.innerHeight, 100));
  };

  const canUndo = historyIndex > 0;
  const canRedo = historyIndex < historyLength - 1;
  const zoomPercent = Math.round(camera.zoom * 100);

  const quickInkColors = getQuickInkColors(language);
  const quickHighlighterColors = getQuickHighlighterColors(language);
  const quickWidths = getQuickStrokeWidths(language);
  const shapeTools = getShapeTools(language);

  const activeShapeDef =
    shapeTools.find((s) => s.id === (shapeTools.some((t) => t.id === currentTool) ? currentTool : lastShapeTool)) ||
    shapeTools[0];
  const ActiveShapeIcon = activeShapeDef.icon;
  const isAnyShapeToolActive = shapeTools.some((s) => s.id === currentTool);

  const resolvedPenInk =
    isDarkMode && color.toLowerCase() === '#1e293b' ? '#f1f5f9' : color;
  const penBadgeLight = isLightHex(resolvedPenInk);

  const activeVirtualCount = (
    ['ruler', 'setSquare', 'protractor', 'compass'] as const
  ).filter((k) => virtualTools[k].active).length;

  const toolButtonClass = (active: boolean) =>
    `w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors duration-150 cursor-pointer ${
      active
        ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
        : 'text-slate-600 dark:text-slate-300 hover:bg-[#f4f4f5] dark:hover:bg-[#232325] hover:text-slate-900 dark:hover:text-slate-100'
    }`;

  return (
    <header
      ref={containerRef}
      role="banner"
      aria-label={t('Thanh công cụ bảng trắng', 'Whiteboard toolbar')}
      className="pointer-events-none absolute top-0 inset-x-0 z-30"
    >
      {/* Slim single-row docked studio bar (44px) */}
      <div
        data-testid="unified-capsule-bar"
        className="pointer-events-auto h-11 w-full bg-white dark:bg-[#19191b] border-b border-black/[0.08] dark:border-white/[0.08] px-2 sm:px-3 flex items-center justify-between gap-2 text-slate-900 dark:text-slate-100 overflow-x-auto scrollbar-none"
      >
        {/* Left zone: Home, Board settings, History, Title */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onHomeClick}
            title={t('Về trang chủ', 'Return home')}
            aria-label={t('Về trang chủ', 'Return home')}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-[#f4f4f5] dark:hover:bg-[#232325] hover:text-slate-900 dark:hover:text-slate-100 transition-colors duration-150 shrink-0 cursor-pointer"
          >
            <Home className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <button
            type="button"
            onClick={(e) => openOrTogglePopover('board', e.currentTarget)}
            aria-expanded={activePopover === 'board'}
            title={t('Nền bảng, giao diện và tệp', 'Background, theme, and file')}
            aria-label={t('Cài đặt bảng và tệp', 'Board and file settings')}
            className={toolButtonClass(activePopover === 'board')}
          >
            <SlidersHorizontal className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <div className="h-4 w-px bg-black/[0.08] dark:bg-white/[0.1] mx-0.5 shrink-0" />

          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            title={t('Hoàn tác (Ctrl+Z)', 'Undo (Ctrl+Z)')}
            aria-label={t('Hoàn tác', 'Undo')}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-[#f4f4f5] dark:hover:bg-[#232325] disabled:opacity-30 disabled:hover:bg-transparent transition-colors duration-150 shrink-0 cursor-pointer"
          >
            <Undo2 className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <button
            type="button"
            onClick={redo}
            disabled={!canRedo}
            title={t('Làm lại (Ctrl+Shift+Z)', 'Redo (Ctrl+Shift+Z)')}
            aria-label={t('Làm lại', 'Redo')}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-[#f4f4f5] dark:hover:bg-[#232325] disabled:opacity-30 disabled:hover:bg-transparent transition-colors duration-150 shrink-0 cursor-pointer"
          >
            <Redo2 className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <input
            type="text"
            aria-label={
              boardType === 'notebook'
                ? t('Tên sổ ghi chép', 'Notebook name')
                : t('Tên bảng trắng', 'Board name')
            }
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={
              boardType === 'notebook'
                ? t('Tên sổ ghi chép', 'Notebook title')
                : t('Tên bảng', 'Board title')
            }
            className="hidden xl:block h-8 w-28 2xl:w-36 px-2 rounded-lg bg-transparent hover:bg-[#f4f4f5] dark:hover:bg-[#232325] focus:bg-[#f4f4f5] dark:focus:bg-[#232325] text-[13px] font-medium text-slate-900 dark:text-slate-100 outline-none truncate transition-colors duration-150"
          />
        </div>

        {/* Center zone: Direct 1-tap writing, ink swatches, widths, smart shape, ruler & tools */}
        <div className="flex items-center gap-1 shrink-0">
          {/* Active Pen circular nib button (1 click selects pen, 2nd click opens Pen popover) */}
          <button
            type="button"
            data-testid="tool-pen-button"
            onClick={(e) => handlePrimaryToolClick('pen', 'pen', e.currentTarget)}
            aria-pressed={currentTool === 'pen'}
            aria-expanded={activePopover === 'pen'}
            title={t('Bút vẽ (P) — Bấm lần nữa để chọn ngòi, màu và cỡ nét', 'Pen (P) — Click again for nibs, colors, and size')}
            aria-label={t('Bút vẽ', 'Pen')}
            style={{ backgroundColor: resolvedPenInk }}
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-[transform,box-shadow] duration-150 active:scale-[0.97] cursor-pointer ${
              penBadgeLight
                ? 'text-slate-900 border border-black/20'
                : 'text-white border border-black/10 dark:border-white/20'
            } ${
              currentTool === 'pen'
                ? 'ring-2 ring-[#1d5fbf] dark:ring-[#669df6] ring-offset-2 ring-offset-white dark:ring-offset-[#19191b]'
                : 'opacity-80 hover:opacity-100'
            }`}
          >
            <PenNibIcon styleId={penStyle} className="w-4 h-4" />
          </button>

          {/* 1-tap Quick Ink Swatches */}
          <div
            className="hidden sm:flex items-center gap-0.5 pl-0.5 shrink-0"
            role="group"
            aria-label={t('Màu mực nhanh', 'Quick ink colors')}
          >
            {quickInkColors.map((swatch) => {
              const displayHex =
                isDarkMode && swatch.hex === '#1e293b' ? '#f1f5f9' : swatch.hex;
              const isActiveInk =
                color.toLowerCase() === swatch.hex.toLowerCase() &&
                (currentTool === 'pen' || isAnyShapeToolActive || currentTool === 'text');
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  onClick={() => handleQuickInkClick(swatch.hex)}
                  title={swatch.label}
                  aria-label={swatch.label}
                  aria-pressed={isActiveInk}
                  className="w-6 h-8 rounded-md flex items-center justify-center hover:bg-[#f4f4f5] dark:hover:bg-[#232325] transition-colors duration-150 cursor-pointer"
                >
                  <span
                    className={`w-3.5 h-3.5 rounded-full block border border-black/10 dark:border-white/15 ${
                      isActiveInk
                        ? 'ring-2 ring-slate-900 dark:ring-slate-100 ring-offset-1 ring-offset-white dark:ring-offset-[#19191b]'
                        : ''
                    }`}
                    style={{ backgroundColor: displayHex }}
                  />
                </button>
              );
            })}
          </div>

          <div className="h-4 w-px bg-black/[0.08] dark:bg-white/[0.1] mx-0.5 shrink-0" />

          {/* Highlighter button + 1-tap Highlighter dots */}
          <button
            type="button"
            data-testid="tool-highlighter-button"
            onClick={(e) => handlePrimaryToolClick('highlighter', 'highlighter', e.currentTarget)}
            aria-pressed={currentTool === 'highlighter'}
            aria-expanded={activePopover === 'highlighter'}
            title={t('Bút dạ quang (M)', 'Highlighter (M)')}
            aria-label={t('Bút dạ quang', 'Highlighter')}
            className={`relative ${toolButtonClass(currentTool === 'highlighter')}`}
          >
            <Highlighter className="w-4 h-4" strokeWidth={1.5} />
            <span
              aria-hidden="true"
              className="absolute bottom-1 inset-x-2 h-[2.5px] rounded-full"
              style={{ backgroundColor: highlighterColor }}
            />
          </button>

          <div
            className="hidden xl:flex items-center gap-0.5 shrink-0"
            role="group"
            aria-label={t('Màu dạ quang nhanh', 'Quick highlighter colors')}
          >
            {quickHighlighterColors.map((swatch) => {
              const isActiveHl =
                currentTool === 'highlighter' &&
                highlighterColor.toLowerCase() === swatch.hex.toLowerCase();
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  onClick={() => handleQuickHighlighterClick(swatch.hex)}
                  title={`${t('Dạ quang', 'Highlighter')}: ${swatch.label}`}
                  aria-label={`${t('Dạ quang', 'Highlighter')}: ${swatch.label}`}
                  className="w-6 h-8 rounded-md flex items-center justify-center hover:bg-[#f4f4f5] dark:hover:bg-[#232325] transition-colors duration-150 cursor-pointer"
                >
                  <span
                    className={`w-4 h-4 rounded-full block border border-black/10 ${
                      isActiveHl
                        ? 'ring-2 ring-[#1d5fbf] ring-offset-1 ring-offset-white dark:ring-offset-[#19191b]'
                        : ''
                    }`}
                    style={{ backgroundColor: swatch.hex }}
                  />
                </button>
              );
            })}
          </div>

          {/* 1-tap Quick Stroke Width Dots */}
          <div
            className="hidden xl:flex items-center gap-0.5 pl-0.5 shrink-0"
            role="group"
            aria-label={t('Cỡ nét nhanh', 'Quick stroke widths')}
          >
            {quickWidths.map((w) => {
              const active = strokeWidth === w.value;
              return (
                <button
                  key={w.value}
                  type="button"
                  onClick={() => setStrokeWidth(w.value)}
                  title={`${t('Cỡ nét', 'Stroke width')}: ${w.label} (${w.value}px)`}
                  aria-label={`${t('Cỡ nét', 'Stroke width')} ${w.value}px`}
                  aria-pressed={active}
                  className={`w-6 h-8 rounded-md flex items-center justify-center transition-colors duration-150 cursor-pointer ${
                    active
                      ? 'bg-[#f4f4f5] dark:bg-[#232325] text-slate-900 dark:text-slate-100 ring-1 ring-black/15 dark:ring-white/20'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-[#f4f4f5] dark:hover:bg-[#232325]'
                  }`}
                >
                  <span
                    className="rounded-full bg-current block"
                    style={{ width: w.dot, height: w.dot }}
                  />
                </button>
              );
            })}
          </div>

          <div className="h-4 w-px bg-black/[0.08] dark:bg-white/[0.1] mx-0.5 shrink-0" />

          {/* Smart Hold-to-Shape toggle (quiet subtle highlight so active tool remains primary) */}
          <button
            type="button"
            data-testid="toggle-auto-shape-button"
            onClick={() => {
              const next = !autoShapeEnabled;
              setAutoShapeEnabled(next);
              addToast(
                next
                  ? t('Đã bật tự nắn hình (giữ cuối nét 0.4s)', 'Smart shape snap enabled (hold at stroke end)')
                  : t('Đã tắt tự nắn hình', 'Smart shape snap disabled'),
                'info'
              );
            }}
            aria-pressed={autoShapeEnabled}
            title={t(
              'Tự nắn hình khi giữ yên cuối nét (đoạn thẳng, tròn, chữ nhật, tam giác)',
              'Smart shape snap when holding at stroke end'
            )}
            aria-label={t('Tự nắn hình thông minh', 'Smart shape snap')}
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors duration-150 cursor-pointer ${
              autoShapeEnabled
                ? 'bg-[#1d5fbf]/10 text-[#1d5fbf] border border-[#1d5fbf]/25 dark:bg-[#2a6fd1]/20 dark:text-[#669df6] dark:border-[#669df6]/30'
                : 'text-slate-600 dark:text-slate-300 hover:bg-[#f4f4f5] dark:hover:bg-[#232325]'
            }`}
          >
            <SmartShapeIcon className="w-4 h-4" />
          </button>

          {/* 1-tap Virtual Ruler toggle + split caret for other drafting instruments */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              data-testid="quick-ruler-button"
              onClick={() => toggleVirtualTool('ruler')}
              aria-pressed={virtualTools.ruler.active}
              title={t('Bật hoặc tắt thước kẻ cm', 'Toggle cm ruler')}
              aria-label={t('Thước kẻ cm', 'cm ruler')}
              className={`w-8 h-8 rounded-l-lg flex items-center justify-center transition-colors duration-150 cursor-pointer ${
                activeVirtualCount > 0
                  ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-[#f4f4f5] dark:hover:bg-[#232325]'
              }`}
            >
              <Ruler className="w-4 h-4" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={(e) => openOrTogglePopover('ruler', e.currentTarget)}
              aria-expanded={activePopover === 'ruler'}
              title={t('Thêm thước đo vẽ (ê-ke, thước đo độ, compa)', 'More drafting tools (Set square, Protractor, Compass)')}
              aria-label={t('Thêm dụng cụ đo vẽ', 'More drafting tools')}
              className={`w-4 h-8 rounded-r-lg flex items-center justify-center transition-colors duration-150 cursor-pointer ${
                activeVirtualCount > 0
                  ? 'bg-[#174ea1] text-white dark:bg-[#1d5fbf]'
                  : 'text-slate-400 hover:bg-[#f4f4f5] dark:hover:bg-[#232325] hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              <ChevronDown className="w-3 h-3" strokeWidth={1.5} />
            </button>
          </div>

          {/* Shapes & Line button + popover */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              data-testid="tool-shapes-button"
              onClick={(e) => handlePrimaryToolClick(activeShapeDef.id, 'shapes', e.currentTarget)}
              aria-pressed={isAnyShapeToolActive}
              title={`${activeShapeDef.label} (${activeShapeDef.shortcut})`}
              aria-label={activeShapeDef.label}
              className={`w-8 h-8 rounded-l-lg flex items-center justify-center transition-colors duration-150 cursor-pointer ${
                isAnyShapeToolActive
                  ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-[#f4f4f5] dark:hover:bg-[#232325]'
              }`}
            >
              <ActiveShapeIcon className="w-4 h-4" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={(e) => openOrTogglePopover('shapes', e.currentTarget)}
              aria-expanded={activePopover === 'shapes'}
              title={t('Chọn hình khối và kiểu nét', 'Choose shape and line style')}
              aria-label={t('Chọn hình khối', 'Choose shape')}
              className={`w-4 h-8 rounded-r-lg flex items-center justify-center transition-colors duration-150 cursor-pointer ${
                isAnyShapeToolActive
                  ? 'bg-[#174ea1] text-white dark:bg-[#1d5fbf]'
                  : 'text-slate-400 hover:bg-[#f4f4f5] dark:hover:bg-[#232325] hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              <ChevronDown className="w-3 h-3" strokeWidth={1.5} />
            </button>
          </div>

          {/* Eraser */}
          <button
            type="button"
            data-testid="tool-eraser-button"
            onClick={(e) => handlePrimaryToolClick('eraser', 'eraser', e.currentTarget)}
            aria-pressed={currentTool === 'eraser'}
            aria-expanded={activePopover === 'eraser'}
            title={t('Tẩy (E) — Bấm lần nữa để chọn kiểu tẩy', 'Eraser (E) — Click again for options')}
            aria-label={t('Tẩy', 'Eraser')}
            className={toolButtonClass(currentTool === 'eraser')}
          >
            <Eraser className="w-4 h-4" strokeWidth={1.5} />
          </button>

          {/* Select & Lasso */}
          <button
            type="button"
            data-testid="tool-select-button"
            onClick={() => {
              setCurrentTool('select');
              setActivePopover(null);
            }}
            aria-pressed={currentTool === 'select'}
            title={t('Con trỏ chọn (V)', 'Select (V)')}
            aria-label={t('Chọn', 'Select')}
            className={toolButtonClass(currentTool === 'select')}
          >
            <MousePointer2 className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <button
            type="button"
            data-testid="tool-lasso-button"
            onClick={() => {
              setCurrentTool('lasso');
              setActivePopover(null);
            }}
            aria-pressed={currentTool === 'lasso'}
            title={t('Chọn tự do khoanh vùng (Q)', 'Lasso selection (Q)')}
            aria-label={t('Chọn tự do', 'Lasso selection')}
            className={toolButtonClass(currentTool === 'lasso')}
          >
            <Lasso className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <button
            type="button"
            data-testid="tool-hand-button"
            onClick={() => {
              setCurrentTool('hand');
              setActivePopover(null);
            }}
            aria-pressed={currentTool === 'hand'}
            title={t('Kéo bảng (H hoặc giữ Space)', 'Pan canvas (H or hold Space)')}
            aria-label={t('Kéo bảng', 'Pan canvas')}
            className={`hidden xl:flex ${toolButtonClass(currentTool === 'hand')}`}
          >
            <Hand className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <div className="h-4 w-px bg-black/[0.08] dark:bg-white/[0.1] mx-0.5 shrink-0" />

          {/* Text, Sticky, Insert, Laser */}
          <button
            type="button"
            data-testid="tool-text-button"
            onClick={(e) => handlePrimaryToolClick('text', 'text', e.currentTarget)}
            aria-pressed={currentTool === 'text'}
            aria-expanded={activePopover === 'text'}
            title={t('Văn bản (T) — Bấm lần nữa để chỉnh cỡ và kiểu chữ', 'Text (T) — Click again for typography')}
            aria-label={t('Văn bản', 'Text')}
            className={toolButtonClass(currentTool === 'text')}
          >
            <Type className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <button
            type="button"
            data-testid="tool-sticky-button"
            onClick={(e) => handlePrimaryToolClick('sticky', 'sticky', e.currentTarget)}
            aria-pressed={currentTool === 'sticky'}
            aria-expanded={activePopover === 'sticky'}
            title={t('Ghi chú dán (S)', 'Sticky note (S)')}
            aria-label={t('Ghi chú dán', 'Sticky note')}
            className={`relative ${toolButtonClass(currentTool === 'sticky')}`}
          >
            <StickyNote className="w-4 h-4" strokeWidth={1.5} />
            <span
              aria-hidden="true"
              className="absolute bottom-1 right-1 w-2 h-2 rounded-full ring-1 ring-white dark:ring-[#19191b]"
              style={{ backgroundColor: stickyColor }}
            />
          </button>

          <button
            type="button"
            data-testid="tool-insert-button"
            onClick={(e) => openOrTogglePopover('insert', e.currentTarget)}
            aria-expanded={activePopover === 'insert'}
            title={t('Chèn ảnh, PDF, Word, công thức toán', 'Insert image, PDF, Word, formula')}
            aria-label={t('Chèn nội dung', 'Insert content')}
            className={toolButtonClass(activePopover === 'insert')}
          >
            <PlusSquare className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <button
            type="button"
            data-testid="tool-laser-button"
            onClick={() => {
              setCurrentTool('laser');
              setActivePopover(null);
            }}
            aria-pressed={currentTool === 'laser'}
            title={t('Bút tia laser trình chiếu (L)', 'Laser pointer (L)')}
            aria-label={t('Bút tia laser', 'Laser pointer')}
            className={toolButtonClass(currentTool === 'laser')}
          >
            <Wand2 className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* Right zone: Math panel (when math), Zoom, Drive, Export, Focus */}
        <div className="flex items-center gap-1 shrink-0">
          {boardType === 'math' && onToggleMathPanel && (
            <button
              type="button"
              onClick={onToggleMathPanel}
              aria-pressed={isMathPanelOpen}
              title={t('Bật hoặc tắt bảng toán học', 'Toggle math panel')}
              aria-label={t('Bảng toán học', 'Math panel')}
              className={toolButtonClass(isMathPanelOpen)}
            >
              <Sigma className="w-4 h-4" strokeWidth={1.5} />
            </button>
          )}

          <button
            type="button"
            onClick={(e) => openOrTogglePopover('zoom', e.currentTarget)}
            aria-expanded={activePopover === 'zoom'}
            title={t('Tỷ lệ thu phóng (Ctrl 0 đặt lại 100%)', 'Zoom level (Ctrl 0 resets)')}
            aria-label={t(`Tỷ lệ ${zoomPercent}%`, `Zoom ${zoomPercent}%`)}
            className="h-8 px-2 rounded-lg text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 hover:bg-[#f4f4f5] dark:hover:bg-[#232325] transition-colors duration-150 shrink-0 cursor-pointer"
          >
            {zoomPercent}%
          </button>

          <button
            type="button"
            onClick={onDriveClick}
            title={
              !isDriveConnected
                ? t('Lưu lên Google Drive', 'Save to Google Drive')
                : syncStatus === 'saving'
                ? t('Đang đồng bộ Drive', 'Syncing to Drive')
                : syncStatus === 'saved'
                ? t('Đã lưu trên Drive', 'Saved to Drive')
                : 'Google Drive'
            }
            aria-label={t('Google Drive', 'Google Drive')}
            className="w-8 h-8 rounded-lg hidden sm:flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-[#f4f4f5] dark:hover:bg-[#232325] transition-colors duration-150 shrink-0 cursor-pointer"
          >
            {isDriveConnected && syncStatus === 'saving' ? (
              <Loader2 className="w-4 h-4 animate-spin text-slate-500" strokeWidth={1.5} />
            ) : isDriveConnected && syncStatus === 'saved' ? (
              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
            ) : (
              <Cloud className="w-4 h-4" strokeWidth={1.5} />
            )}
          </button>

          <button
            type="button"
            onClick={onExportClick}
            title={t('Xuất ảnh PNG hoặc PDF', 'Export PNG or PDF')}
            aria-label={t('Xuất tệp', 'Export')}
            className="w-8 h-8 rounded-lg hidden sm:flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-[#f4f4f5] dark:hover:bg-[#232325] transition-colors duration-150 shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <button
            type="button"
            onClick={onToggleFocusMode}
            title={t('Ẩn thanh công cụ để tập trung viết (F)', 'Hide toolbar for focus mode (F)')}
            aria-label={t('Chế độ tập trung', 'Focus mode')}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-[#f4f4f5] dark:hover:bg-[#232325] transition-colors duration-150 shrink-0 cursor-pointer"
          >
            <Eye className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {/* Anchored popover rendered outside overflow-x container so it never clips */}
      {activePopover && (
        <div
          className="pointer-events-auto fixed top-12 z-40"
          style={{ left: popoverLeft }}
        >
          {activePopover === 'pen' && (
            <PenPopover
              onClose={() => setActivePopover(null)}
              onSelectEyedropper={() => setCurrentTool('eyedropper')}
            />
          )}
          {activePopover === 'highlighter' && <HighlighterPopover />}
          {activePopover === 'eraser' && <EraserPopover />}
          {activePopover === 'shapes' && (
            <ShapesPopover
              onSelectShape={(tool) => {
                setCurrentTool(tool);
                setActivePopover(null);
              }}
            />
          )}
          {activePopover === 'ruler' && <RulerToolsPopover />}
          {activePopover === 'text' && <TextStylePopover />}
          {activePopover === 'sticky' && <StickyPopover />}
          {activePopover === 'insert' && (
            <InsertPopover
              onTriggerImageUpload={onTriggerImageUpload}
              onClose={() => setActivePopover(null)}
            />
          )}
          {activePopover === 'board' && (
            <BoardSettingsPopover
              boardType={boardType}
              isDriveConnected={isDriveConnected}
              syncStatus={syncStatus}
              onDriveClick={onDriveClick}
              onExportClick={onExportClick}
              onClose={() => setActivePopover(null)}
            />
          )}
          {activePopover === 'zoom' && (
            <ZoomPopover
              zoomPercent={zoomPercent}
              onZoomIn={handleZoomIn}
              onZoomOut={handleZoomOut}
              onResetZoom={handleResetZoom}
              onFitToScreen={handleFitToScreen}
            />
          )}
        </div>
      )}
    </header>
  );
};
