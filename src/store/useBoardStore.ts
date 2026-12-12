import { create } from 'zustand';
import { normalizeNotebookPaperSize } from '../engine/notebookEngine';
import {
  normalizePaperBackground,
  readSavedPaperBackground,
  savePaperBackgroundPreference,
} from '../engine/renderBackground';
import { getBoardTemplate, isDefaultBoardTitle } from '../engine/boardTemplates';
import {
  readSavedSmartGuidesEnabled,
  saveSmartGuidesEnabledPreference,
} from '../engine/smartGuides';
import { readSavedTabletSettings, saveTabletSettings } from '../engine/tabletInput';
import { getAppLanguage, setAppLanguageState, tr } from '../i18n';
import { BoardState, uid } from './boardStoreTypes';
import { createElementsSlice } from './slices/elementsSlice';
import { createMathToolsSlice } from './slices/mathToolsSlice';
import { createPersistenceSlice } from './slices/persistenceSlice';

export type { BoardState, PinnedProblemState } from './boardStoreTypes';

const initialTabletSettings = readSavedTabletSettings();

export const useBoardStore = create<BoardState>()((set, get, api) => ({
  // Core board metadata, tools, camera, theme & toasts
  title: tr('Bảng trắng mới', 'Untitled board'),
  currentTool: 'pen',
  lastShapeTool: 'line',
  penStyle: 'ballpoint',
  penOnlyMode: false,
  autoShapeEnabled: true,
  smartGuidesEnabled: readSavedSmartGuidesEnabled(),
  activeSmartGuides: null,
  stabilizerLevel: initialTabletSettings.stabilizerLevel,
  pressureSensitivity: initialTabletSettings.pressureSensitivity,
  pressureCalibration: initialTabletSettings.pressureCalibration,
  color: '#1e293b',
  highlighterColor: '#fde047',
  fillColor: 'transparent',
  strokeWidth: 4,
  strokeStyle: 'solid',
  arrowEndStyle: 'single',
  strokeOpacity: 1,
  fontSize: 18,
  textBold: false,
  textItalic: false,
  textAlign: 'left',
  textFontFamily: 'sans',
  stickyColor: '#fef08a',
  eraserMode: 'stroke',
  eraserFilter: 'all',
  eraserSize: 24,
  camera: { x: 0, y: 0, zoom: 1 },
  theme: 'light',
  isDarkMode: false,
  language: getAppLanguage(),
  boardType: 'basic',
  boardPattern: 'grid',
  paperBackground: readSavedPaperBackground(),
  notebookPaperSize: 'a4',
  toasts: [],

  setTitle: (title) => {
    set({ title, hasUserEditedCurrentBoard: true });
    get().scheduleSave();
  },

  setCurrentTool: (currentTool) =>
    set((state) => {
      const isSelectionTool = currentTool === 'select' || currentTool === 'lasso';
      const isShape =
        currentTool === 'line' ||
        currentTool === 'arrow' ||
        currentTool === 'rectangle' ||
        currentTool === 'ellipse' ||
        currentTool === 'diamond' ||
        currentTool === 'triangle';
      return {
        currentTool,
        lastShapeTool: isShape ? currentTool : state.lastShapeTool,
        editingElementId: null,
        editingGroupId: isSelectionTool ? state.editingGroupId : null,
        selectedIds: isSelectionTool ? state.selectedIds : [],
        activeSmartGuides: null,
      };
    }),

  setPenStyle: (penStyle) => set({ penStyle }),
  setPenOnlyMode: (penOnlyMode) => set({ penOnlyMode }),
  setAutoShapeEnabled: (autoShapeEnabled) => set({ autoShapeEnabled }),
  setSmartGuidesEnabled: (smartGuidesEnabled) => {
    saveSmartGuidesEnabledPreference(smartGuidesEnabled);
    set((state) => ({
      smartGuidesEnabled,
      activeSmartGuides: smartGuidesEnabled ? state.activeSmartGuides : null,
    }));
  },
  setActiveSmartGuides: (activeSmartGuides) => set({ activeSmartGuides }),
  setStabilizerLevel: (stabilizerLevel) => {
    set({ stabilizerLevel });
    const state = get();
    saveTabletSettings({
      stabilizerLevel,
      pressureSensitivity: state.pressureSensitivity,
      pressureCalibration: state.pressureCalibration,
    });
  },
  setPressureSensitivity: (pressureSensitivity) => {
    set({ pressureSensitivity });
    const state = get();
    saveTabletSettings({
      stabilizerLevel: state.stabilizerLevel,
      pressureSensitivity,
      pressureCalibration: state.pressureCalibration,
    });
  },
  setPressureCalibration: (pressureCalibration) => {
    set({ pressureCalibration });
    const state = get();
    saveTabletSettings({
      stabilizerLevel: state.stabilizerLevel,
      pressureSensitivity: state.pressureSensitivity,
      pressureCalibration,
    });
  },
  setColor: (color) => set({ color }),
  setHighlighterColor: (highlighterColor) => set({ highlighterColor }),
  setFillColor: (fillColor) => set({ fillColor }),
  setStrokeWidth: (strokeWidth) => set({ strokeWidth }),
  setStrokeStyle: (strokeStyle) => set({ strokeStyle }),
  setArrowEndStyle: (arrowEndStyle) => set({ arrowEndStyle }),
  setStrokeOpacity: (strokeOpacity) =>
    set({ strokeOpacity: Math.max(0.2, Math.min(1, strokeOpacity)) }),
  setFontSize: (fontSize) => set({ fontSize }),
  setTextBold: (textBold) => set({ textBold }),
  setTextItalic: (textItalic) => set({ textItalic }),
  setTextAlign: (textAlign) => set({ textAlign }),
  setTextFontFamily: (textFontFamily) => set({ textFontFamily }),
  setStickyColor: (stickyColor) => set({ stickyColor }),
  setEraserMode: (eraserMode) => set({ eraserMode }),
  setEraserFilter: (eraserFilter) => set({ eraserFilter }),
  setEraserSize: (eraserSize) => set({ eraserSize }),

  setCamera: (cameraOrUpdater) =>
    set((state) => ({
      camera: typeof cameraOrUpdater === 'function' ? cameraOrUpdater(state.camera) : cameraOrUpdater,
    })),

  setTheme: (theme) => {
    const isDark = theme === 'dark';
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', isDark);
    }
    set({ theme, isDarkMode: isDark });
    get().scheduleSave();
  },

  setLanguage: (language) => {
    setAppLanguageState(language);
    const state = get();
    const shouldSyncDefaultTitle =
      !state.hasUserEditedCurrentBoard &&
      state.elements.length === 0 &&
      !state.activeLocalBoardId &&
      !state.activeDriveFileId &&
      isDefaultBoardTitle(state.title);
    set({
      language,
      ...(shouldSyncDefaultTitle
        ? { title: getBoardTemplate(state.boardType, language).defaultTitle }
        : {}),
    });
  },

  setBoardType: (boardType) => {
    set({ boardType, hasUserEditedCurrentBoard: true });
    get().scheduleSave();
  },

  setBoardPattern: (boardPattern) => {
    set({ boardPattern, hasUserEditedCurrentBoard: true });
    get().scheduleSave();
  },

  setPaperBackground: (paperBackground) => {
    const safePaper = normalizePaperBackground(paperBackground);
    savePaperBackgroundPreference(safePaper);
    set({ paperBackground: safePaper });
  },

  setNotebookPaperSize: (notebookPaperSize) => {
    const safeSize = normalizeNotebookPaperSize(notebookPaperSize);
    set({ notebookPaperSize: safeSize, hasUserEditedCurrentBoard: true });
    get().scheduleSave();
  },

  addToast: (text, variant = 'info') => {
    const id = uid('toast');
    set((state) => ({
      toasts: [...state.toasts.slice(-2), { id, text, variant }],
    }));
    setTimeout(() => {
      get().dismissToast(id);
    }, 2800);
  },

  dismissToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },

  // Composed domain slices
  ...createElementsSlice(set, get, api),
  ...createMathToolsSlice(set, get, api),
  ...createPersistenceSlice(set, get, api),
}));
