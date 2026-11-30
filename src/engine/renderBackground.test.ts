import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PAPER_BACKGROUND,
  PAPER_BACKGROUND_STORAGE_KEY,
  drawNotebookLayout,
  getCanvasBackgroundColor,
  getPaperBackgroundOption,
  getPaperBackgroundOptions,
  normalizePaperBackground,
  readSavedPaperBackground,
  savePaperBackgroundPreference,
} from './renderBackground';

function createMockNotebookCtx() {
  const filledRects: Array<{ fillStyle: string | CanvasGradient; args: number[] }> = [];
  const ctx = {
    fillStyle: '' as string | CanvasGradient,
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save: () => {},
    restore: () => {},
    fillRect: (...args: number[]) => {
      filledRects.push({ fillStyle: ctx.fillStyle, args });
    },
    strokeRect: () => {},
    createLinearGradient: () => ({
      addColorStop: () => {},
    }),
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arc: () => {},
    fill: () => {},
    stroke: () => {},
    setLineDash: () => {},
    fillText: () => {},
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, filledRects };
}

test('DEFAULT_PAPER_BACKGROUND is pure white (#ffffff) and invalid values fall back to white', () => {
  assert.equal(DEFAULT_PAPER_BACKGROUND, 'white');
  assert.equal(getPaperBackgroundOption(DEFAULT_PAPER_BACKGROUND).hex, '#ffffff');
  assert.equal(normalizePaperBackground(undefined), 'white');
  assert.equal(normalizePaperBackground('unknown'), 'white');
  assert.equal(normalizePaperBackground('ivory'), 'ivory');
});

test('getPaperBackgroundOptions exposes pure white first and all localized presets', () => {
  const viOptions = getPaperBackgroundOptions('vi');
  const enOptions = getPaperBackgroundOptions('en');

  assert.equal(viOptions[0].id, 'white');
  assert.equal(viOptions[0].hex, '#ffffff');
  assert.equal(viOptions[0].label, 'Trắng tinh');
  assert.equal(enOptions[0].label, 'Pure white');
  assert.equal(viOptions.length, 5);
  assert.deepEqual(
    viOptions.map((o) => o.id),
    ['white', 'ivory', 'cream', 'mint', 'sky']
  );
});

test('getCanvasBackgroundColor defaults to pure white (#ffffff) and respects selected paper option', () => {
  assert.equal(getCanvasBackgroundColor(false), '#ffffff');
  assert.equal(getCanvasBackgroundColor(false, 'basic'), '#ffffff');
  assert.equal(getCanvasBackgroundColor(false, 'math'), '#ffffff');
  assert.equal(getCanvasBackgroundColor(false, 'mindmap'), '#ffffff');

  assert.equal(getCanvasBackgroundColor(false, 'basic', 'ivory'), '#f8f4e8');
  assert.equal(getCanvasBackgroundColor(false, 'math', 'cream'), '#fbf0d9');
  assert.equal(getCanvasBackgroundColor(false, 'mindmap', 'mint'), '#edf6ef');
  assert.equal(getCanvasBackgroundColor(false, 'basic', 'sky'), '#eef4fc');
});

test('getCanvasBackgroundColor preserves notebook backdrop and dark-mode surfaces', () => {
  assert.equal(getCanvasBackgroundColor(false, 'notebook', 'cream'), '#f1f1f3');
  assert.equal(getCanvasBackgroundColor(true, 'notebook', 'cream'), '#0f0f10');
  assert.equal(getCanvasBackgroundColor(true, 'basic', 'cream'), '#141415');
  assert.equal(getCanvasBackgroundColor(true, 'math', 'mint'), '#141415');
  assert.equal(getCanvasBackgroundColor(true, 'mindmap', 'sky'), '#141415');
});

test('drawNotebookLayout renders notebook sheet with selected paper background color in light mode', () => {
  const lightWhite = createMockNotebookCtx();
  drawNotebookLayout(
    lightWhite.ctx,
    { x: 0, y: 0, zoom: 1 },
    1000,
    900,
    false,
    [],
    'a4',
    'Ghi chú',
    'lined'
  );
  assert.ok(
    lightWhite.filledRects.some(
      (r) => r.fillStyle === '#ffffff' && r.args[0] === 0 && r.args[1] === 0 && r.args[2] === 800
    )
  );

  const lightCream = createMockNotebookCtx();
  drawNotebookLayout(
    lightCream.ctx,
    { x: 0, y: 0, zoom: 1 },
    1000,
    900,
    false,
    [],
    'a4',
    'Ghi chú',
    'lined',
    'cream'
  );
  assert.ok(
    lightCream.filledRects.some(
      (r) => r.fillStyle === '#fbf0d9' && r.args[0] === 0 && r.args[1] === 0 && r.args[2] === 800
    )
  );

  const darkSheet = createMockNotebookCtx();
  drawNotebookLayout(
    darkSheet.ctx,
    { x: 0, y: 0, zoom: 1 },
    1000,
    900,
    true,
    [],
    'a4',
    'Ghi chú',
    'lined',
    'cream'
  );
  assert.ok(
    darkSheet.filledRects.some(
      (r) => r.fillStyle === '#1e293b' && r.args[0] === 0 && r.args[1] === 0 && r.args[2] === 800
    )
  );
});

test('paper background preference persists cleanly via localStorage with white default', () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const store = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val);
      },
    },
  };

  try {
    assert.equal(readSavedPaperBackground(), 'white');
    savePaperBackgroundPreference('mint');
    assert.equal(store.get(PAPER_BACKGROUND_STORAGE_KEY), 'mint');
    assert.equal(readSavedPaperBackground(), 'mint');

    store.set(PAPER_BACKGROUND_STORAGE_KEY, 'corrupted');
    assert.equal(readSavedPaperBackground(), 'white');
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});
