import { Point } from '../types/board';

export type StabilizerLevel = 'off' | 'light' | 'medium' | 'strong';
export type PressureSensitivity = 'soft' | 'normal' | 'firm' | 'flat';

export interface PressureCalibration {
  min: number;
  max: number;
}

export interface TabletSettings {
  stabilizerLevel: StabilizerLevel;
  pressureSensitivity: PressureSensitivity;
  pressureCalibration: PressureCalibration | null;
}

export interface TabletTelemetry {
  pointerType: 'mouse' | 'pen' | 'touch' | 'unknown';
  hasRealPressure: boolean;
  lastPressure: number;
  hasTilt: boolean;
  tiltX: number;
  tiltY: number;
  estimatedHz: number;
  usedHardwareEraser: boolean;
  sampleCount: number;
}

export const TABLET_SETTINGS_STORAGE_KEY = 'fzink_tablet_settings_v1';

export const DEFAULT_TABLET_SETTINGS: TabletSettings = {
  stabilizerLevel: 'medium',
  pressureSensitivity: 'normal',
  pressureCalibration: null,
};

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function normalizeTabletSettings(raw: unknown): TabletSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_TABLET_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;

  const stabilizerLevel: StabilizerLevel =
    obj.stabilizerLevel === 'off' ||
    obj.stabilizerLevel === 'light' ||
    obj.stabilizerLevel === 'medium' ||
    obj.stabilizerLevel === 'strong'
      ? obj.stabilizerLevel
      : DEFAULT_TABLET_SETTINGS.stabilizerLevel;

  const pressureSensitivity: PressureSensitivity =
    obj.pressureSensitivity === 'soft' ||
    obj.pressureSensitivity === 'normal' ||
    obj.pressureSensitivity === 'firm' ||
    obj.pressureSensitivity === 'flat'
      ? obj.pressureSensitivity
      : DEFAULT_TABLET_SETTINGS.pressureSensitivity;

  let pressureCalibration: PressureCalibration | null = null;
  if (obj.pressureCalibration && typeof obj.pressureCalibration === 'object') {
    const cal = obj.pressureCalibration as Record<string, unknown>;
    const min = Number(cal.min);
    const max = Number(cal.max);
    if (
      Number.isFinite(min) &&
      Number.isFinite(max) &&
      min >= 0 &&
      max <= 1 &&
      min < max &&
      max - min >= 0.12
    ) {
      pressureCalibration = {
        min: Number(min.toFixed(3)),
        max: Number(max.toFixed(3)),
      };
    }
  }

  return {
    stabilizerLevel,
    pressureSensitivity,
    pressureCalibration,
  };
}

export function readSavedTabletSettings(): TabletSettings {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_TABLET_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(TABLET_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TABLET_SETTINGS };
    return normalizeTabletSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_TABLET_SETTINGS };
  }
}

export function saveTabletSettings(settings: TabletSettings): void {
  if (typeof window === 'undefined') return;
  try {
    const safe = normalizeTabletSettings(settings);
    window.localStorage.setItem(TABLET_SETTINGS_STORAGE_KEY, JSON.stringify(safe));
  } catch {
    // ignore storage errors
  }
}

/**
 * Detects hardware stylus tail eraser or side-barrel eraser button.
 * W3C Pointer Events standardizes pen eraser as button === 5 or buttons bitmask 32.
 */
export function isStylusEraserAction(ev: {
  pointerType?: string;
  button?: number;
  buttons?: number;
}): boolean {
  return ev.pointerType === 'pen' && (ev.button === 5 || ((ev.buttons ?? 0) & 32) !== 0);
}

/**
 * Maps raw stylus pressure [0..1] through optional user calibration and
 * ergonomic pressure sensitivity curve.
 */
export function mapStylusPressure(
  rawPressure: number,
  sensitivity: PressureSensitivity = 'normal',
  calibration?: PressureCalibration | null
): number {
  if (sensitivity === 'flat') {
    return 0.55;
  }

  let p = Number.isFinite(rawPressure) ? clamp01(rawPressure) : 0.5;

  if (
    calibration &&
    Number.isFinite(calibration.min) &&
    Number.isFinite(calibration.max) &&
    calibration.max - calibration.min >= 0.12
  ) {
    p = clamp01((p - calibration.min) / (calibration.max - calibration.min));
  }

  switch (sensitivity) {
    case 'soft':
      return 0.3 + 0.7 * Math.pow(p, 0.58);
    case 'firm':
      return 0.14 + 0.86 * Math.pow(p, 1.05);
    case 'normal':
    default:
      return 0.22 + 0.78 * Math.pow(p, 0.72);
  }
}

/**
 * Filters out spurious tail-hook or lift-off jump coordinates emitted by some
 * XP-Pen / Huion / Wacom drivers right as the nib leaves the digitizer surface.
 */
export function shouldAcceptPenLiftPoint(params: {
  lastPoint: [number, number, number];
  endWorld: Point;
  zoom: number;
  pointerType: string;
  rawPressure: number;
  prevDir?: { x: number; y: number } | null;
}): boolean {
  const { lastPoint, endWorld, zoom, pointerType, rawPressure, prevDir } = params;
  if (!Number.isFinite(endWorld.x) || !Number.isFinite(endWorld.y)) {
    return false;
  }

  const dx = endWorld.x - lastPoint[0];
  const dy = endWorld.y - lastPoint[1];
  const distWorld = Math.hypot(dx, dy);
  const safeZoom = Math.max(zoom, 0.05);
  const distScreen = distWorld * safeZoom;

  if (distScreen < 0.4) {
    return false;
  }

  if (pointerType === 'pen') {
    if (rawPressure <= 0.02 && distScreen > 18) {
      return false;
    }
    if (prevDir && distScreen > 2.5 && distScreen < 28 && distWorld > 1e-6) {
      const dot = (dx / distWorld) * prevDir.x + (dy / distWorld) * prevDir.y;
      if (dot < -0.25) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Computes median input polling frequency (Hz) from inter-sample delta-time intervals (ms).
 */
export function computePollingRateHz(dtMsSamples: number[]): number {
  const valid = dtMsSamples
    .filter((dt) => Number.isFinite(dt) && dt >= 1 && dt <= 100)
    .sort((a, b) => a - b);

  if (valid.length === 0) return 0;

  const mid = Math.floor(valid.length / 2);
  const medianDt =
    valid.length % 2 === 1 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;

  return Math.round(Math.max(30, Math.min(500, 1000 / medianDt)));
}

export function isHighFrequencyInput(estimatedHz: number): boolean {
  return estimatedHz >= 160;
}

/**
 * Extracts a robust [min, max] pressure calibration range from a user calibration stroke.
 */
export function computeCalibrationFromSamples(pressures: number[]): PressureCalibration | null {
  const valid = pressures
    .filter((p) => Number.isFinite(p) && p > 0.01 && p <= 1)
    .sort((a, b) => a - b);

  if (valid.length < 6) return null;

  const minIdx = Math.min(valid.length - 1, Math.floor(valid.length * 0.1));
  const maxIdx = Math.min(valid.length - 1, Math.floor(valid.length * 0.95));
  const min = valid[minIdx];
  const max = valid[maxIdx];

  if (max - min < 0.12) return null;

  return {
    min: Number(min.toFixed(3)),
    max: Number(max.toFixed(3)),
  };
}

// --- Zero-overhead live telemetry pub/sub ---

const MAX_DT_WINDOW = 24;
const EMIT_THROTTLE_MS = 120;

const telemetryState: TabletTelemetry = {
  pointerType: 'unknown',
  hasRealPressure: false,
  lastPressure: 0,
  hasTilt: false,
  tiltX: 0,
  tiltY: 0,
  estimatedHz: 0,
  usedHardwareEraser: false,
  sampleCount: 0,
};

let lastTelemetryTimestampMs = 0;
let dtWindow: number[] = [];
let lastEmittedAtMs = 0;
let pendingEmitTimer: ReturnType<typeof setTimeout> | null = null;
const telemetryListeners = new Set<(telemetry: TabletTelemetry) => void>();

function notifyTelemetryListeners(): void {
  if (telemetryListeners.size === 0) return;
  const now = Date.now();
  const elapsed = now - lastEmittedAtMs;

  if (elapsed >= EMIT_THROTTLE_MS) {
    if (pendingEmitTimer !== null) {
      clearTimeout(pendingEmitTimer);
      pendingEmitTimer = null;
    }
    lastEmittedAtMs = now;
    const snapshot: TabletTelemetry = { ...telemetryState };
    for (const listener of telemetryListeners) {
      listener(snapshot);
    }
    return;
  }

  if (pendingEmitTimer === null) {
    pendingEmitTimer = setTimeout(() => {
      pendingEmitTimer = null;
      lastEmittedAtMs = Date.now();
      const snapshot: TabletTelemetry = { ...telemetryState };
      for (const listener of telemetryListeners) {
        listener(snapshot);
      }
    }, EMIT_THROTTLE_MS - elapsed);
  }
}

export function recordTabletPointerSample(sample: {
  pointerType: string;
  pressure: number;
  tiltX?: number;
  tiltY?: number;
  timestampMs: number;
  isHardwareEraser?: boolean;
}): void {
  const normalizedType: TabletTelemetry['pointerType'] =
    sample.pointerType === 'pen' ||
    sample.pointerType === 'mouse' ||
    sample.pointerType === 'touch'
      ? sample.pointerType
      : 'unknown';

  const typeChanged = telemetryState.pointerType !== normalizedType;
  telemetryState.pointerType = normalizedType;
  telemetryState.sampleCount += 1;

  if (normalizedType === 'pen') {
    const p = Number.isFinite(sample.pressure) ? clamp01(sample.pressure) : 0;
    if (p > 0) {
      telemetryState.lastPressure = p;
      if (p !== 0.5) {
        telemetryState.hasRealPressure = true;
      }
    }
    const tx = typeof sample.tiltX === 'number' && Number.isFinite(sample.tiltX) ? sample.tiltX : 0;
    const ty = typeof sample.tiltY === 'number' && Number.isFinite(sample.tiltY) ? sample.tiltY : 0;
    if (tx !== 0 || ty !== 0) {
      telemetryState.hasTilt = true;
    }
    telemetryState.tiltX = tx;
    telemetryState.tiltY = ty;
    if (sample.isHardwareEraser) {
      telemetryState.usedHardwareEraser = true;
    }
  } else if (typeChanged) {
    telemetryState.hasRealPressure = false;
    telemetryState.lastPressure = 0.5;
    telemetryState.hasTilt = false;
    telemetryState.tiltX = 0;
    telemetryState.tiltY = 0;
  }

  if (typeChanged) {
    dtWindow = [];
    lastTelemetryTimestampMs = sample.timestampMs;
  } else if (lastTelemetryTimestampMs > 0 && sample.timestampMs > lastTelemetryTimestampMs) {
    const dt = sample.timestampMs - lastTelemetryTimestampMs;
    if (dt >= 1 && dt <= 100) {
      dtWindow.push(dt);
      if (dtWindow.length > MAX_DT_WINDOW) {
        dtWindow.shift();
      }
      if (dtWindow.length >= 4) {
        telemetryState.estimatedHz = computePollingRateHz(dtWindow);
      }
    }
    lastTelemetryTimestampMs = sample.timestampMs;
  } else {
    lastTelemetryTimestampMs = sample.timestampMs;
  }

  if (telemetryListeners.size > 0) {
    notifyTelemetryListeners();
  }
}

export function getTabletTelemetry(): TabletTelemetry {
  return { ...telemetryState };
}

export function subscribeTabletTelemetry(
  listener: (telemetry: TabletTelemetry) => void
): () => void {
  telemetryListeners.add(listener);
  return () => {
    telemetryListeners.delete(listener);
  };
}

export function resetTabletTelemetry(): void {
  if (pendingEmitTimer !== null) {
    clearTimeout(pendingEmitTimer);
    pendingEmitTimer = null;
  }
  telemetryState.pointerType = 'unknown';
  telemetryState.hasRealPressure = false;
  telemetryState.lastPressure = 0;
  telemetryState.hasTilt = false;
  telemetryState.tiltX = 0;
  telemetryState.tiltY = 0;
  telemetryState.estimatedHz = 0;
  telemetryState.usedHardwareEraser = false;
  telemetryState.sampleCount = 0;
  lastTelemetryTimestampMs = 0;
  dtWindow = [];
  lastEmittedAtMs = 0;
}
