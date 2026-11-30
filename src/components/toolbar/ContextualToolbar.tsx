import React from 'react';
import { useBoardStore } from '../../store/useBoardStore';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpToLine,
  Bold,
  Copy,
  Eye,
  EyeOff,
  Group,
  Italic,
  Lock,
  PaintBucket,
  Pipette,
  Trash2,
  Ungroup,
  Unlock,
} from 'lucide-react';
import {
  BoardElement,
  PenStyle,
  ShapeElement,
  StrokeElement,
  StrokeLineStyle,
  TextElement,
  TextFontFamily,
} from '../../types/board';
import { getSelectedGroupSummary } from '../../engine/groupUtils';
import {
  clampStrokeWidth,
  MAX_STROKE_WIDTH,
  MIN_STROKE_WIDTH,
} from '../../engine/drawingUtils';
import {
  getHighlighterColors,
  getInkColors,
  getPenStyles,
  getStickyColors,
  getStrokeLineStyles,
  getStrokeWidths,
  getTextFontFamilies,
} from './toolbarConfig';
import { PenNibIcon } from './PenNibIcons';
import { useI18n } from '../../i18n/useI18n';

const FONT_SIZES = [
  { value: 14, label: 'S' },
  { value: 18, label: 'M' },
  { value: 24, label: 'L' },
  { value: 32, label: 'XL' },
];

export const ContextualToolbar: React.FC = () => {
  const { language, t } = useI18n();
  const selectedIds = useBoardStore((s) => s.selectedIds);
  const editingGroupId = useBoardStore((s) => s.editingGroupId);
  const elements = useBoardStore((s) => s.elements);
  const isDarkMode = useBoardStore((s) => s.isDarkMode);

  const updateSelectedElements = useBoardStore((s) => s.updateSelectedElements);
  const deleteSelected = useBoardStore((s) => s.deleteSelected);
  const duplicateSelected = useBoardStore((s) => s.duplicateSelected);
  const groupSelected = useBoardStore((s) => s.groupSelected);
  const ungroupSelected = useBoardStore((s) => s.ungroupSelected);
  const bringSelectedForward = useBoardStore((s) => s.bringSelectedForward);
  const sendSelectedBackward = useBoardStore((s) => s.sendSelectedBackward);
  const toggleLockSelected = useBoardStore((s) => s.toggleLockSelected);
  const setPreviewFileCardId = useBoardStore((s) => s.setPreviewFileCardId);

  const selectedElements = elements.filter((el) => selectedIds.includes(el.id));
  if (selectedElements.length === 0) {
    return null;
  }

  const primarySelected = selectedElements[0];
  const allLocked = selectedElements.every((el) => el.isLocked);
  const groupSummary = getSelectedGroupSummary(elements, selectedIds, editingGroupId);

  const inkColors = getInkColors(language);
  const highlighterColors = getHighlighterColors(language);
  const stickyColors = getStickyColors(language);
  const strokeWidths = getStrokeWidths(language);
  const penStyles = getPenStyles(language);
  const lineStyles = getStrokeLineStyles(language);
  const fontFamilies = getTextFontFamilies(language);

  const colorableElements = selectedElements.filter(
    (el): el is Extract<BoardElement, { color: string }> => 'color' in el
  );
  const strokeableElements = selectedElements.filter(
    (el): el is Extract<BoardElement, { strokeWidth: number }> => 'strokeWidth' in el
  );
  const penStrokeElements = selectedElements.filter(
    (el): el is StrokeElement => el.type === 'stroke'
  );
  const shapeElements = selectedElements.filter(
    (el): el is ShapeElement =>
      el.type === 'rectangle' ||
      el.type === 'ellipse' ||
      el.type === 'diamond' ||
      el.type === 'triangle' ||
      el.type === 'line' ||
      el.type === 'arrow'
  );
  const arrowElements = shapeElements.filter((el) => el.type === 'arrow');
  const fillableElements = shapeElements.filter(
    (el) =>
      el.type === 'rectangle' ||
      el.type === 'ellipse' ||
      el.type === 'diamond' ||
      el.type === 'triangle'
  );
  const textElements = selectedElements.filter((el): el is TextElement => el.type === 'text');
  const fontSizedElements = selectedElements.filter(
    (el): el is Extract<BoardElement, { fontSize: number }> =>
      el.type === 'text' || el.type === 'sticky' || el.type === 'formula'
  );

  const showStickyPalette =
    colorableElements.length > 0 && colorableElements.every((el) => el.type === 'sticky');
  const showHighlighterPalette =
    colorableElements.length > 0 && colorableElements.every((el) => el.type === 'highlighter');
  const showColorPalette = colorableElements.length > 0;
  const isSingleFileCard =
    selectedElements.length === 1 && primarySelected.type === 'file-card';
  const isSingleReveal =
    selectedElements.length === 1 && primarySelected.type === 'reveal';

  const palette = showStickyPalette
    ? stickyColors
    : showHighlighterPalette
    ? highlighterColors
    : inkColors;

  const activeColor = colorableElements[0]?.color || '#1e293b';
  const activeStrokeWidth = strokeableElements[0]?.strokeWidth ?? 4;
  const activeFontSize = fontSizedElements[0]?.fontSize ?? 18;
  const activeFill = fillableElements[0]?.fillColor || 'transparent';
  const activePenStyle = penStrokeElements[0]?.penStyle;
  const activeLineStyle: StrokeLineStyle =
    shapeElements[0]?.strokeStyle ?? (shapeElements[0]?.dashed ? 'dashed' : 'solid');
  const activeArrowEndStyle = arrowElements[0]?.arrowEndStyle ?? 'single';
  const primaryText = textElements[0];

  const handleColorPick = (hex: string) => {
    updateSelectedElements((el: BoardElement) => {
      if ('color' in el) {
        const nextEl = { ...el, color: hex } as BoardElement;
        if (
          (nextEl.type === 'rectangle' ||
            nextEl.type === 'ellipse' ||
            nextEl.type === 'diamond' ||
            nextEl.type === 'triangle') &&
          nextEl.fillColor &&
          nextEl.fillColor !== 'transparent'
        ) {
          const alphaSuffix = nextEl.fillColor.length === 9 ? nextEl.fillColor.slice(7) : '22';
          nextEl.fillColor = `${hex}${alphaSuffix}`;
        }
        return nextEl;
      }
      return el;
    }, true);
  };

  const handleStrokePick = (w: number) => {
    updateSelectedElements(
      (el) => ('strokeWidth' in el ? ({ ...el, strokeWidth: w } as BoardElement) : el),
      true
    );
  };

  const handlePenStylePick = (style: PenStyle) => {
    updateSelectedElements(
      (el) => (el.type === 'stroke' ? { ...el, penStyle: style } : el),
      true
    );
  };

  const handleLineStylePick = (style: StrokeLineStyle) => {
    updateSelectedElements(
      (el) =>
        el.type === 'rectangle' ||
        el.type === 'ellipse' ||
        el.type === 'diamond' ||
        el.type === 'triangle' ||
        el.type === 'line' ||
        el.type === 'arrow'
          ? { ...el, strokeStyle: style, dashed: style === 'dashed' }
          : el,
      true
    );
  };

  const handleCycleFill = () => {
    const nextFill =
      !activeFill || activeFill === 'transparent'
        ? `${activeColor}22`
        : activeFill.endsWith('22')
        ? `${activeColor}55`
        : 'transparent';
    updateSelectedElements(
      (el) =>
        el.type === 'rectangle' ||
        el.type === 'ellipse' ||
        el.type === 'diamond' ||
        el.type === 'triangle'
          ? { ...el, fillColor: nextFill }
          : el,
      true
    );
  };

  const handleFontSizePick = (size: number) => {
    updateSelectedElements(
      (el) => ('fontSize' in el ? ({ ...el, fontSize: size } as BoardElement) : el),
      true
    );
  };

  const handleCycleFontFamily = () => {
    const curr = primaryText?.fontFamily ?? 'sans';
    const order: TextFontFamily[] = ['sans', 'serif', 'mono'];
    const next = order[(order.indexOf(curr) + 1) % order.length];
    updateSelectedElements(
      (el) => (el.type === 'text' ? { ...el, fontFamily: next } : el),
      true
    );
  };

  const isPresetColor = palette.some(
    (item) => item.hex.toLowerCase() === activeColor.toLowerCase()
  );
  const resolvedActiveInk =
    isDarkMode && activeColor.toLowerCase() === '#1e293b' ? '#f1f5f9' : activeColor;
  const liveNibPreviewSize = Math.min(Math.max(activeStrokeWidth * 1.15, 4), 18);

  return (
    <div
      role="toolbar"
      aria-label={t('Thanh công cụ đối tượng được chọn', 'Selected object toolbar')}
      data-testid="contextual-toolbar"
      className="absolute bottom-4 left-1/2 -translate-x-1/2 z-25 max-w-[calc(100vw-24px)] flex items-center gap-1.5 bg-white dark:bg-[#19191b] px-2.5 py-1.5 rounded-xl shadow-[0_8px_24px_rgba(0,0,0,0.08)] dark:shadow-none border border-black/[0.08] dark:border-white/[0.1] text-slate-800 dark:text-slate-100 overflow-x-auto scrollbar-none"
    >
      {showColorPalette && (
        <div
          className="flex items-center gap-1.5 shrink-0"
          role="group"
          aria-label={t('Bảng màu', 'Color palette')}
        >
          {palette.map((item) => {
            const swatchBg =
              isDarkMode && item.hex === '#1e293b' ? '#f1f5f9' : item.hex;
            const isSelected = activeColor.toLowerCase() === item.hex.toLowerCase();
            return (
              <button
                type="button"
                key={item.hex}
                onClick={() => handleColorPick(item.hex)}
                title={item.label}
                aria-label={t(`Màu ${item.label}`, `Color ${item.label}`)}
                aria-pressed={isSelected}
                style={{ backgroundColor: swatchBg }}
                className={`w-6 h-6 rounded-full border border-black/15 dark:border-white/15 transition-shadow duration-150 shrink-0 cursor-pointer ${
                  isSelected
                    ? 'ring-2 ring-[#1d5fbf] dark:ring-[#669df6] ring-offset-2 ring-offset-white dark:ring-offset-[#19191b]'
                    : 'hover:ring-2 hover:ring-slate-300 dark:hover:ring-slate-600'
                }`}
              />
            );
          })}

          <label
            title={t('Chọn màu tùy chỉnh', 'Choose custom color')}
            className={`relative w-6 h-6 rounded-full flex items-center justify-center cursor-pointer border border-slate-300 dark:border-slate-600 transition-shadow duration-150 shrink-0 ${
              !isPresetColor
                ? 'ring-2 ring-[#1d5fbf] dark:ring-[#669df6] ring-offset-2 ring-offset-white dark:ring-offset-[#19191b]'
                : 'hover:ring-2 hover:ring-slate-300 dark:hover:ring-slate-600 bg-[#f4f4f5] dark:bg-[#232325] text-slate-600 dark:text-slate-300'
            }`}
            style={!isPresetColor ? { backgroundColor: resolvedActiveInk } : undefined}
          >
            <input
              type="color"
              value={/^#[0-9a-f]{6}$/i.test(activeColor) ? activeColor : '#1d5fbf'}
              onChange={(e) => handleColorPick(e.target.value)}
              aria-label={t('Chọn màu tùy chỉnh', 'Choose custom color')}
              className="sr-only"
            />
            {isPresetColor && <Pipette className="w-3 h-3" strokeWidth={1.5} aria-hidden="true" />}
          </label>
        </div>
      )}

      {strokeableElements.length > 0 && (
        <>
          {showColorPalette && (
            <div className="h-5 w-px bg-black/[0.08] dark:bg-white/[0.1] shrink-0 mx-0.5" />
          )}
          <div
            className="flex items-center gap-1 shrink-0"
            role="group"
            aria-label={t('Độ dày nét nhanh', 'Quick stroke widths')}
          >
            {strokeWidths.map((w) => {
              const isSelected = activeStrokeWidth === w.value;
              return (
                <button
                  type="button"
                  key={w.value}
                  onClick={() => handleStrokePick(w.value)}
                  title={`${w.label} (${w.value}px)`}
                  aria-label={`${t('Cỡ nét', 'Stroke width')} ${w.label}`}
                  aria-pressed={isSelected}
                  className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors duration-150 shrink-0 cursor-pointer ${
                    isSelected
                      ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
                      : 'hover:bg-[#f4f4f5] dark:hover:bg-[#232325] text-slate-700 dark:text-slate-200'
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

          <div className="hidden md:flex items-center gap-2 pl-1 shrink-0">
            <span
              aria-hidden="true"
              className="w-5 h-5 flex items-center justify-center shrink-0"
              title={`${activeStrokeWidth}px`}
            >
              <span
                className="rounded-full block transition-opacity duration-150"
                style={{
                  width: liveNibPreviewSize,
                  height: liveNibPreviewSize,
                  backgroundColor: resolvedActiveInk,
                  opacity: showHighlighterPalette ? 0.65 : 1,
                }}
              />
            </span>
            <input
              type="range"
              min={MIN_STROKE_WIDTH}
              max={MAX_STROKE_WIDTH}
              step={1}
              value={activeStrokeWidth}
              onChange={(e) => handleStrokePick(clampStrokeWidth(Number(e.target.value)))}
              aria-label={t('Thanh trượt độ dày nét', 'Stroke width slider')}
              className="w-20 h-1.5 accent-[#1d5fbf] cursor-pointer"
            />
            <span
              data-testid="stroke-width-readout"
              className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 w-8 text-right whitespace-nowrap shrink-0"
            >
              {activeStrokeWidth}px
            </span>
          </div>
        </>
      )}

      {penStrokeElements.length > 0 && (
        <>
          <div className="h-5 w-px bg-black/[0.08] dark:bg-white/[0.1] shrink-0 mx-0.5" />
          <div
            className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#f4f4f5] dark:bg-[#232325] shrink-0"
            role="group"
            aria-label={t('Kiểu ngòi bút', 'Pen nib style')}
          >
            {penStyles.map((ps) => {
              const isSelected = activePenStyle === ps.id;
              return (
                <button
                  type="button"
                  key={ps.id}
                  onClick={() => handlePenStylePick(ps.id)}
                  title={`${ps.label} — ${ps.desc}`}
                  aria-label={ps.label}
                  aria-pressed={isSelected}
                  className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors duration-150 cursor-pointer ${
                    isSelected
                      ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <PenNibIcon styleId={ps.id} className="w-4 h-4" />
                </button>
              );
            })}
          </div>
        </>
      )}

      {shapeElements.length > 0 && (
        <>
          <div className="h-5 w-px bg-black/[0.08] dark:bg-white/[0.1] shrink-0 mx-0.5" />
          <div
            className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#f4f4f5] dark:bg-[#232325] shrink-0"
            role="group"
            aria-label={t('Kiểu đường viền', 'Line style')}
          >
            {lineStyles.map((ls) => {
              const isSelected = activeLineStyle === ls.id;
              return (
                <button
                  type="button"
                  key={ls.id}
                  onClick={() => handleLineStylePick(ls.id)}
                  aria-pressed={isSelected}
                  className={`h-7 px-2 rounded-md text-xs font-medium whitespace-nowrap transition-colors duration-150 cursor-pointer ${
                    isSelected
                      ? 'bg-white dark:bg-[#19191b] text-slate-900 dark:text-slate-100 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {ls.label}
                </button>
              );
            })}
          </div>
        </>
      )}

      {arrowElements.length > 0 && (
        <button
          type="button"
          onClick={() =>
            updateSelectedElements(
              (el) =>
                el.type === 'arrow'
                  ? { ...el, arrowEndStyle: activeArrowEndStyle === 'double' ? 'single' : 'double' }
                  : el,
              true
            )
          }
          title={
            activeArrowEndStyle === 'double'
              ? t('Đang bật mũi tên hai chiều — bấm để đổi một chiều', 'Double arrow — click for single')
              : t('Đổi sang mũi tên hai chiều', 'Switch to double-headed arrow')
          }
          aria-pressed={activeArrowEndStyle === 'double'}
          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors duration-150 cursor-pointer ${
            activeArrowEndStyle === 'double'
              ? 'bg-[#1d5fbf]/12 text-[#1d5fbf] dark:bg-[#2a6fd1]/20 dark:text-[#669df6]'
              : 'hover:bg-[#f4f4f5] dark:hover:bg-[#232325] text-slate-700 dark:text-slate-200'
          }`}
        >
          {activeArrowEndStyle === 'double' ? (
            <ArrowLeftRight className="w-4 h-4" strokeWidth={1.5} />
          ) : (
            <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
          )}
        </button>
      )}

      {fillableElements.length > 0 && (
        <button
          type="button"
          onClick={handleCycleFill}
          title={
            activeFill === 'transparent'
              ? t('Tô nền nhạt', 'Tinted fill')
              : activeFill.endsWith('22')
              ? t('Tô nền đậm hơn', 'Stronger fill')
              : t('Bỏ màu nền', 'Remove fill')
          }
          aria-label={t('Chuyển kiểu tô nền', 'Cycle fill style')}
          aria-pressed={activeFill !== 'transparent'}
          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors duration-150 cursor-pointer ${
            activeFill !== 'transparent'
              ? 'bg-[#1d5fbf]/12 text-[#1d5fbf] dark:bg-[#2a6fd1]/20 dark:text-[#669df6]'
              : 'hover:bg-[#f4f4f5] dark:hover:bg-[#232325] text-slate-700 dark:text-slate-200'
          }`}
        >
          <PaintBucket className="w-4 h-4" strokeWidth={1.5} />
        </button>
      )}

      {fontSizedElements.length > 0 && (
        <>
          <div className="h-5 w-px bg-black/[0.08] dark:bg-white/[0.1] shrink-0 mx-0.5" />
          <div className="flex items-center gap-0.5 shrink-0">
            {FONT_SIZES.map((fs) => {
              const isSelected = activeFontSize === fs.value;
              return (
                <button
                  type="button"
                  key={fs.value}
                  onClick={() => handleFontSizePick(fs.value)}
                  title={`${t('Cỡ chữ', 'Font size')} ${fs.label}`}
                  aria-label={`${t('Cỡ chữ', 'Font size')} ${fs.label}`}
                  aria-pressed={isSelected}
                  className={`h-7 px-2 text-xs font-medium rounded-lg transition-colors duration-150 cursor-pointer ${
                    isSelected
                      ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
                      : 'hover:bg-[#f4f4f5] dark:hover:bg-[#232325] text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {fs.label}
                </button>
              );
            })}
          </div>
        </>
      )}

      {textElements.length > 0 && primaryText && (
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() =>
              updateSelectedElements(
                (el) =>
                  el.type === 'text'
                    ? { ...el, fontWeight: primaryText.fontWeight === 'bold' ? 'normal' : 'bold' }
                    : el,
                true
              )
            }
            aria-pressed={primaryText.fontWeight === 'bold'}
            title={t('In đậm', 'Bold')}
            className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors duration-150 cursor-pointer ${
              primaryText.fontWeight === 'bold'
                ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
                : 'hover:bg-[#f4f4f5] dark:hover:bg-[#232325] text-slate-700 dark:text-slate-200'
            }`}
          >
            <Bold className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <button
            type="button"
            onClick={() =>
              updateSelectedElements(
                (el) =>
                  el.type === 'text'
                    ? { ...el, fontStyle: primaryText.fontStyle === 'italic' ? 'normal' : 'italic' }
                    : el,
                true
              )
            }
            aria-pressed={primaryText.fontStyle === 'italic'}
            title={t('In nghiêng', 'Italic')}
            className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors duration-150 cursor-pointer ${
              primaryText.fontStyle === 'italic'
                ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
                : 'hover:bg-[#f4f4f5] dark:hover:bg-[#232325] text-slate-700 dark:text-slate-200'
            }`}
          >
            <Italic className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <button
            type="button"
            onClick={() => {
              const curr = primaryText.textAlign ?? 'left';
              const next = curr === 'left' ? 'center' : curr === 'center' ? 'right' : 'left';
              updateSelectedElements(
                (el) => (el.type === 'text' ? { ...el, textAlign: next } : el),
                true
              );
            }}
            title={t('Đổi căn lề chữ', 'Cycle text alignment')}
            className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-[#f4f4f5] dark:hover:bg-[#232325] text-slate-700 dark:text-slate-200 transition-colors duration-150 cursor-pointer"
          >
            {primaryText.textAlign === 'center' ? (
              <AlignCenter className="w-4 h-4" strokeWidth={1.5} />
            ) : primaryText.textAlign === 'right' ? (
              <AlignRight className="w-4 h-4" strokeWidth={1.5} />
            ) : (
              <AlignLeft className="w-4 h-4" strokeWidth={1.5} />
            )}
          </button>

          <button
            type="button"
            onClick={handleCycleFontFamily}
            title={t('Đổi phông chữ', 'Cycle font family')}
            className="h-7 px-2 rounded-lg text-xs font-medium bg-[#f4f4f5] dark:bg-[#232325] hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors duration-150 cursor-pointer whitespace-nowrap"
          >
            {fontFamilies.find((f) => f.id === (primaryText.fontFamily ?? 'sans'))?.label}
          </button>
        </div>
      )}

      {isSingleFileCard && (
        <button
          type="button"
          onClick={() => setPreviewFileCardId(primarySelected.id)}
          className="h-8 flex items-center gap-1.5 px-3 rounded-lg bg-[#1d5fbf] hover:bg-[#174ea1] text-white text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Eye className="w-4 h-4" strokeWidth={1.5} />
          <span>{t('Xem và tải tệp', 'View or download file')}</span>
        </button>
      )}

      {isSingleReveal && primarySelected.type === 'reveal' && (
        <button
          type="button"
          data-testid="toggle-reveal-curtain-button"
          onClick={() =>
            updateSelectedElements(
              (el) => (el.type === 'reveal' ? { ...el, revealed: !el.revealed } : el),
              true
            )
          }
          className="h-8 flex items-center gap-1.5 px-3 rounded-lg bg-[#1d5fbf] hover:bg-[#174ea1] text-white text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
        >
          {primarySelected.revealed ? (
            <>
              <EyeOff className="w-4 h-4" strokeWidth={1.5} />
              <span>{t('Che lại', 'Hide solution')}</span>
            </>
          ) : (
            <>
              <Eye className="w-4 h-4" strokeWidth={1.5} />
              <span>{t('Mở lời giải', 'Reveal solution')}</span>
            </>
          )}
        </button>
      )}

      {(showColorPalette ||
        strokeableElements.length > 0 ||
        fontSizedElements.length > 0 ||
        isSingleFileCard ||
        isSingleReveal) && (
        <div className="h-5 w-px bg-black/[0.08] dark:bg-white/[0.1] shrink-0 mx-0.5" />
      )}

      {selectedElements.length > 1 && (
        <span
          data-testid="selection-count-label"
          className={`text-xs font-medium whitespace-nowrap tabular-nums shrink-0 px-1 ${
            groupSummary.isSingleGroup
              ? 'text-[#1d5fbf] dark:text-[#669df6]'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          {groupSummary.isSingleGroup
            ? t(`Nhóm (${selectedElements.length})`, `Group (${selectedElements.length})`)
            : t(`${selectedElements.length} mục`, `${selectedElements.length} items`)}
        </span>
      )}

      {(groupSummary.canGroup || groupSummary.canUngroup) && (
        <div className="flex items-center gap-1 shrink-0">
          {groupSummary.canGroup && (
            <button
              type="button"
              data-testid="group-selected-button"
              onClick={groupSelected}
              title={t('Nhóm các đối tượng (Ctrl+G)', 'Group objects (Ctrl+G)')}
              aria-label={t('Nhóm đối tượng', 'Group objects')}
              className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg bg-[#1d5fbf]/10 hover:bg-[#1d5fbf]/15 text-[#1d5fbf] dark:bg-[#2a6fd1]/20 dark:text-[#669df6] text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Group className="w-4 h-4" strokeWidth={1.5} />
              <span>{t('Nhóm', 'Group')}</span>
            </button>
          )}
          {groupSummary.canUngroup && (
            <button
              type="button"
              data-testid="ungroup-selected-button"
              onClick={ungroupSelected}
              title={t('Bỏ nhóm đối tượng (Ctrl+Shift+G)', 'Ungroup objects (Ctrl+Shift+G)')}
              aria-label={t('Bỏ nhóm đối tượng', 'Ungroup objects')}
              className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg bg-[#f4f4f5] dark:bg-[#232325] hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Ungroup className="w-4 h-4" strokeWidth={1.5} />
              <span>{t('Bỏ nhóm', 'Ungroup')}</span>
            </button>
          )}
        </div>
      )}

      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={bringSelectedForward}
          title={t('Đưa lên trên cùng', 'Bring to front')}
          aria-label={t('Đưa lên trên cùng', 'Bring to front')}
          className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-[#f4f4f5] dark:hover:bg-[#232325] text-slate-600 dark:text-slate-300 transition-colors duration-150 cursor-pointer"
        >
          <ArrowUpToLine className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button
          type="button"
          onClick={sendSelectedBackward}
          title={t('Đưa xuống dưới cùng', 'Send to back')}
          aria-label={t('Đưa xuống dưới cùng', 'Send to back')}
          className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-[#f4f4f5] dark:hover:bg-[#232325] text-slate-600 dark:text-slate-300 transition-colors duration-150 cursor-pointer"
        >
          <ArrowDownToLine className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button
          type="button"
          onClick={toggleLockSelected}
          title={allLocked ? t('Mở khóa vị trí', 'Unlock position') : t('Khóa vị trí', 'Lock position')}
          aria-label={
            allLocked ? t('Mở khóa vị trí', 'Unlock position') : t('Khóa vị trí', 'Lock position')
          }
          className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors duration-150 cursor-pointer ${
            allLocked
              ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
              : 'hover:bg-[#f4f4f5] dark:hover:bg-[#232325] text-slate-600 dark:text-slate-300'
          }`}
        >
          {allLocked ? (
            <Lock className="w-4 h-4" strokeWidth={1.5} />
          ) : (
            <Unlock className="w-4 h-4" strokeWidth={1.5} />
          )}
        </button>
        <button
          type="button"
          onClick={duplicateSelected}
          title={t('Nhân bản (Ctrl+D)', 'Duplicate (Ctrl+D)')}
          aria-label={t('Nhân bản', 'Duplicate')}
          className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-[#f4f4f5] dark:hover:bg-[#232325] text-slate-600 dark:text-slate-300 transition-colors duration-150 cursor-pointer"
        >
          <Copy className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <button
          type="button"
          onClick={deleteSelected}
          title={t('Xóa (Delete)', 'Delete (Delete)')}
          aria-label={t('Xóa đối tượng', 'Delete object')}
          className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-red-50 dark:hover:bg-red-950/50 text-red-600 dark:text-red-400 transition-colors duration-150 cursor-pointer"
        >
          <Trash2 className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
};
