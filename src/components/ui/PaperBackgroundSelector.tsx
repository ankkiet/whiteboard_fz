import React from 'react';
import { Check } from 'lucide-react';
import { useBoardStore } from '../../store/useBoardStore';
import { getPaperBackgroundOption, getPaperBackgroundOptions } from '../../engine/renderBackground';
import { useI18n } from '../../i18n/useI18n';

interface PaperBackgroundSelectorProps {
  variant?: 'popover' | 'card';
}

export const PaperBackgroundSelector: React.FC<PaperBackgroundSelectorProps> = ({
  variant = 'popover',
}) => {
  const { language, t } = useI18n();
  const paperBackground = useBoardStore((s) => s.paperBackground);
  const setPaperBackground = useBoardStore((s) => s.setPaperBackground);
  const isDarkMode = useBoardStore((s) => s.isDarkMode);

  const options = getPaperBackgroundOptions(language);
  const activeOption = getPaperBackgroundOption(paperBackground, language);

  return (
    <div
      className={
        variant === 'card'
          ? 'px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 space-y-2'
          : 'space-y-1.5'
      }
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <span
          className={
            variant === 'card'
              ? 'font-medium text-slate-700 dark:text-slate-200'
              : 'font-medium text-slate-500 dark:text-slate-400'
          }
        >
          {t('Màu nền giấy', 'Paper color')}
        </span>
        <span className="text-slate-500 dark:text-slate-400 truncate">
          {activeOption.label}
          {isDarkMode ? ` · ${t('Chế độ sáng', 'Light mode')}` : ''}
        </span>
      </div>

      <div
        role="radiogroup"
        aria-label={t('Chọn màu nền giấy', 'Select paper color')}
        className="grid grid-cols-5 gap-1.5"
      >
        {options.map((opt) => {
          const active = paperBackground === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={`paper-bg-option-${opt.id}`}
              onClick={() => setPaperBackground(opt.id)}
              title={opt.label}
              aria-label={opt.label}
              style={{ backgroundColor: opt.hex }}
              className={`h-8 rounded-lg flex items-center justify-center transition-[box-shadow,border-color] duration-150 cursor-pointer ${
                active
                  ? 'border border-[#1d5fbf] ring-2 ring-[#1d5fbf]/30 dark:ring-[#669df6]/40'
                  : 'border border-black/15 dark:border-white/20 hover:border-black/30 dark:hover:border-white/40'
              }`}
            >
              {active && <Check className="w-3.5 h-3.5 text-[#1d5fbf] shrink-0" strokeWidth={2.25} />}
            </button>
          );
        })}
      </div>
    </div>
  );
};
