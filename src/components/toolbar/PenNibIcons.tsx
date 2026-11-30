import React from 'react';
import { PenStyle } from '../../types/board';

interface PenNibIconProps {
  styleId: PenStyle;
  className?: string;
}

/**
 * Clean 16x16 technical nib silhouettes for each of the 5 pen styles.
 * Uses currentColor so it inherits exact text/ink role cleanly.
 */
export const PenNibIcon: React.FC<PenNibIconProps> = ({ styleId, className = 'w-4 h-4' }) => {
  switch (styleId) {
    case 'ballpoint':
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
          <path
            d="M5 18L7.2 8.2L10 3L12.8 8.2L15 18"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M7.2 8.5H12.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="10" cy="2.6" r="1" fill="currentColor" />
        </svg>
      );
    case 'marker':
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
          <path
            d="M5.5 18L6.5 10.5H13.5L14.5 18"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M7.5 10.5V5.2L12.5 3V10.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'fountain':
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
          <path
            d="M6.2 18L6.8 11.8L5 8.8L10 2.5L15 8.8L13.2 11.8L13.8 18"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M10 2.8V8.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <circle cx="10" cy="9.6" r="1.1" fill="currentColor" />
        </svg>
      );
    case 'pencil':
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
          <path
            d="M5.5 18V9.5L10 2.5L14.5 9.5V18"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M8.1 5.5H11.9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M8.5 9.8V18M11.5 9.8V18" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );
    case 'brush':
    default:
      return (
        <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
          <path
            d="M6.2 18L6.8 11.5H13.2L13.8 18"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M7 11.5C6.2 8.2 7.8 5.4 11.6 2.5C11.4 5.5 13.8 8.2 13 11.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
};

interface StrokeWavePreviewProps {
  color: string;
  strokeWidth: number;
  opacity?: number;
  isHighlighter?: boolean;
  isDarkMode?: boolean;
}

/**
 * Live curved sine-wave preview showing true stroke thickness, ink color, and opacity.
 */
export const StrokeWavePreview: React.FC<StrokeWavePreviewProps> = ({
  color,
  strokeWidth,
  opacity = 1,
  isHighlighter = false,
  isDarkMode = false,
}) => {
  const resolvedColor =
    !isHighlighter && isDarkMode && color.toLowerCase() === '#1e293b' ? '#f1f5f9' : color;
  const visualWidth = isHighlighter
    ? Math.max(8, Math.min(22, strokeWidth * 1.45))
    : Math.max(1.4, Math.min(18, strokeWidth * 1.1));
  const effectiveOpacity = isHighlighter ? 0.55 : opacity;

  return (
    <div className="h-9 w-full rounded-lg bg-[#fafafa] dark:bg-[#141415] border border-black/[0.06] dark:border-white/[0.08] flex items-center justify-center px-2 overflow-hidden">
      <svg viewBox="0 0 180 28" className="w-full h-7 overflow-visible" aria-hidden="true">
        <path
          d="M 8 16 C 38 3, 62 3, 90 14 C 118 25, 142 25, 172 12"
          fill="none"
          stroke={resolvedColor}
          strokeWidth={visualWidth}
          strokeLinecap="round"
          strokeOpacity={effectiveOpacity}
        />
      </svg>
    </div>
  );
};

/**
 * Crisp icon for Smart Hold-to-Shape (freehand curve snapping into a clean triangle/line).
 */
export const SmartShapeIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
    <path
      d="M3 14.5C4.8 9.5 6.8 6.5 8.8 11.2C10.5 15.2 12.2 11.8 13.4 7.5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M12.5 5.5L17 4L15.5 8.8L12.5 5.5Z"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
  </svg>
);
