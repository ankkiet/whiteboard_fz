import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { tr } from '../i18n';
import { useBoardStore } from '../store/useBoardStore';
import {
  googleLogout,
  googleSignIn,
  initGoogleAuth,
  setBridgeSession,
} from '../services/googleAuth';
import { parseAuthBridgeToken } from '../services/authBridge';
import {
  clearCachedDriveFolder,
  createDriveWhiteboardFile,
  deleteDriveFile,
  downloadDriveWhiteboardFile,
  DriveAuthError,
  ensureAppDriveFolder,
  listDriveWorkspace,
  moveDriveFileToFolder,
  renameDriveFile,
  updateDriveWhiteboardFile,
  uploadDrivePngSnapshot,
} from '../services/googleDrive';
import {
  DriveAppFolder,
  DriveWhiteboardFile,
  findUnorganizedDriveFiles,
  formatDriveErrorMessage,
  FormattedDriveError,
  getDisplayBoardTitle,
  getGoogleAuthErrorMessage,
  isWhiteboardProjectFile,
} from '../services/googleDriveUtils';
import {
  computeBoardSignature,
  DriveSyncStatus,
  shouldTriggerDriveAutoSave,
} from '../services/driveSyncUtils';

const AUTOSAVE_PREF_KEY = 'smart_whiteboard_drive_autosave';
const AUTOSAVE_DEBOUNCE_MS = 2500;

function readAutoSavePreference(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const saved = window.localStorage.getItem(AUTOSAVE_PREF_KEY);
    if (saved === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export interface GoogleDriveWorkspaceState {
  user: User | null;
  needsAuth: boolean;
  files: DriveWhiteboardFile[];
  appFolder: DriveAppFolder | null;
  unorganizedCount: number;
  isLoadingFiles: boolean;
  isLoggingIn: boolean;
  busyAction: string | null;
  error: FormattedDriveError | null;
  activeDriveFile: DriveWhiteboardFile | null;
  autoSaveEnabled: boolean;
  syncStatus: DriveSyncStatus;
  lastSyncedAt: string | null;
  setAutoSaveEnabled: (enabled: boolean) => void;
  clearError: () => void;
  setActiveDriveFile: (file: DriveWhiteboardFile | null) => void;
  resetBoardSyncContext: () => void;
  flushAutoSaveNow: () => Promise<void>;
  organizeFilesIntoFolder: () => Promise<void>;
  signIn: (options?: { forceAccountPicker?: boolean }) => Promise<boolean>;
  signOut: () => Promise<void>;
  refreshFiles: () => Promise<void>;
  saveNewBoard: (options?: { onlyIfUnlinked?: boolean }) => Promise<DriveWhiteboardFile | null>;
  overwriteBoard: (file: DriveWhiteboardFile) => Promise<DriveWhiteboardFile | null>;
  savePngSnapshot: () => Promise<DriveWhiteboardFile | null>;
  openBoardFile: (
    file: DriveWhiteboardFile,
    options?: { resetHistory?: boolean }
  ) => Promise<boolean>;
  renameFile: (file: DriveWhiteboardFile, newTitle: string) => Promise<boolean>;
  deleteFile: (file: DriveWhiteboardFile) => Promise<boolean>;
  applyBridgeToken: (tokenString: string) => boolean;
}

export function useGoogleDriveWorkspace(): GoogleDriveWorkspaceState {
  const addToast = useBoardStore((s) => s.addToast);
  const importBoardData = useBoardStore((s) => s.importBoardData);
  const setDriveSyncMeta = useBoardStore((s) => s.setDriveSyncMeta);
  const title = useBoardStore((s) => s.title);
  const elements = useBoardStore((s) => s.elements);
  const assets = useBoardStore((s) => s.assets);
  const boardType = useBoardStore((s) => s.boardType);
  const boardPattern = useBoardStore((s) => s.boardPattern);
  const notebookPaperSize = useBoardStore((s) => s.notebookPaperSize);
  const mathGradeMode = useBoardStore((s) => s.mathGradeMode);
  const hasLoaded = useBoardStore((s) => s.hasLoaded);
  const hasUserEditedCurrentBoard = useBoardStore((s) => s.hasUserEditedCurrentBoard);
  const activeLocalBoardId = useBoardStore((s) => s.activeLocalBoardId);
  const activeDriveFileId = useBoardStore((s) => s.activeDriveFileId);
  const driveSyncedSignature = useBoardStore((s) => s.driveSyncedSignature);

  const [user, setUser] = useState<User | null>(null);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [files, setFiles] = useState<DriveWhiteboardFile[]>([]);
  const [appFolder, setAppFolder] = useState<DriveAppFolder | null>(null);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<FormattedDriveError | null>(null);
  const [activeDriveFile, setActiveDriveFileState] = useState<DriveWhiteboardFile | null>(null);
  const [autoSaveEnabled, setAutoSaveEnabledState] = useState<boolean>(readAutoSavePreference);
  const [syncStatus, setSyncStatus] = useState<DriveSyncStatus>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  // Refs for race-free debounced background auto-save
  const activeDriveFileRef = useRef<DriveWhiteboardFile | null>(null);
  const needsAuthRef = useRef(true);
  const autoSaveEnabledRef = useRef(autoSaveEnabled);
  const busyActionRef = useRef<string | null>(null);
  const lastSyncedSignatureRef = useRef<string | null>(null);
  const isAutoSavingRef = useRef(false);
  const inFlightAutoSaveRef = useRef<Promise<void> | null>(null);
  const boardSessionRef = useRef(0);
  const prevActiveLocalBoardIdRef = useRef<string | null>(activeLocalBoardId);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastBridgeApplyRef = useRef<{ token: string; at: number } | null>(null);

  useEffect(() => {
    needsAuthRef.current = needsAuth;
  }, [needsAuth]);

  useEffect(() => {
    autoSaveEnabledRef.current = autoSaveEnabled;
  }, [autoSaveEnabled]);

  useEffect(() => {
    busyActionRef.current = busyAction;
  }, [busyAction]);

  const setActiveDriveFile = useCallback((file: DriveWhiteboardFile | null) => {
    activeDriveFileRef.current = file;
    setActiveDriveFileState(file);
  }, []);

  const clearPendingAutoSaveTimer = useCallback(() => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
  }, []);

  const setAutoSaveEnabled = useCallback(
    (enabled: boolean) => {
      setAutoSaveEnabledState(enabled);
      autoSaveEnabledRef.current = enabled;
      try {
        window.localStorage.setItem(AUTOSAVE_PREF_KEY, String(enabled));
      } catch {
        // ignore storage errors
      }
      if (!enabled) {
        clearPendingAutoSaveTimer();
        setSyncStatus((prev) => (prev === 'pending' ? 'idle' : prev));
      }
      addToast(
        enabled
          ? tr('Đã bật tự động lưu lên Google Drive', 'Google Drive auto-save enabled')
          : tr('Đã tắt tự động lưu lên Google Drive', 'Google Drive auto-save disabled'),
        'info'
      );
    },
    [addToast, clearPendingAutoSaveTimer]
  );

  const resetBoardSyncContext = useCallback(() => {
    clearPendingAutoSaveTimer();
    boardSessionRef.current += 1;
    lastSyncedSignatureRef.current = null;
    setActiveDriveFile(null);
    setSyncStatus('idle');
    setLastSyncedAt(null);
  }, [clearPendingAutoSaveTimer, setActiveDriveFile]);

  const clearError = useCallback(() => setError(null), []);

  const handleDriveError = useCallback(
    (err: unknown, fallback: string, silentToast = false) => {
      if (err instanceof DriveAuthError) {
        setNeedsAuth(true);
        needsAuthRef.current = true;
        setError({ message: err.message });
        setSyncStatus('error');
        addToast(err.message, 'info');
      } else {
        const raw = err instanceof Error && err.message ? err.message : fallback;
        const formatted = formatDriveErrorMessage(raw);
        setError(formatted);
        setSyncStatus('error');
        if (!silentToast) {
          addToast(formatted.message, 'error');
        }
      }
    },
    [addToast]
  );

  const buildCurrentPayload = () => {
    const state = useBoardStore.getState();
    return {
      title: state.title || tr('Bảng Trắng Mới', 'Untitled board'),
      elements: state.elements,
      assets: state.assets,
      boardType: state.boardType,
      boardPattern: state.boardPattern,
      notebookPaperSize: state.notebookPaperSize,
      mathGradeMode: state.mathGradeMode,
      version: 2,
      exportedAt: new Date().toISOString(),
    };
  };

  const getSignatureFromState = (state: ReturnType<typeof useBoardStore.getState>) => {
    return computeBoardSignature(state.title, state.elements, state.assets, {
      boardType: state.boardType,
      boardPattern: state.boardPattern,
      notebookPaperSize: state.notebookPaperSize,
      mathGradeMode: state.mathGradeMode,
    });
  };

  const getCurrentSignature = () => {
    return getSignatureFromState(useBoardStore.getState());
  };

  // Keep Drive sync context synchronized with the active board persisted in Zustand/IndexedDB.
  useEffect(() => {
    if (!hasLoaded) return;

    if (prevActiveLocalBoardIdRef.current !== activeLocalBoardId) {
      // Only treat as a board switch if switching between non-null boards or to null;
      // assigning the first local ID (null -> local_xxx) during first save keeps the same session.
      if (prevActiveLocalBoardIdRef.current !== null) {
        boardSessionRef.current += 1;
        clearPendingAutoSaveTimer();
      }
      prevActiveLocalBoardIdRef.current = activeLocalBoardId;
    }

    if (!activeDriveFileId) {
      clearPendingAutoSaveTimer();
      lastSyncedSignatureRef.current = null;
      if (activeDriveFileRef.current) {
        setActiveDriveFile(null);
      }
      if (!isAutoSavingRef.current) {
        setSyncStatus('idle');
        setLastSyncedAt(null);
      }
      return;
    }

    lastSyncedSignatureRef.current = driveSyncedSignature;
    const matched = files.find((f) => f.id === activeDriveFileId) || null;
    if (matched) {
      if (
        activeDriveFileRef.current?.id !== matched.id ||
        activeDriveFileRef.current?.modifiedTime !== matched.modifiedTime ||
        activeDriveFileRef.current?.name !== matched.name
      ) {
        setActiveDriveFile(matched);
      }
      setLastSyncedAt(matched.modifiedTime || null);
      const currentSig = getSignatureFromState(useBoardStore.getState());
      if (driveSyncedSignature && currentSig === driveSyncedSignature && !isAutoSavingRef.current) {
        setSyncStatus('saved');
      }
    } else if (activeDriveFileRef.current && activeDriveFileRef.current.id !== activeDriveFileId) {
      setActiveDriveFile(null);
    }
  }, [
    hasLoaded,
    activeLocalBoardId,
    activeDriveFileId,
    driveSyncedSignature,
    files,
    clearPendingAutoSaveTimer,
    setActiveDriveFile,
  ]);

  const runAutoSave = useCallback(async () => {
    clearPendingAutoSaveTimer();
    if (isAutoSavingRef.current) return;

    const state = useBoardStore.getState();
    const currentSig = getSignatureFromState(state);
    const decision = shouldTriggerDriveAutoSave({
      autoSaveEnabled: autoSaveEnabledRef.current,
      isAuthenticated: !needsAuthRef.current,
      hasLoaded: state.hasLoaded,
      hasActiveDriveFile: Boolean(activeDriveFileRef.current),
      activeDriveFileId: state.activeDriveFileId,
      hasUserEditedCurrentBoard: state.hasUserEditedCurrentBoard,
      elementCount: state.elements.length,
      currentSignature: currentSig,
      lastSyncedSignature: lastSyncedSignatureRef.current,
      isManualActionBusy: Boolean(busyActionRef.current),
    });

    if (decision === 'skip') {
      if (lastSyncedSignatureRef.current === currentSig && activeDriveFileRef.current) {
        setSyncStatus('saved');
      }
      return;
    }

    const sessionId = boardSessionRef.current;
    const targetFile = activeDriveFileRef.current;
    const payload = buildCurrentPayload();

    isAutoSavingRef.current = true;
    setSyncStatus('saving');

    const savePromise = (async () => {
      try {
        const saved =
          decision === 'update' && targetFile
            ? await updateDriveWhiteboardFile(targetFile.id, payload.title, payload)
            : await createDriveWhiteboardFile(payload.title, payload);

        // Ignore result if user switched or reset board mid-upload
        if (boardSessionRef.current !== sessionId) return;

        setActiveDriveFile(saved);
        setFiles((prev) => [saved, ...prev.filter((f) => f.id !== saved.id)]);
        lastSyncedSignatureRef.current = currentSig;
        setDriveSyncMeta({ driveFileId: saved.id, driveSyncedSignature: currentSig });
        setLastSyncedAt(saved.modifiedTime || new Date().toISOString());
        setError(null);

        // If user kept drawing during upload, schedule one follow-up sync
        const latestSig = getCurrentSignature();
        if (latestSig !== currentSig && autoSaveEnabledRef.current && !needsAuthRef.current) {
          setSyncStatus('pending');
          autoSaveTimerRef.current = setTimeout(() => {
            void runAutoSave();
          }, AUTOSAVE_DEBOUNCE_MS);
        } else {
          setSyncStatus('saved');
        }
      } catch (err) {
        if (boardSessionRef.current !== sessionId) return;
        handleDriveError(err, tr('Tự động lưu lên Google Drive không thành công.', 'Google Drive auto-save failed.'), true);
      } finally {
        isAutoSavingRef.current = false;
        inFlightAutoSaveRef.current = null;
      }
    })();

    inFlightAutoSaveRef.current = savePromise;
    await savePromise;
  }, [clearPendingAutoSaveTimer, handleDriveError, setActiveDriveFile, setDriveSyncMeta]);

  const flushAutoSaveNow = useCallback(async () => {
    if (!autoSaveEnabledRef.current || needsAuthRef.current) return;
    if (inFlightAutoSaveRef.current) {
      await inFlightAutoSaveRef.current;
    }
    await runAutoSave();
  }, [runAutoSave]);

  // Debounced auto-save watcher whenever board content/title changes
  useEffect(() => {
    if (!hasLoaded || needsAuth || !autoSaveEnabled) return;

    const currentSig = computeBoardSignature(title, elements, assets, {
      boardType,
      boardPattern,
      notebookPaperSize,
      mathGradeMode,
    });
    const decision = shouldTriggerDriveAutoSave({
      autoSaveEnabled,
      isAuthenticated: !needsAuth,
      hasLoaded,
      hasActiveDriveFile: Boolean(activeDriveFile),
      activeDriveFileId,
      hasUserEditedCurrentBoard,
      elementCount: elements.length,
      currentSignature: currentSig,
      lastSyncedSignature: lastSyncedSignatureRef.current,
      isManualActionBusy: Boolean(busyAction),
    });

    if (decision === 'skip') return;

    clearPendingAutoSaveTimer();
    if (!isAutoSavingRef.current) {
      setSyncStatus('pending');
    }

    autoSaveTimerRef.current = setTimeout(() => {
      void runAutoSave();
    }, AUTOSAVE_DEBOUNCE_MS);

    return () => {
      clearPendingAutoSaveTimer();
    };
  }, [
    title,
    elements,
    assets,
    boardType,
    boardPattern,
    notebookPaperSize,
    mathGradeMode,
    hasLoaded,
    hasUserEditedCurrentBoard,
    needsAuth,
    autoSaveEnabled,
    activeDriveFile,
    activeDriveFileId,
    busyAction,
    clearPendingAutoSaveTimer,
    runAutoSave,
  ]);

  const refreshFiles = useCallback(async () => {
    setIsLoadingFiles(true);
    setError(null);
    try {
      const workspace = await listDriveWorkspace();
      setAppFolder(workspace.folder);
      setFiles(workspace.files);
    } catch (err) {
      handleDriveError(err, tr('Không thể tải danh sách bảng từ Google Drive.', 'Could not load board list from Google Drive.'));
    } finally {
      setIsLoadingFiles(false);
    }
  }, [handleDriveError]);

  const organizeFilesIntoFolder = useCallback(async () => {
    setBusyAction('organize');
    setError(null);
    try {
      const folder = appFolder || (await ensureAppDriveFolder());
      setAppFolder(folder);
      const targets = findUnorganizedDriveFiles(files, folder.id);
      if (targets.length === 0) {
        addToast(
          tr(`Tất cả tệp đã nằm gọn trong thư mục "${folder.name}".`, `All files are already organized in the "${folder.name}" folder.`),
          'info'
        );
        return;
      }

      const updatedById = new Map<string, DriveWhiteboardFile>();
      for (const file of targets) {
        const moved = await moveDriveFileToFolder(file, folder.id);
        updatedById.set(moved.id, moved);
      }

      setFiles((prev) => prev.map((f) => updatedById.get(f.id) || f));
      addToast(
        tr(
          `Đã gom ${targets.length} tệp vào thư mục "${folder.name}" trên Google Drive`,
          `Moved ${targets.length} file(s) into "${folder.name}" on Google Drive`
        ),
        'success'
      );
    } catch (err) {
      handleDriveError(err, tr('Không thể gom các tệp cũ vào thư mục Google Drive.', 'Could not move older files into the Google Drive folder.'));
    } finally {
      setBusyAction(null);
    }
  }, [addToast, appFolder, files, handleDriveError]);

  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (signedInUser) => {
        setUser(signedInUser);
        setNeedsAuth(false);
      },
      (maybeUser) => {
        setUser(maybeUser);
        setNeedsAuth(true);
      }
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!needsAuth) {
      void refreshFiles();
    }
  }, [needsAuth, refreshFiles]);

  const signIn = useCallback(async (options?: { forceAccountPicker?: boolean }) => {
    setIsLoggingIn(true);
    setError(null);
    try {
      clearCachedDriveFolder();
      setAppFolder(null);
      const result = await googleSignIn(options);
      setUser(result.user);
      setNeedsAuth(false);
      needsAuthRef.current = false;
      addToast(
        tr(
          `Đã kết nối Google Drive (${result.user.email || result.user.displayName})`,
          `Connected to Google Drive (${result.user.email || result.user.displayName})`
        ),
        'success'
      );
      return true;
    } catch (err) {
      setError({ message: getGoogleAuthErrorMessage(err) });
      return false;
    } finally {
      setIsLoggingIn(false);
    }
  }, [addToast]);

  const applyBridgeToken = useCallback(
    (tokenString: string): boolean => {
      const trimmed = (tokenString || '').trim();
      const now = Date.now();
      if (
        lastBridgeApplyRef.current &&
        lastBridgeApplyRef.current.token === trimmed &&
        now - lastBridgeApplyRef.current.at < 3000
      ) {
        return true;
      }
      try {
        const session = parseAuthBridgeToken(trimmed);
        lastBridgeApplyRef.current = { token: trimmed, at: now };
        setBridgeSession(session, (u) => {
          setUser(u);
          setNeedsAuth(false);
          needsAuthRef.current = false;
        });
        clearCachedDriveFolder();
        setAppFolder(null);
        setError(null);
        addToast(
          tr(
            `Đã kết nối Google Drive qua trình duyệt (${session.user.email || session.user.displayName})`,
            `Connected to Google Drive via browser (${session.user.email || session.user.displayName})`
          ),
          'success'
        );
        void refreshFiles();
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : tr('Mã kết nối không hợp lệ.', 'Invalid connection code.');
        setError({ message: msg });
        addToast(msg, 'error');
        return false;
      }
    },
    [addToast, refreshFiles]
  );

  const signOut = useCallback(async () => {
    clearPendingAutoSaveTimer();
    clearCachedDriveFolder();
    boardSessionRef.current += 1;
    setBusyAction('logout');
    setError(null);
    try {
      await googleLogout();
      setUser(null);
      setNeedsAuth(true);
      needsAuthRef.current = true;
      setFiles([]);
      setAppFolder(null);
      setActiveDriveFile(null);
      lastSyncedSignatureRef.current = null;
      setSyncStatus('idle');
      setLastSyncedAt(null);
      addToast(tr('Đã ngắt kết nối Google Drive', 'Disconnected from Google Drive'), 'info');
    } finally {
      setBusyAction(null);
    }
  }, [addToast, clearPendingAutoSaveTimer, setActiveDriveFile]);

  const saveNewBoard = useCallback(
    async (options?: { onlyIfUnlinked?: boolean }) => {
      clearPendingAutoSaveTimer();
      if (inFlightAutoSaveRef.current) {
        await inFlightAutoSaveRef.current;
      }

      if (options?.onlyIfUnlinked && activeDriveFileRef.current) {
        const target = activeDriveFileRef.current;
        setBusyAction(`overwrite:${target.id}`);
        setError(null);
        setSyncStatus('saving');
        try {
          const payload = buildCurrentPayload();
          const sig = getCurrentSignature();
          const updated = await updateDriveWhiteboardFile(target.id, payload.title, payload);
          setActiveDriveFile(updated);
          lastSyncedSignatureRef.current = sig;
          setDriveSyncMeta({ driveFileId: updated.id, driveSyncedSignature: sig });
          setLastSyncedAt(updated.modifiedTime || new Date().toISOString());
          setSyncStatus('saved');
          setFiles((prev) => [updated, ...prev.filter((f) => f.id !== updated.id)]);
          addToast(
            tr(`Đã cập nhật "${updated.name}" trên Google Drive`, `Updated "${updated.name}" on Google Drive`),
            'success'
          );
          return updated;
        } catch (err) {
          handleDriveError(err, tr('Không thể cập nhật tệp trên Google Drive.', 'Could not update file on Google Drive.'));
          return null;
        } finally {
          setBusyAction(null);
        }
      }

      setBusyAction('save-new');
      setError(null);
      setSyncStatus('saving');
      try {
        const payload = buildCurrentPayload();
        const sig = getCurrentSignature();
        const saved = await createDriveWhiteboardFile(payload.title, payload);
        setActiveDriveFile(saved);
        lastSyncedSignatureRef.current = sig;
        setDriveSyncMeta({ driveFileId: saved.id, driveSyncedSignature: sig });
        setLastSyncedAt(saved.modifiedTime || new Date().toISOString());
        setSyncStatus('saved');
        setFiles((prev) => [saved, ...prev.filter((f) => f.id !== saved.id)]);
        addToast(
          tr(`Đã lưu "${saved.name}" lên Google Drive`, `Saved "${saved.name}" to Google Drive`),
          'success'
        );
        return saved;
      } catch (err) {
        handleDriveError(err, tr('Không thể lưu tệp bảng trắng lên Google Drive.', 'Could not save whiteboard file to Google Drive.'));
        return null;
      } finally {
        setBusyAction(null);
      }
    },
    [addToast, clearPendingAutoSaveTimer, handleDriveError, setActiveDriveFile, setDriveSyncMeta]
  );

  const overwriteBoard = useCallback(
    async (file: DriveWhiteboardFile) => {
      clearPendingAutoSaveTimer();
      if (inFlightAutoSaveRef.current) {
        await inFlightAutoSaveRef.current;
      }
      setBusyAction(`overwrite:${file.id}`);
      setError(null);
      setSyncStatus('saving');
      try {
        const payload = buildCurrentPayload();
        const sig = getCurrentSignature();
        const updated = await updateDriveWhiteboardFile(file.id, payload.title, payload);
        setActiveDriveFile(updated);
        lastSyncedSignatureRef.current = sig;
        setDriveSyncMeta({ driveFileId: updated.id, driveSyncedSignature: sig });
        setLastSyncedAt(updated.modifiedTime || new Date().toISOString());
        setSyncStatus('saved');
        setFiles((prev) => [updated, ...prev.filter((f) => f.id !== updated.id)]);
        addToast(
          tr(`Đã cập nhật "${updated.name}" trên Google Drive`, `Updated "${updated.name}" on Google Drive`),
          'success'
        );
        return updated;
      } catch (err) {
        handleDriveError(err, tr('Không thể cập nhật tệp trên Google Drive.', 'Could not update file on Google Drive.'));
        return null;
      } finally {
        setBusyAction(null);
      }
    },
    [addToast, clearPendingAutoSaveTimer, handleDriveError, setActiveDriveFile, setDriveSyncMeta]
  );

  const savePngSnapshot = useCallback(async () => {
    setBusyAction('save-png');
    setError(null);
    try {
      const state = useBoardStore.getState();
      const { exportBoardToPng } = await import('../engine/boardExporter');
      const rendered = await exportBoardToPng({
        elements: state.elements,
        assets: state.assets,
        isDarkMode: state.isDarkMode,
        boardPattern: state.boardPattern,
        boardType: state.boardType,
        paperBackground: state.paperBackground,
        notebookPaperSize: state.notebookPaperSize,
        includeBackground: true,
        includePattern: true,
        scale: 4,
      });
      const saved = await uploadDrivePngSnapshot(state.title, rendered.blob);
      setFiles((prev) => [saved, ...prev.filter((f) => f.id !== saved.id)]);
      addToast(
        tr(
          `Đã lưu ảnh PNG (${rendered.pixelWidth} × ${rendered.pixelHeight} px) lên Google Drive`,
          `Saved PNG image (${rendered.pixelWidth} × ${rendered.pixelHeight} px) to Google Drive`
        ),
        'success'
      );
      return saved;
    } catch (err) {
      handleDriveError(err, tr('Không thể tải ảnh PNG lên Google Drive.', 'Could not upload PNG image to Google Drive.'));
      return null;
    } finally {
      setBusyAction(null);
    }
  }, [addToast, handleDriveError]);

  const openBoardFile = useCallback(
    async (file: DriveWhiteboardFile, options?: { resetHistory?: boolean }) => {
      clearPendingAutoSaveTimer();
      boardSessionRef.current += 1;
      setBusyAction(`open:${file.id}`);
      setError(null);
      try {
        const payload = await downloadDriveWhiteboardFile(file.id);
        const resolvedTitle = payload.title || getDisplayBoardTitle(file);
        importBoardData({
          title: resolvedTitle,
          elements: payload.elements,
          assets: payload.assets,
          boardType: payload.boardType,
          boardPattern: payload.boardPattern,
          notebookPaperSize: payload.notebookPaperSize,
          mathGradeMode: payload.mathGradeMode,
          resetHistory: options?.resetHistory ?? false,
          driveFileId: file.id,
        });
        setActiveDriveFile(file);
        const nextState = useBoardStore.getState();
        const sig = getSignatureFromState(nextState);
        lastSyncedSignatureRef.current = sig;
        setDriveSyncMeta({ driveFileId: file.id, driveSyncedSignature: sig });
        setLastSyncedAt(file.modifiedTime || new Date().toISOString());
        setSyncStatus('saved');
        return true;
      } catch (err) {
        handleDriveError(err, tr('Không thể mở tệp bảng trắng từ Google Drive.', 'Could not open whiteboard file from Google Drive.'));
        return false;
      } finally {
        setBusyAction(null);
      }
    },
    [clearPendingAutoSaveTimer, handleDriveError, importBoardData, setActiveDriveFile, setDriveSyncMeta]
  );

  const renameFile = useCallback(
    async (file: DriveWhiteboardFile, newTitle: string) => {
      setBusyAction(`rename:${file.id}`);
      setError(null);
      try {
        const updated = await renameDriveFile(file.id, newTitle, isWhiteboardProjectFile(file));
        setFiles((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
        if (activeDriveFileRef.current?.id === updated.id) {
          setActiveDriveFile(updated);
          const displayTitle = getDisplayBoardTitle(updated);
          useBoardStore.getState().setTitle(displayTitle);
          const nextState = useBoardStore.getState();
          const sig = getSignatureFromState(nextState);
          lastSyncedSignatureRef.current = sig;
          setDriveSyncMeta({ driveFileId: updated.id, driveSyncedSignature: sig });
        }
        addToast(
          tr(`Đã đổi tên thành "${getDisplayBoardTitle(updated)}"`, `Renamed to "${getDisplayBoardTitle(updated)}"`),
          'success'
        );
        return true;
      } catch (err) {
        handleDriveError(err, tr('Không thể đổi tên tệp trên Google Drive.', 'Could not rename file on Google Drive.'));
        return false;
      } finally {
        setBusyAction(null);
      }
    },
    [addToast, handleDriveError, setActiveDriveFile, setDriveSyncMeta]
  );

  const deleteFile = useCallback(
    async (file: DriveWhiteboardFile) => {
      setBusyAction(`delete:${file.id}`);
      setError(null);
      try {
        await deleteDriveFile(file.id);
        setFiles((prev) => prev.filter((f) => f.id !== file.id));
        if (
          activeDriveFileRef.current?.id === file.id ||
          useBoardStore.getState().activeDriveFileId === file.id
        ) {
          clearPendingAutoSaveTimer();
          setActiveDriveFile(null);
          lastSyncedSignatureRef.current = null;
          setDriveSyncMeta({ driveFileId: null, driveSyncedSignature: null });
          setSyncStatus('idle');
          setLastSyncedAt(null);
        }
        addToast(
          tr(`Đã xóa "${file.name}" khỏi Google Drive`, `Deleted "${file.name}" from Google Drive`),
          'info'
        );
        return true;
      } catch (err) {
        handleDriveError(err, tr('Không thể xóa tệp trên Google Drive.', 'Could not delete file on Google Drive.'));
        return false;
      } finally {
        setBusyAction(null);
      }
    },
    [addToast, clearPendingAutoSaveTimer, handleDriveError, setActiveDriveFile, setDriveSyncMeta]
  );

  const unorganizedCount = appFolder ? findUnorganizedDriveFiles(files, appFolder.id).length : 0;

  return {
    user,
    needsAuth,
    files,
    appFolder,
    unorganizedCount,
    isLoadingFiles,
    isLoggingIn,
    busyAction,
    error,
    activeDriveFile,
    autoSaveEnabled,
    syncStatus,
    lastSyncedAt,
    setAutoSaveEnabled,
    clearError,
    setActiveDriveFile,
    resetBoardSyncContext,
    flushAutoSaveNow,
    organizeFilesIntoFolder,
    signIn,
    signOut,
    refreshFiles,
    saveNewBoard,
    overwriteBoard,
    savePngSnapshot,
    openBoardFile,
    renameFile,
    deleteFile,
    applyBridgeToken,
  };
}
