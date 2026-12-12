import React, { useEffect, useRef, useState } from 'react';
import { useBoardStore } from '../../store/useBoardStore';
import { DriveSyncStatus } from '../../services/driveSyncUtils';
import {
  BoardType,
  FormulaElement,
  RevealElement,
  ToolType,
} from '../../types/board';
import {
  getNotebookConfig,
  getNotebookPaperStyles,
  normalizeNotebookPaperStyle,
} from '../../engine/notebookEngine';
import {
  clampEraserSize,
  clampStrokeWidth,
  MAX_ERASER_SIZE,
  MAX_STROKE_WIDTH,
  MIN_ERASER_SIZE,
  MIN_STROKE_WIDTH,
} from '../../engine/drawingUtils';
import {
  getEraserSizes,
  getHighlighterColors,
  getNotebookPaperOptions,
  getPatterns,
  getPenColorGrid,
  getPenStyles,
  getShapeTools,
  getStickyColors,
  getStrokeLineStyles,
  getTextFontFamilies,
} from './toolbarConfig';
import { PenNibIcon, StrokeWavePreview } from './PenNibIcons';
import { PaperBackgroundSelector } from '../ui/PaperBackgroundSelector';
import { useI18n } from '../../i18n/useI18n';
import {
  computeCalibrationFromSamples,
  getTabletTelemetry,
  PressureSensitivity,
  recordTabletPointerSample,
  StabilizerLevel,
  subscribeTabletTelemetry,
  TabletTelemetry,
} from '../../engine/tabletInput';
import {
  Activity,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Download,
  EyeOff,
  FunctionSquare,
  ImagePlus,
  Italic,
  LayoutGrid,
  Loader2,
  Magnet,
  Maximize2,
  Moon,
  PenTool,
  Pipette,
  Plus,
  RotateCcw,
  Sun,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

export type ActivePopover =
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'shapes'
  | 'ruler'
  | 'text'
  | 'sticky'
  | 'insert'
  | 'board'
  | 'zoom'
  | null;

const PopoverFrame: React.FC<{
  widthClass?: string;
  label: string;
  children: React.ReactNode;
}> = ({ widthClass = 'w-64', label, children }) => {
  return (
    <div
      role="dialog"
      aria-label={label}
      className={`${widthClass} max-w-[calc(100vw-24px)] max-h-[calc(100vh-72px)] overflow-y-auto bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.1] rounded-xl shadow-[0_8px_24px_rgba(0,0,0,0.08)] dark:shadow-none p-3 text-slate-900 dark:text-slate-100 select-none`}
    >
      {children}
    </div>
  );
};

export const PenPopover: React.FC<{
  onClose: () => void;
  onSelectEyedropper: () => void;
}> = ({ onClose, onSelectEyedropper }) => {
  const { language, t } = useI18n();
  const penStyle = useBoardStore((s) => s.penStyle);
  const setPenStyle = useBoardStore((s) => s.setPenStyle);
  const color = useBoardStore((s) => s.color);
  const setColor = useBoardStore((s) => s.setColor);
  const strokeWidth = useBoardStore((s) => s.strokeWidth);
  const setStrokeWidth = useBoardStore((s) => s.setStrokeWidth);
  const strokeOpacity = useBoardStore((s) => s.strokeOpacity);
  const setStrokeOpacity = useBoardStore((s) => s.setStrokeOpacity);
  const penOnlyMode = useBoardStore((s) => s.penOnlyMode);
  const setPenOnlyMode = useBoardStore((s) => s.setPenOnlyMode);
  const stabilizerLevel = useBoardStore((s) => s.stabilizerLevel);
  const setStabilizerLevel = useBoardStore((s) => s.setStabilizerLevel);
  const pressureSensitivity = useBoardStore((s) => s.pressureSensitivity);
  const setPressureSensitivity = useBoardStore((s) => s.setPressureSensitivity);
  const pressureCalibration = useBoardStore((s) => s.pressureCalibration);
  const setPressureCalibration = useBoardStore((s) => s.setPressureCalibration);
  const addToast = useBoardStore((s) => s.addToast);
  const isDarkMode = useBoardStore((s) => s.isDarkMode);

  const customInputRef = useRef<HTMLInputElement>(null);
  const [showTabletDiag, setShowTabletDiag] = useState(false);
  const [telemetry, setTelemetry] = useState<TabletTelemetry>(() => getTabletTelemetry());
  const calibrationSamplesRef = useRef<number[]>([]);
  const isCalibratingRef = useRef(false);

  useEffect(() => {
    if (!showTabletDiag) return;
    setTelemetry(getTabletTelemetry());
    return subscribeTabletTelemetry(setTelemetry);
  }, [showTabletDiag]);

  const penStyles = getPenStyles(language);
  const swatches = getPenColorGrid(language);

  const stabilizerOptions: { id: StabilizerLevel; label: string }[] = [
    { id: 'off', label: t('Tắt', 'Off') },
    { id: 'light', label: t('Nhẹ', 'Light') },
    { id: 'medium', label: t('Vừa', 'Medium') },
    { id: 'strong', label: t('Mạnh', 'Strong') },
  ];

  const pressureOptions: { id: PressureSensitivity; label: string }[] = [
    { id: 'soft', label: t('Nhẹ', 'Soft') },
    { id: 'normal', label: t('Chuẩn', 'Normal') },
    { id: 'firm', label: t('Mạnh', 'Firm') },
    { id: 'flat', label: t('Đều', 'Flat') },
  ];

  const inputSourceLabel =
    telemetry.pointerType === 'pen'
      ? t('Bút (Windows Ink)', 'Pen (Windows Ink)')
      : telemetry.pointerType === 'mouse'
      ? t('Chuột', 'Mouse')
      : telemetry.pointerType === 'touch'
      ? t('Cảm ứng', 'Touch')
      : t('Chờ tín hiệu', 'Waiting');

  const recordCalibrationEvent = (e: React.PointerEvent<HTMLDivElement>) => {
    const sampleTs = e.timeStamp || performance.now();
    recordTabletPointerSample({
      pointerType: e.pointerType,
      pressure: e.pointerType === 'pen' ? e.pressure : 0.5,
      tiltX: e.tiltX,
      tiltY: e.tiltY,
      timestampMs: sampleTs,
    });
    if (e.pointerType === 'pen' && e.pressure > 0 && e.pressure !== 0.5) {
      calibrationSamplesRef.current.push(e.pressure);
    }
  };

  const finishCalibrationStroke = () => {
    if (!isCalibratingRef.current) return;
    isCalibratingRef.current = false;
    const samples = calibrationSamplesRef.current;
    calibrationSamplesRef.current = [];
    const cal = computeCalibrationFromSamples(samples);
    if (cal) {
      setPressureCalibration(cal);
      addToast(t('Đã cân chỉnh dải lực nhấn bút', 'Calibrated pen pressure range'), 'success');
    } else {
      addToast(
        t(
          'Hãy dùng bút có lực nhấn (bật Windows Ink) để cân chỉnh',
          'Use a pressure-sensitive stylus (with Windows Ink) to calibrate'
        ),
        'info'
      );
    }
  };

  return (
    <PopoverFrame widthClass="w-[248px]" label={t('Cài đặt bút vẽ', 'Pen settings')}>
      <div className="space-y-3">
        {/* 5 nib styles */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t('Ngòi bút', 'Pen nib')}
            </span>
            <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
              {penStyles.find((p) => p.id === penStyle)?.label}
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1">
            {penStyles.map((ps) => {
              const active = penStyle === ps.id;
              return (
                <button
                  key={ps.id}
                  type="button"
                  onClick={() => setPenStyle(ps.id)}
                  title={`${ps.label} — ${ps.desc}`}
                  aria-label={ps.label}
                  aria-pressed={active}
                  className={`h-8 rounded-lg flex items-center justify-center transition-colors duration-150 cursor-pointer ${
                    active
                      ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
                      : 'bg-[#f4f4f5] dark:bg-[#232325] text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                  }`}
                >
                  <PenNibIcon styleId={ps.id} className="w-4 h-4" />
                </button>
              );
            })}
          </div>
        </div>

        {/* 30-swatch organized color grid + Eyedropper + Custom */}
        <div className="border-t border-black/[0.06] dark:border-white/[0.08] pt-2.5">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t('Màu mực', 'Ink color')}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  onSelectEyedropper();
                  onClose();
                }}
                title={t('Hút màu từ bảng (C)', 'Pick color from canvas (C)')}
                aria-label={t('Hút màu từ bảng', 'Eyedropper')}
                className="h-6 px-2 rounded-md bg-[#f4f4f5] dark:bg-[#232325] hover:bg-slate-200 dark:hover:bg-slate-700 text-xs text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 transition-colors duration-150 cursor-pointer"
              >
                <Pipette className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>{t('Hút màu', 'Pick')}</span>
              </button>
              <input
                ref={customInputRef}
                type="color"
                value={/^#[0-9a-f]{6}$/i.test(color) ? color : '#1d5fbf'}
                onChange={(e) => setColor(e.target.value)}
                className="sr-only"
                aria-label={t('Chọn màu tùy chỉnh', 'Choose custom color')}
              />
              <button
                type="button"
                onClick={() => customInputRef.current?.click()}
                title={t('Màu tùy chỉnh', 'Custom color')}
                aria-label={t('Chọn màu tùy chỉnh', 'Choose custom color')}
                className="w-6 h-6 rounded-md border border-dashed border-slate-300 dark:border-slate-600 hover:border-slate-500 flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors duration-150 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-6 gap-1.5">
            {swatches.map((sw) => {
              const selected = color.toLowerCase() === sw.hex.toLowerCase();
              const isWhite = sw.hex.toLowerCase() === '#ffffff';
              return (
                <button
                  key={sw.hex}
                  type="button"
                  onClick={() => setColor(sw.hex)}
                  title={sw.label}
                  aria-label={sw.label}
                  aria-pressed={selected}
                  style={{ backgroundColor: sw.hex }}
                  className={`w-7 h-7 rounded-full transition-shadow duration-150 cursor-pointer mx-auto ${
                    isWhite ? 'border border-black/15 dark:border-white/20' : 'border border-black/10 dark:border-white/10'
                  } ${
                    selected
                      ? 'ring-2 ring-[#1d5fbf] dark:ring-[#669df6] ring-offset-2 ring-offset-white dark:ring-offset-[#19191b]'
                      : 'hover:ring-2 hover:ring-slate-300 dark:hover:ring-slate-600'
                  }`}
                />
              );
            })}
          </div>
        </div>

        {/* Live curved wave size preview + slider */}
        <div className="border-t border-black/[0.06] dark:border-white/[0.08] pt-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t('Cỡ nét', 'Stroke size')}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200">
              {strokeWidth}px
            </span>
          </div>
          <StrokeWavePreview
            color={color}
            strokeWidth={strokeWidth}
            opacity={strokeOpacity}
            isDarkMode={isDarkMode}
          />
          <input
            type="range"
            min={MIN_STROKE_WIDTH}
            max={MAX_STROKE_WIDTH}
            step={1}
            value={strokeWidth}
            onChange={(e) => setStrokeWidth(clampStrokeWidth(Number(e.target.value)))}
            aria-label={t('Thanh trượt cỡ nét', 'Stroke width slider')}
            className="w-full h-1.5 accent-[#1d5fbf] cursor-pointer"
          />

          <div className="flex items-center justify-between pt-0.5">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t('Độ mờ', 'Opacity')}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200">
              {Math.round(strokeOpacity * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={20}
            max={100}
            step={5}
            value={Math.round(strokeOpacity * 100)}
            onChange={(e) => setStrokeOpacity(Number(e.target.value) / 100)}
            aria-label={t('Thanh trượt độ mờ mực', 'Ink opacity slider')}
            className="w-full h-1.5 accent-[#1d5fbf] cursor-pointer"
          />
        </div>

        {/* Palm rejection toggle */}
        <div className="border-t border-black/[0.06] dark:border-white/[0.08] pt-2 space-y-2.5">
          <button
            type="button"
            onClick={() => setPenOnlyMode(!penOnlyMode)}
            aria-pressed={penOnlyMode}
            className={`w-full h-8 px-2.5 rounded-lg text-xs font-medium flex items-center justify-between transition-colors duration-150 cursor-pointer ${
              penOnlyMode
                ? 'bg-[#1d5fbf]/10 text-[#1d5fbf] dark:bg-[#2a6fd1]/20 dark:text-[#669df6]'
                : 'bg-[#f4f4f5] dark:bg-[#232325] text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700'
            }`}
          >
            <span className="flex items-center gap-2">
              <PenTool className="w-4 h-4" strokeWidth={1.5} />
              <span>{t('Chỉ viết bằng bút', 'Pen-only mode')}</span>
            </span>
            {penOnlyMode && <Check className="w-4 h-4" strokeWidth={1.5} />}
          </button>

          {/* Stabilizer level */}
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
              {t('Chống rung nét', 'Stabilizer')}
            </div>
            <div className="grid grid-cols-4 gap-1 p-0.5 rounded-lg bg-[#f4f4f5] dark:bg-[#232325]">
              {stabilizerOptions.map((opt) => {
                const active = stabilizerLevel === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`stabilizer-level-${opt.id}`}
                    aria-pressed={active}
                    onClick={() => setStabilizerLevel(opt.id)}
                    className={`h-7 rounded-md text-[11px] font-medium transition-colors duration-150 cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-[#19191b] text-slate-900 dark:text-slate-100 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pressure sensitivity */}
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
              {t('Lực nhấn bút', 'Pen pressure')}
            </div>
            <div className="grid grid-cols-4 gap-1 p-0.5 rounded-lg bg-[#f4f4f5] dark:bg-[#232325]">
              {pressureOptions.map((opt) => {
                const active = pressureSensitivity === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`pressure-sensitivity-${opt.id}`}
                    aria-pressed={active}
                    onClick={() => setPressureSensitivity(opt.id)}
                    className={`h-7 rounded-md text-[11px] font-medium transition-colors duration-150 cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-[#19191b] text-slate-900 dark:text-slate-100 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tablet diagnostic & calibration collapsible */}
          <div>
            <button
              type="button"
              data-testid="toggle-tablet-diagnostic-button"
              aria-expanded={showTabletDiag}
              onClick={() => setShowTabletDiag((v) => !v)}
              className="w-full h-7 px-2 rounded-lg text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-[#f4f4f5] dark:hover:bg-[#232325] flex items-center justify-between transition-colors duration-150 cursor-pointer"
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <Activity className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                <span className="truncate">
                  {t('Kiểm tra & cân chỉnh bảng vẽ', 'Tablet test & calibrate')}
                </span>
              </span>
              {showTabletDiag ? (
                <ChevronUp className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
              )}
            </button>

            {showTabletDiag && (
              <div className="mt-1.5 p-2 rounded-lg bg-[#f4f4f5] dark:bg-[#232325] space-y-2 text-[11px]">
                <div className="flex items-center justify-between gap-1 text-slate-600 dark:text-slate-300">
                  <span className="truncate">
                    {t('Đầu vào:', 'Input:')}{' '}
                    <strong className="font-medium text-slate-800 dark:text-slate-100">
                      {inputSourceLabel}
                    </strong>
                  </span>
                  <span className="font-mono tabular-nums text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
                    {telemetry.estimatedHz > 0 ? `${telemetry.estimatedHz} Hz` : '-- Hz'}
                  </span>
                </div>

                {/* Live pressure bar */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                    <span>{t('Lực nhấn hiện tại', 'Live pressure')}</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(telemetry.lastPressure * 100)}%
                      {telemetry.hasTilt
                        ? ` · ${Math.round(telemetry.tiltX)}°/${Math.round(telemetry.tiltY)}°`
                        : ''}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#1d5fbf] dark:bg-[#669df6] transition-[width] duration-75"
                      style={{ width: `${Math.round(telemetry.lastPressure * 100)}%` }}
                    />
                  </div>
                </div>

                {telemetry.pointerType === 'pen' && !telemetry.hasRealPressure && (
                  <div className="text-[10px] leading-snug text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200/70 dark:border-amber-800/60 rounded-md px-2 py-1">
                    {t(
                      'Chưa nhận lực nhấn thật — hãy bật Windows Ink trong driver bảng vẽ.',
                      'No real pressure detected — enable Windows Ink in your tablet driver.'
                    )}
                  </div>
                )}

                {/* Calibration pad */}
                <div
                  data-testid="tablet-calibration-pad"
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    isCalibratingRef.current = true;
                    calibrationSamplesRef.current = [];
                    recordCalibrationEvent(e);
                  }}
                  onPointerMove={(e) => {
                    if (!isCalibratingRef.current) return;
                    recordCalibrationEvent(e);
                  }}
                  onPointerUp={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                    finishCalibrationStroke();
                  }}
                  onPointerCancel={() => {
                    finishCalibrationStroke();
                  }}
                  className="h-14 w-full rounded-md border border-dashed border-slate-300 dark:border-slate-600 bg-white/80 dark:bg-[#19191b]/80 flex items-center justify-center text-center px-2 text-[10px] text-slate-500 dark:text-slate-400 touch-none cursor-crosshair select-none"
                >
                  {t(
                    'Kéo bút từ nhẹ đến mạnh vào ô này để cân chỉnh',
                    'Stroke light to firm here to calibrate'
                  )}
                </div>

                {pressureCalibration && (
                  <div className="flex items-center justify-between text-[10px] text-slate-600 dark:text-slate-300">
                    <span className="font-mono tabular-nums">
                      {t('Dải chuẩn:', 'Calibrated:')}{' '}
                      {Math.round(pressureCalibration.min * 100)}%–
                      {Math.round(pressureCalibration.max * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setPressureCalibration(null)}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" strokeWidth={1.5} />
                      <span>{t('Đặt lại', 'Reset')}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </PopoverFrame>
  );
};

export const HighlighterPopover: React.FC = () => {
  const { language, t } = useI18n();
  const highlighterColor = useBoardStore((s) => s.highlighterColor);
  const setHighlighterColor = useBoardStore((s) => s.setHighlighterColor);
  const strokeWidth = useBoardStore((s) => s.strokeWidth);
  const setStrokeWidth = useBoardStore((s) => s.setStrokeWidth);
  const isDarkMode = useBoardStore((s) => s.isDarkMode);
  const customRef = useRef<HTMLInputElement>(null);
  const colors = getHighlighterColors(language);

  return (
    <PopoverFrame widthClass="w-56" label={t('Cài đặt bút dạ quang', 'Highlighter settings')}>
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t('Màu đánh dấu', 'Highlight color')}
          </span>
          <input
            ref={customRef}
            type="color"
            value={/^#[0-9a-f]{6}$/i.test(highlighterColor) ? highlighterColor : '#fde047'}
            onChange={(e) => setHighlighterColor(e.target.value)}
            className="sr-only"
          />
          <button
            type="button"
            onClick={() => customRef.current?.click()}
            title={t('Màu tùy chỉnh', 'Custom color')}
            className="w-6 h-6 rounded-md border border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-center text-slate-500 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>

        <div className="grid grid-cols-6 gap-1.5">
          {colors.map((item) => {
            const active = highlighterColor.toLowerCase() === item.hex.toLowerCase();
            return (
              <button
                key={item.hex}
                type="button"
                onClick={() => setHighlighterColor(item.hex)}
                title={item.label}
                aria-label={item.label}
                aria-pressed={active}
                style={{ backgroundColor: item.hex }}
                className={`w-7 h-7 rounded-full border border-black/10 transition-shadow duration-150 cursor-pointer ${
                  active
                    ? 'ring-2 ring-[#1d5fbf] dark:ring-[#669df6] ring-offset-2 ring-offset-white dark:ring-offset-[#19191b]'
                    : 'hover:ring-2 hover:ring-slate-300 dark:hover:ring-slate-600'
                }`}
              />
            );
          })}
        </div>

        <div className="border-t border-black/[0.06] dark:border-white/[0.08] pt-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t('Cỡ đầu bút', 'Tip size')}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200">
              {strokeWidth}px
            </span>
          </div>
          <StrokeWavePreview
            color={highlighterColor}
            strokeWidth={strokeWidth}
            isHighlighter
            isDarkMode={isDarkMode}
          />
          <input
            type="range"
            min={MIN_STROKE_WIDTH}
            max={MAX_STROKE_WIDTH}
            step={1}
            value={strokeWidth}
            onChange={(e) => setStrokeWidth(clampStrokeWidth(Number(e.target.value)))}
            aria-label={t('Thanh trượt cỡ bút dạ quang', 'Highlighter width slider')}
            className="w-full h-1.5 accent-[#1d5fbf] cursor-pointer"
          />
        </div>
      </div>
    </PopoverFrame>
  );
};

export const EraserPopover: React.FC = () => {
  const { language, t } = useI18n();
  const eraserMode = useBoardStore((s) => s.eraserMode);
  const setEraserMode = useBoardStore((s) => s.setEraserMode);
  const eraserFilter = useBoardStore((s) => s.eraserFilter);
  const setEraserFilter = useBoardStore((s) => s.setEraserFilter);
  const eraserSize = useBoardStore((s) => s.eraserSize);
  const setEraserSize = useBoardStore((s) => s.setEraserSize);
  const eraserSizes = getEraserSizes(language);

  return (
    <PopoverFrame widthClass="w-56" label={t('Cài đặt tẩy', 'Eraser settings')}>
      <div className="space-y-3">
        <div>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
            {t('Chế độ tẩy', 'Eraser mode')}
          </div>
          <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#f4f4f5] dark:bg-[#232325]">
            <button
              type="button"
              onClick={() => setEraserMode('stroke')}
              aria-pressed={eraserMode === 'stroke'}
              className={`h-7 rounded-md text-xs font-medium transition-colors duration-150 cursor-pointer ${
                eraserMode === 'stroke'
                  ? 'bg-white dark:bg-[#19191b] text-slate-900 dark:text-slate-100 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t('Xóa nét', 'Stroke')}
            </button>
            <button
              type="button"
              onClick={() => setEraserMode('area')}
              aria-pressed={eraserMode === 'area'}
              className={`h-7 rounded-md text-xs font-medium transition-colors duration-150 cursor-pointer ${
                eraserMode === 'area'
                  ? 'bg-white dark:bg-[#19191b] text-slate-900 dark:text-slate-100 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t('Xóa vùng bôi', 'Area')}
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setEraserFilter(eraserFilter === 'ink-only' ? 'all' : 'ink-only')}
          aria-pressed={eraserFilter === 'ink-only'}
          className={`w-full h-8 px-2.5 rounded-lg text-xs font-medium flex items-center justify-between transition-colors duration-150 cursor-pointer ${
            eraserFilter === 'ink-only'
              ? 'bg-[#1d5fbf]/10 text-[#1d5fbf] dark:bg-[#2a6fd1]/20 dark:text-[#669df6]'
              : 'bg-[#f4f4f5] dark:bg-[#232325] text-slate-700 dark:text-slate-200'
          }`}
        >
          <span>{t('Chỉ xóa nét bút viết', 'Erase ink strokes only')}</span>
          {eraserFilter === 'ink-only' && <Check className="w-4 h-4" strokeWidth={1.5} />}
        </button>

        {eraserMode === 'area' && (
          <div className="border-t border-black/[0.06] dark:border-white/[0.08] pt-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {t('Cỡ đầu tẩy', 'Eraser size')}
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200">
                {eraserSize}px
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {eraserSizes.map((sz) => {
                const active = eraserSize === sz.value;
                return (
                  <button
                    key={sz.value}
                    type="button"
                    onClick={() => setEraserSize(sz.value)}
                    title={`${sz.label} (${sz.value}px)`}
                    className={`h-8 rounded-lg flex items-center justify-center transition-colors duration-150 cursor-pointer ${
                      active
                        ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
                        : 'bg-[#f4f4f5] dark:bg-[#232325] text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <span
                      className="rounded-[2px] border-[1.5px] border-current block"
                      style={{ width: sz.dot, height: sz.dot }}
                    />
                  </button>
                );
              })}
            </div>
            <input
              type="range"
              min={MIN_ERASER_SIZE}
              max={MAX_ERASER_SIZE}
              step={2}
              value={eraserSize}
              onChange={(e) => setEraserSize(clampEraserSize(Number(e.target.value)))}
              aria-label={t('Thanh trượt kích cỡ đầu tẩy', 'Eraser size slider')}
              className="w-full h-1.5 accent-[#1d5fbf] cursor-pointer"
            />
          </div>
        )}
      </div>
    </PopoverFrame>
  );
};

export const ShapesPopover: React.FC<{
  onSelectShape: (tool: ToolType) => void;
}> = ({ onSelectShape }) => {
  const { language, t } = useI18n();
  const currentTool = useBoardStore((s) => s.currentTool);
  const lastShapeTool = useBoardStore((s) => s.lastShapeTool);
  const strokeStyle = useBoardStore((s) => s.strokeStyle);
  const setStrokeStyle = useBoardStore((s) => s.setStrokeStyle);
  const fillColor = useBoardStore((s) => s.fillColor);
  const setFillColor = useBoardStore((s) => s.setFillColor);
  const color = useBoardStore((s) => s.color);
  const arrowEndStyle = useBoardStore((s) => s.arrowEndStyle);
  const setArrowEndStyle = useBoardStore((s) => s.setArrowEndStyle);

  const shapeTools = getShapeTools(language);
  const lineStyles = getStrokeLineStyles(language);
  const activeShape = shapeTools.some((s) => s.id === currentTool) ? currentTool : lastShapeTool;

  const fillMode =
    !fillColor || fillColor === 'transparent'
      ? 'none'
      : fillColor.length === 9
      ? 'tinted'
      : 'solid';

  return (
    <PopoverFrame widthClass="w-60" label={t('Hình khối và đường kẻ', 'Shapes and lines')}>
      <div className="space-y-3">
        <div>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
            {t('Hình vẽ', 'Shapes')}
          </div>
          <div className="grid grid-cols-3 gap-1">
            {shapeTools.map((shape) => {
              const Icon = shape.icon;
              const active = activeShape === shape.id && currentTool === shape.id;
              return (
                <button
                  key={shape.id}
                  type="button"
                  onClick={() => onSelectShape(shape.id)}
                  title={`${shape.label} (${shape.shortcut})`}
                  className={`h-9 px-2 rounded-lg flex items-center justify-between gap-1 text-xs transition-colors duration-150 cursor-pointer ${
                    active
                      ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
                      : 'bg-[#f4f4f5] dark:bg-[#232325] text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                  <kbd
                    className={`kbd-keycap ${
                      active ? '!bg-white/20 !border-white/25 !text-white' : ''
                    }`}
                  >
                    {shape.shortcut}
                  </kbd>
                </button>
              );
            })}
          </div>
        </div>

        {/* Stroke line style */}
        <div className="border-t border-black/[0.06] dark:border-white/[0.08] pt-2.5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
            {t('Kiểu đường viền', 'Line style')}
          </div>
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#f4f4f5] dark:bg-[#232325]">
            {lineStyles.map((ls) => {
              const active = strokeStyle === ls.id;
              return (
                <button
                  key={ls.id}
                  type="button"
                  onClick={() => setStrokeStyle(ls.id)}
                  className={`h-7 rounded-md text-xs font-medium transition-colors duration-150 cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-[#19191b] text-slate-900 dark:text-slate-100 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {ls.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Fill style */}
        <div>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
            {t('Tô nền hình khối', 'Shape fill')}
          </div>
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#f4f4f5] dark:bg-[#232325]">
            {(
              [
                { id: 'none', label: t('Không nền', 'None'), val: 'transparent' },
                { id: 'tinted', label: t('Nền nhạt', 'Tinted'), val: `${color}22` },
                { id: 'solid', label: t('Nền đậm', 'Solid'), val: `${color}55` },
              ] as const
            ).map((opt) => {
              const active = fillMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFillColor(opt.val)}
                  className={`h-7 rounded-md text-xs font-medium transition-colors duration-150 cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-[#19191b] text-slate-900 dark:text-slate-100 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Arrow heads */}
        {activeShape === 'arrow' && (
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              {t('Đầu mũi tên', 'Arrowheads')}
            </div>
            <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#f4f4f5] dark:bg-[#232325]">
              {(
                [
                  { id: 'single', label: t('Một chiều', 'Single') },
                  { id: 'double', label: t('Hai chiều', 'Double') },
                ] as const
              ).map((opt) => {
                const active = arrowEndStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setArrowEndStyle(opt.id)}
                    className={`h-7 rounded-md text-xs font-medium transition-colors duration-150 cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-[#19191b] text-slate-900 dark:text-slate-100 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </PopoverFrame>
  );
};

export const RulerToolsPopover: React.FC = () => {
  const { t } = useI18n();
  const virtualTools = useBoardStore((s) => s.virtualTools);
  const toggleVirtualTool = useBoardStore((s) => s.toggleVirtualTool);
  const arrangeVirtualTools = useBoardStore((s) => s.arrangeVirtualTools);
  const hideAllVirtualTools = useBoardStore((s) => s.hideAllVirtualTools);

  const items = [
    { id: 'ruler' as const, label: t('Thước kẻ cm', 'cm ruler') },
    { id: 'setSquare' as const, label: t('Ê-ke vuông 90°', '90° set square') },
    { id: 'protractor' as const, label: t('Thước đo độ 180°', '180° protractor') },
    { id: 'compass' as const, label: t('Compa vẽ tròn', 'Compass') },
  ];
  const activeCount = items.filter((it) => virtualTools[it.id].active).length;

  return (
    <PopoverFrame widthClass="w-56" label={t('Dụng cụ đo vẽ', 'Drafting tools')}>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t('Dụng cụ đo vẽ ảo', 'Drafting tools')}
          </span>
          {activeCount > 0 && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={arrangeVirtualTools}
                className="h-6 px-2 rounded-md bg-[#f4f4f5] dark:bg-[#232325] hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <LayoutGrid className="w-3 h-3" strokeWidth={1.5} />
                <span>{t('Xếp gọn', 'Arrange')}</span>
              </button>
              <button
                type="button"
                onClick={hideAllVirtualTools}
                className="h-6 px-2 rounded-md text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
              >
                {t('Ẩn hết', 'Hide')}
              </button>
            </div>
          )}
        </div>
        <div className="space-y-1">
          {items.map((item) => {
            const active = virtualTools[item.id].active;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => toggleVirtualTool(item.id)}
                aria-pressed={active}
                className={`w-full h-8 px-2.5 rounded-lg text-xs font-medium flex items-center justify-between transition-colors duration-150 cursor-pointer ${
                  active
                    ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
                    : 'bg-[#f4f4f5] dark:bg-[#232325] text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                }`}
              >
                <span>{item.label}</span>
                {active && <Check className="w-4 h-4" strokeWidth={1.5} />}
              </button>
            );
          })}
        </div>
      </div>
    </PopoverFrame>
  );
};

export const TextStylePopover: React.FC = () => {
  const { language, t } = useI18n();
  const fontSize = useBoardStore((s) => s.fontSize);
  const setFontSize = useBoardStore((s) => s.setFontSize);
  const textBold = useBoardStore((s) => s.textBold);
  const setTextBold = useBoardStore((s) => s.setTextBold);
  const textItalic = useBoardStore((s) => s.textItalic);
  const setTextItalic = useBoardStore((s) => s.setTextItalic);
  const textAlign = useBoardStore((s) => s.textAlign);
  const setTextAlign = useBoardStore((s) => s.setTextAlign);
  const textFontFamily = useBoardStore((s) => s.textFontFamily);
  const setTextFontFamily = useBoardStore((s) => s.setTextFontFamily);

  const fontFamilies = getTextFontFamilies(language);
  const sizes = [
    { value: 14, label: '14' },
    { value: 18, label: '18' },
    { value: 24, label: '24' },
    { value: 32, label: '32' },
  ];

  return (
    <PopoverFrame widthClass="w-56" label={t('Định dạng văn bản', 'Text formatting')}>
      <div className="space-y-3">
        <div>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
            {t('Cỡ chữ và kiểu', 'Size and style')}
          </div>
          <div className="grid grid-cols-4 gap-1 mb-1.5">
            {sizes.map((s) => (
              <button
                key={s.value}
                type="button"
                onClick={() => setFontSize(s.value)}
                className={`h-7 rounded-md text-xs font-mono tabular-nums cursor-pointer transition-colors duration-150 ${
                  fontSize === s.value
                    ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
                    : 'bg-[#f4f4f5] dark:bg-[#232325] text-slate-700 dark:text-slate-200'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setTextBold(!textBold)}
              aria-pressed={textBold}
              title={t('In đậm', 'Bold')}
              className={`flex-1 h-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors duration-150 ${
                textBold
                  ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
                  : 'bg-[#f4f4f5] dark:bg-[#232325] text-slate-700 dark:text-slate-200'
              }`}
            >
              <Bold className="w-4 h-4" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={() => setTextItalic(!textItalic)}
              aria-pressed={textItalic}
              title={t('In nghiêng', 'Italic')}
              className={`flex-1 h-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors duration-150 ${
                textItalic
                  ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
                  : 'bg-[#f4f4f5] dark:bg-[#232325] text-slate-700 dark:text-slate-200'
              }`}
            >
              <Italic className="w-4 h-4" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={() => setTextAlign('left')}
              aria-pressed={textAlign === 'left'}
              title={t('Căn trái', 'Align left')}
              className={`flex-1 h-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors duration-150 ${
                textAlign === 'left'
                  ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
                  : 'bg-[#f4f4f5] dark:bg-[#232325] text-slate-700 dark:text-slate-200'
              }`}
            >
              <AlignLeft className="w-4 h-4" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={() => setTextAlign('center')}
              aria-pressed={textAlign === 'center'}
              title={t('Căn giữa', 'Align center')}
              className={`flex-1 h-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors duration-150 ${
                textAlign === 'center'
                  ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
                  : 'bg-[#f4f4f5] dark:bg-[#232325] text-slate-700 dark:text-slate-200'
              }`}
            >
              <AlignCenter className="w-4 h-4" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={() => setTextAlign('right')}
              aria-pressed={textAlign === 'right'}
              title={t('Căn phải', 'Align right')}
              className={`flex-1 h-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors duration-150 ${
                textAlign === 'right'
                  ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
                  : 'bg-[#f4f4f5] dark:bg-[#232325] text-slate-700 dark:text-slate-200'
              }`}
            >
              <AlignRight className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>
        </div>

        <div className="border-t border-black/[0.06] dark:border-white/[0.08] pt-2.5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
            {t('Phông chữ', 'Font family')}
          </div>
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#f4f4f5] dark:bg-[#232325]">
            {fontFamilies.map((ff) => (
              <button
                key={ff.id}
                type="button"
                onClick={() => setTextFontFamily(ff.id)}
                className={`h-7 rounded-md text-xs font-medium cursor-pointer transition-colors duration-150 ${
                  textFontFamily === ff.id
                    ? 'bg-white dark:bg-[#19191b] text-slate-900 dark:text-slate-100 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {ff.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </PopoverFrame>
  );
};

export const StickyPopover: React.FC = () => {
  const { language, t } = useI18n();
  const stickyColor = useBoardStore((s) => s.stickyColor);
  const setStickyColor = useBoardStore((s) => s.setStickyColor);
  const colors = getStickyColors(language);

  return (
    <PopoverFrame widthClass="w-52" label={t('Màu giấy ghi chú', 'Sticky note color')}>
      <div className="space-y-2">
        <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
          {t('Màu giấy ghi chú', 'Sticky note color')}
        </div>
        <div className="grid grid-cols-6 gap-1.5">
          {colors.map((item) => {
            const active = stickyColor.toLowerCase() === item.hex.toLowerCase();
            return (
              <button
                key={item.hex}
                type="button"
                onClick={() => setStickyColor(item.hex)}
                title={item.label}
                aria-label={item.label}
                style={{ backgroundColor: item.hex }}
                className={`w-7 h-7 rounded-full border border-black/10 transition-shadow duration-150 cursor-pointer ${
                  active
                    ? 'ring-2 ring-[#1d5fbf] ring-offset-2 ring-offset-white dark:ring-offset-[#19191b]'
                    : 'hover:ring-2 hover:ring-slate-300'
                }`}
              />
            );
          })}
        </div>
      </div>
    </PopoverFrame>
  );
};

export const InsertPopover: React.FC<{
  onTriggerImageUpload: () => void;
  onClose: () => void;
}> = ({ onTriggerImageUpload, onClose }) => {
  const { t } = useI18n();
  const addElement = useBoardStore((s) => s.addElement);
  const setCurrentTool = useBoardStore((s) => s.setCurrentTool);
  const setEditingElementId = useBoardStore((s) => s.setEditingElementId);
  const addToast = useBoardStore((s) => s.addToast);

  const getWorldCenter = () => {
    const state = useBoardStore.getState();
    const viewW = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const viewH = typeof window !== 'undefined' ? window.innerHeight : 800;
    return {
      x: (viewW / 2 - state.camera.x) / state.camera.zoom,
      y: (viewH / 2 - state.camera.y) / state.camera.zoom,
    };
  };

  const handleInsertFormula = () => {
    const state = useBoardStore.getState();
    const center = getWorldCenter();
    const maxZ = state.elements.reduce((m, el) => Math.max(m, el.zIndex || 0), 0);
    const id = `el_${Math.random().toString(36).slice(2, 10)}`;
    const formula: FormulaElement = {
      id,
      type: 'formula',
      x: Math.round(center.x - 110),
      y: Math.round(center.y - 32),
      width: 220,
      height: 64,
      latex: 'f(x) = ax^2 + bx + c',
      color: state.color,
      fontSize: 24,
      zIndex: maxZ + 1,
    };
    addElement(formula, true);
    setCurrentTool('select');
    setEditingElementId(id);
    onClose();
  };

  const handleInsertReveal = () => {
    const state = useBoardStore.getState();
    const center = getWorldCenter();
    const maxZ = state.elements.reduce((m, el) => Math.max(m, el.zIndex || 0), 0);
    const curtain: RevealElement = {
      id: `el_${Math.random().toString(36).slice(2, 10)}`,
      type: 'reveal',
      x: Math.round(center.x - 165),
      y: Math.round(center.y - 32),
      width: 330,
      height: 64,
      label: t('Che lời giải', 'Solution curtain'),
      revealed: false,
      color: '#1d5fbf',
      zIndex: maxZ + 1,
    };
    addElement(curtain, true);
    setCurrentTool('select');
    addToast(t('Đã chèn rèm che lời giải', 'Inserted solution curtain'), 'success');
    onClose();
  };

  return (
    <PopoverFrame widthClass="w-60" label={t('Chèn nội dung', 'Insert content')}>
      <div className="space-y-1">
        <button
          type="button"
          onClick={() => {
            onTriggerImageUpload();
            onClose();
          }}
          className="w-full h-9 px-2.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-[#f4f4f5] dark:hover:bg-[#232325] flex items-center justify-between transition-colors duration-150 cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <ImagePlus className="w-4 h-4 text-slate-500 dark:text-slate-400" strokeWidth={1.5} />
            <span>{t('Ảnh, PDF, Word (.docx)', 'Image, PDF, Word (.docx)')}</span>
          </span>
          <kbd className="kbd-keycap">I</kbd>
        </button>

        <button
          type="button"
          onClick={handleInsertFormula}
          className="w-full h-9 px-2.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-[#f4f4f5] dark:hover:bg-[#232325] flex items-center gap-2 transition-colors duration-150 cursor-pointer"
        >
          <FunctionSquare className="w-4 h-4 text-slate-500 dark:text-slate-400" strokeWidth={1.5} />
          <span>{t('Công thức toán LaTeX', 'LaTeX math formula')}</span>
        </button>

        <button
          type="button"
          onClick={handleInsertReveal}
          className="w-full h-9 px-2.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-[#f4f4f5] dark:hover:bg-[#232325] flex items-center gap-2 transition-colors duration-150 cursor-pointer"
        >
          <EyeOff className="w-4 h-4 text-slate-500 dark:text-slate-400" strokeWidth={1.5} />
          <span>{t('Rèm che lời giải', 'Solution reveal curtain')}</span>
        </button>
      </div>
    </PopoverFrame>
  );
};

export const BoardSettingsPopover: React.FC<{
  boardType: BoardType;
  isDriveConnected: boolean;
  syncStatus: DriveSyncStatus;
  onDriveClick: () => void;
  onExportClick: () => void;
  onClose: () => void;
}> = ({ boardType, isDriveConnected, syncStatus, onDriveClick, onExportClick, onClose }) => {
  const { language, setLanguage, t } = useI18n();
  const theme = useBoardStore((s) => s.theme);
  const setTheme = useBoardStore((s) => s.setTheme);
  const boardPattern = useBoardStore((s) => s.boardPattern);
  const setBoardPattern = useBoardStore((s) => s.setBoardPattern);
  const notebookPaperSize = useBoardStore((s) => s.notebookPaperSize);
  const setNotebookPaperSize = useBoardStore((s) => s.setNotebookPaperSize);
  const smartGuidesEnabled = useBoardStore((s) => s.smartGuidesEnabled);
  const setSmartGuidesEnabled = useBoardStore((s) => s.setSmartGuidesEnabled);
  const addToast = useBoardStore((s) => s.addToast);
  const elementCount = useBoardStore((s) => s.elements.length);
  const clearBoard = useBoardStore((s) => s.clearBoard);

  const [confirmClear, setConfirmClear] = useState(false);

  const patterns = getPatterns(language);
  const notebookStyles = getNotebookPaperStyles(language);
  const notebookOptions = getNotebookPaperOptions(language);

  return (
    <PopoverFrame widthClass="w-72" label={t('Cài đặt bảng và tệp', 'Board and file settings')}>
      <div className="space-y-3">
        {/* Background pattern / Notebook style */}
        <div>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
            {boardType === 'notebook'
              ? t('Loại giấy vở ghi chép', 'Notebook paper style')
              : t('Nền bảng vẽ', 'Canvas background')}
          </div>
          {boardType === 'notebook' ? (
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-1">
                {notebookStyles.map((st) => {
                  const active = normalizeNotebookPaperStyle(boardPattern) === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setBoardPattern(st.id)}
                      className={`h-8 px-2 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer ${
                        active
                          ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
                          : 'bg-[#f4f4f5] dark:bg-[#232325] text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {st.shortLabel}
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-4 gap-1">
                {notebookOptions.map((paper) => {
                  const active = notebookPaperSize === paper.id;
                  return (
                    <button
                      key={paper.id}
                      type="button"
                      onClick={() => setNotebookPaperSize(paper.id)}
                      title={paper.desc}
                      className={`h-7 rounded-md text-xs font-mono cursor-pointer transition-colors duration-150 ${
                        active
                          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                          : 'bg-[#f4f4f5] dark:bg-[#232325] text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {paper.id.toUpperCase()}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-1">
              {patterns.map((pat) => {
                const active = boardPattern === pat.id;
                return (
                  <button
                    key={pat.id}
                    type="button"
                    onClick={() => setBoardPattern(pat.id)}
                    className={`h-8 px-2.5 rounded-lg text-xs font-medium text-left flex items-center justify-between transition-colors duration-150 cursor-pointer ${
                      active
                        ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
                        : 'bg-[#f4f4f5] dark:bg-[#232325] text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                    }`}
                  >
                    <span className="truncate">{pat.label}</span>
                    {active && <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Paper background color */}
        <div className="border-t border-black/[0.06] dark:border-white/[0.08] pt-2.5">
          <PaperBackgroundSelector />
        </div>

        {/* Smart guides toggle */}
        <div className="border-t border-black/[0.06] dark:border-white/[0.08] pt-2.5">
          <button
            type="button"
            data-testid="toggle-smart-guides-button"
            aria-pressed={smartGuidesEnabled}
            onClick={() => {
              const next = !smartGuidesEnabled;
              setSmartGuidesEnabled(next);
              addToast(
                next
                  ? t('Đã bật đường căn chỉnh thông minh', 'Smart guides enabled')
                  : t('Đã tắt đường căn chỉnh thông minh', 'Smart guides disabled'),
                'info'
              );
            }}
            title={t(
              'Tự bắt dính lề, tâm và khoảng cách đều khi kéo vật thể (giữ Alt để tạm tắt)',
              'Snap to edges, centers, and equal spacing while dragging (hold Alt to bypass)'
            )}
            className={`w-full h-8 px-2.5 rounded-lg text-xs font-medium flex items-center justify-between transition-colors duration-150 cursor-pointer ${
              smartGuidesEnabled
                ? 'bg-[#1d5fbf]/10 text-[#1d5fbf] border border-[#1d5fbf]/25 dark:bg-[#2a6fd1]/20 dark:text-[#669df6] dark:border-[#669df6]/30'
                : 'bg-[#f4f4f5] dark:bg-[#232325] text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Magnet className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span className="truncate">{t('Đường căn chỉnh thông minh', 'Smart guides')}</span>
            </span>
            <span
              className={`text-[11px] font-semibold px-1.5 py-0.5 rounded ${
                smartGuidesEnabled
                  ? 'bg-[#1d5fbf] text-white dark:bg-[#2a6fd1]'
                  : 'bg-black/[0.06] dark:bg-white/[0.08] text-slate-500 dark:text-slate-400'
              }`}
            >
              {smartGuidesEnabled ? t('Bật', 'On') : t('Tắt', 'Off')}
            </span>
          </button>
        </div>

        {/* Theme & Language */}
        <div className="border-t border-black/[0.06] dark:border-white/[0.08] pt-2.5 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
            className="flex-1 h-8 px-2.5 rounded-lg bg-[#f4f4f5] dark:bg-[#232325] hover:bg-slate-200/70 dark:hover:bg-slate-700 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer"
          >
            {theme === 'light' ? (
              <>
                <Moon className="w-4 h-4 text-slate-500" strokeWidth={1.5} />
                <span>{t('Giao diện tối', 'Dark mode')}</span>
              </>
            ) : (
              <>
                <Sun className="w-4 h-4 text-slate-400" strokeWidth={1.5} />
                <span>{t('Giao diện sáng', 'Light mode')}</span>
              </>
            )}
          </button>

          <button
            type="button"
            data-testid="topbar-language-toggle"
            onClick={() => setLanguage(language === 'vi' ? 'en' : 'vi')}
            className="h-8 px-3 rounded-lg bg-[#f4f4f5] dark:bg-[#232325] hover:bg-slate-200/70 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors duration-150 cursor-pointer"
          >
            {language === 'vi' ? 'Tiếng Việt' : 'English'}
          </button>
        </div>

        {/* Drive, Export & Clear */}
        <div className="border-t border-black/[0.06] dark:border-white/[0.08] pt-2.5 space-y-1">
          <button
            type="button"
            onClick={() => {
              onClose();
              onDriveClick();
            }}
            className="w-full h-8 px-2.5 rounded-lg hover:bg-[#f4f4f5] dark:hover:bg-[#232325] text-xs font-medium flex items-center justify-between transition-colors duration-150 cursor-pointer"
          >
            <span className="flex items-center gap-2">
              {isDriveConnected && syncStatus === 'saving' ? (
                <Loader2 className="w-4 h-4 animate-spin text-slate-500" strokeWidth={1.5} />
              ) : isDriveConnected && syncStatus === 'saved' ? (
                <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
              ) : (
                <Cloud className="w-4 h-4 text-slate-500 dark:text-slate-400" strokeWidth={1.5} />
              )}
              <span>{t('Đồng bộ Google Drive', 'Google Drive sync')}</span>
            </span>
            <span className="text-xs text-slate-400">
              {isDriveConnected ? t('Đã nối', 'Connected') : t('Chưa nối', 'Off')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onExportClick();
            }}
            className="w-full h-8 px-2.5 rounded-lg hover:bg-[#f4f4f5] dark:hover:bg-[#232325] text-xs font-medium flex items-center gap-2 transition-colors duration-150 cursor-pointer"
          >
            <Download className="w-4 h-4 text-slate-500 dark:text-slate-400" strokeWidth={1.5} />
            <span>{t('Xuất ảnh PNG / PDF', 'Export PNG / PDF')}</span>
          </button>

          {elementCount > 0 && (
            <div className="pt-1">
              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="w-full h-8 px-2.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-medium flex items-center gap-2 transition-colors duration-150 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                  <span>{t('Xóa toàn bộ bảng', 'Clear entire board')}</span>
                </button>
              ) : (
                <div className="p-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200/80 dark:border-red-900/60 space-y-2">
                  <div className="text-xs text-red-800 dark:text-red-300">
                    {t('Xóa tất cả nội dung trên bảng?', 'Clear all items on this board?')}
                  </div>
                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="h-7 px-2.5 rounded-md text-xs text-slate-600 dark:text-slate-300 hover:bg-white/80 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {t('Hủy', 'Cancel')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        clearBoard();
                        setConfirmClear(false);
                        onClose();
                      }}
                      className="h-7 px-2.5 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-medium cursor-pointer"
                    >
                      {t('Xóa tất cả', 'Clear all')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </PopoverFrame>
  );
};

export const ZoomPopover: React.FC<{
  zoomPercent: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onFitToScreen: () => void;
}> = ({ zoomPercent, onZoomIn, onZoomOut, onResetZoom, onFitToScreen }) => {
  const { t } = useI18n();

  return (
    <PopoverFrame widthClass="w-48" label={t('Thu phóng khung vẽ', 'Canvas zoom')}>
      <div className="space-y-1">
        <div className="flex items-center justify-between px-2 py-1">
          <span className="text-xs text-slate-500 dark:text-slate-400">{t('Tỷ lệ', 'Zoom')}</span>
          <span className="text-xs font-mono tabular-nums font-medium">{zoomPercent}%</span>
        </div>
        <div className="grid grid-cols-3 gap-1">
          <button
            type="button"
            onClick={onZoomOut}
            title={t('Thu nhỏ (Ctrl -)', 'Zoom out')}
            className="h-8 rounded-lg bg-[#f4f4f5] dark:bg-[#232325] hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center cursor-pointer"
          >
            <ZoomOut className="w-4 h-4" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={onResetZoom}
            title={t('Đặt lại 100% (Ctrl 0)', 'Reset to 100%')}
            className="h-8 rounded-lg bg-[#f4f4f5] dark:bg-[#232325] hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-mono tabular-nums cursor-pointer"
          >
            100%
          </button>
          <button
            type="button"
            onClick={onZoomIn}
            title={t('Phóng to (Ctrl +)', 'Zoom in')}
            className="h-8 rounded-lg bg-[#f4f4f5] dark:bg-[#232325] hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center cursor-pointer"
          >
            <ZoomIn className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>
        <button
          type="button"
          onClick={onFitToScreen}
          className="w-full h-8 px-2.5 rounded-lg hover:bg-[#f4f4f5] dark:hover:bg-[#232325] text-xs font-medium flex items-center gap-2 cursor-pointer"
        >
          <Maximize2 className="w-4 h-4 text-slate-500 dark:text-slate-400" strokeWidth={1.5} />
          <span>{t('Vừa màn hình', 'Fit to screen')}</span>
        </button>
      </div>
    </PopoverFrame>
  );
};
