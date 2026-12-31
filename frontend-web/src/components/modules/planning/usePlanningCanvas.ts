import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PlannedGridItem,
  PlanningHistorySnapshot,
  PlanningLayerCounts,
  PlanningLayerToggles,
  PlanningToolMode,
  PlanningWireConnection,
} from './planning';
import {
  createDraftWithFallback,
  listDraftsWithFallback,
  loadInitialPlanningDraft,
  PlanningDraftRecord,
  promoteDraftWithFallback,
  saveDraftWithFallback,
} from './drawingService';
import type { PlanningSandboxProps } from './planning';
import { loadSession } from '../../../services/authService';
const selectionKey = () => 'gridx.workspace.' + loadSession()?.user_id;
function remembered(code:string) {
  try { return code === 'DRAFT-MRT-2026-01' ? sessionStorage.getItem(selectionKey()) || code : code; }
  catch { return code; }
}
import { mockMode } from './planningApi';
import { cacheHistory, forgetHistory, restoreHistory } from './canvasMemory';
import { deleteWorkspace } from './drawingService';
import { evaluateDraftValidation } from './planningValidation';
import { DEFAULT_PLANNING_LAYERS, INITIAL_BASE_COUNTS, TOOL_TO_KIND_MAP } from './planningCanvasDefaults';

export { DEFAULT_PLANNING_LAYERS, TOOL_TO_KIND_MAP };

type FailedAction = 'load' | 'save' | 'promote' | null;
type DraftModalMode = 'switch' | 'create';

export const usePlanningCanvas = ({
  draftCode = 'DRAFT-MRT-2026-01',
  selectedAssetId = null,
  layers,
  onLayersChange,
  isCollapsed = false,
  mapViewport = null,
  onPromoteToLiveMapData,
  children,
}: PlanningSandboxProps) => {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const prevPropDraftCodeRef = useRef<string | undefined>(draftCode);
  const [currentDraftCode, setCurrentDraftCode] = useState<string>(() => remembered(draftCode));
  const [drafts, setDrafts] = useState<PlanningDraftRecord[]>([]);
  const [isDraftModalOpen, setIsDraftModalOpen] = useState(false);
  const [draftModalMode, setDraftModalMode] = useState<DraftModalMode>('switch');
  const [isLoadingDrafts, setIsLoadingDrafts] = useState(false);
  // Per-draft layer state so each draft behaves as its own draft layer
  const [draftLayersByCode, setDraftLayersByCode] = useState<
    Record<string, PlanningLayerToggles>
  >({});
  const activeLayers: PlanningLayerToggles = useMemo(
    () =>
      layers ??
      draftLayersByCode[currentDraftCode] ?? { ...DEFAULT_PLANNING_LAYERS },
    [layers, draftLayersByCode, currentDraftCode]
  );
  const [isLayerCardOpen, setIsLayerCardOpen] = useState(true);
  const [isLayerCardMinimized, setIsLayerCardMinimized] = useState(false);
  const [isValidationOpen, setIsValidationOpen] = useState(false);

  const [activeTool, setActiveTool] = useState<PlanningToolMode>('select');
  const [items, setItems] = useState<PlannedGridItem[]>([]);
  const [wires, setWires] = useState<PlanningWireConnection[]>([]);
  const [baseCounts, setBaseCounts] =
    useState<PlanningLayerCounts>(INITIAL_BASE_COUNTS);

  const [undoStack, setUndoStack] = useState<PlanningHistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<PlanningHistorySnapshot[]>([]);

  const [focusedItemId, setFocusedItemId] = useState<string | null>(
    selectedAssetId
  );
  const [isSaving, setIsSaving] = useState(false);
  const [isPromoting, setIsPromoting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [lastFailedAction, setLastFailedAction] = useState<FailedAction>(null);

  useEffect(() => {
    if (draftCode && draftCode !== prevPropDraftCodeRef.current) {
      prevPropDraftCodeRef.current = draftCode;
      setCurrentDraftCode(draftCode);
    }
  }, [draftCode]);
  useEffect(() => {
    if (selectedAssetId !== undefined) {
      setFocusedItemId(selectedAssetId);
    }
  }, [selectedAssetId]);
  const queue = useRef(Promise.resolve());
  const loadVersion = useRef(0);
  const [loadedCode, setLoadedCode] = useState('');
  const [savedId, setSavedId] = useState('');
  const ready = loadedCode === currentDraftCode;
  const loadDraftData = useCallback(async (targetDraftCode: string) => {
    const version = ++loadVersion.current;
    setLoadedCode('');
    setSavedId('');
    setFocusedItemId(null);
    setActiveTool('select');
    setIsValidationOpen(false);
    setItems([]);
    setWires([]);
    setUndoStack([]);
    setRedoStack([]);
    setApiError(null);
    setLastFailedAction(null);
    try {
      await queue.current;
      const data = await loadInitialPlanningDraft(targetDraftCode);
      if (version !== loadVersion.current) return;
      const code = data.draftCode ?? targetDraftCode;
      if (code !== targetDraftCode) { setCurrentDraftCode(code); return; }
      try { sessionStorage.setItem(selectionKey(),code); } catch { /* Storage disabled */ }
      const id = mockMode ? code : data.id || '';
      const memory = id ? restoreHistory(id, {items:data.items,wires:data.wires}) : null;
      setSavedId(id);
      setLoadedCode(code);
      setItems(data.items);
      setWires(data.wires);
      setBaseCounts(data.baseCounts);
      const restoredLayers = memory?.layers ?? DEFAULT_PLANNING_LAYERS;
      onLayersChange?.(restoredLayers);
      setDraftLayersByCode(prev => ({...prev,[code]:restoredLayers}));
      setUndoStack(memory?.undo ?? []);
      setRedoStack(memory?.redo ?? []);
      setActiveTool('select');
    } catch (err) {
      if (version !== loadVersion.current) return;
      setApiError(
        err instanceof Error
          ? err.message
          : 'Unable to load draft from server.'
      );
      setLastFailedAction('load');
    }
  }, []);

  useEffect(() => {
    if (ready && savedId && !isSaving && lastFailedAction !== 'save')
      cacheHistory(savedId,{snapshot:{items,wires},undo:undoStack,redo:redoStack,layers:activeLayers});
  },[ready,savedId,isSaving,lastFailedAction,items,wires,undoStack,redoStack,activeLayers]);

  const refreshDraftsList = useCallback(async (activeCode: string) => {
    setIsLoadingDrafts(true);
    try {
      const list = await listDraftsWithFallback(activeCode);
      setDrafts(list);
    } catch (err) {
      setApiError(String(err));
      setLastFailedAction('load');
    } finally {
      setIsLoadingDrafts(false);
    }
  }, []);
  useEffect(() => {
    let isMounted = true;
    void loadDraftData(currentDraftCode).then(() => {
      if (isMounted) {
        void refreshDraftsList(currentDraftCode);
      }
    });
    return () => {
      isMounted = false;
    };
  }, [currentDraftCode, loadDraftData, refreshDraftsList]);
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveTool('select');
        setIsDraftModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const isValidationBlocked = mockMode && evaluateDraftValidation(items, wires).isBlocked;
  const persistDraftSnapshot = useCallback(
    async (
      targetDraftCode: string,
      snapshot: { items: PlannedGridItem[]; wires: PlanningWireConnection[] }
    ) => {
      if (!ready) return false;
      setIsSaving(true);
      setApiError(null);
      setLastFailedAction(null);
      const task = queue.current.then(() => saveDraftWithFallback(targetDraftCode, snapshot));
      const pending = task.then(() => undefined, () => undefined);
      queue.current = pending;
      try {
        const id = await task;
        if (id) {
          setSavedId(id);
          setDrafts(prev=>[{...prev.find(d=>d.draftCode===targetDraftCode),draftCode:targetDraftCode,id,...snapshot},
            ...prev.filter(d=>d.draftCode!==targetDraftCode)]);
        }
        if (pending === queue.current) {
          setApiError(null);
          setLastFailedAction(null);
        }
        return true;
      } catch (err) {
        setApiError(
          err instanceof Error ? err.message : 'Failed to save draft changes.'
        );
        setLastFailedAction('save');
        return false;
      } finally {
        if (pending === queue.current) setIsSaving(false);
      }
    },
    [ready]
  );
  const handleLayersUpdate = (nextLayers: PlanningLayerToggles) => {
    if (onLayersChange) {
      onLayersChange(nextLayers);
    } else {
      setDraftLayersByCode((prev) => ({
        ...prev,
        [currentDraftCode]: nextLayers,
      }));
    }
  };
  const handleToggleLayer = (key: keyof PlanningLayerToggles) => {
    handleLayersUpdate({
      ...activeLayers,
      [key]: !activeLayers[key],
    });
  };
  const commitTopologyChange = (
    nextItems: PlannedGridItem[],
    nextWires: PlanningWireConnection[]
  ) => {
    setUndoStack((prev) => [...prev, { items, wires }]);
    setRedoStack([]);
    setItems(nextItems);
    setWires(nextWires);
    void persistDraftSnapshot(currentDraftCode, {items:nextItems,wires:nextWires});
  };
  const removeDraft = async () => {
    if (!ready || !savedId || isSaving) throw new Error('Wait for the draft to finish saving.');
    await deleteWorkspace(savedId,currentDraftCode);
    forgetHistory(savedId);
    const rest = drafts.filter(d=>d.draftCode!==currentDraftCode);
    setDrafts(rest);
    const next = rest[0]?.draftCode ?? 'DRAFT-MRT-2026-01';
    setLoadedCode('');
    setSavedId('');
    setIsDraftModalOpen(false);
    setItems([]); setWires([]); setUndoStack([]); setRedoStack([]);
    if (next === currentDraftCode) await loadDraftData(next);
    else setCurrentDraftCode(next);
  };
  const deleteSelection = async (next:PlanningHistorySnapshot) => {
    if (!ready || isSaving) throw new Error('Please wait for the save to finish.');
    if (!await persistDraftSnapshot(currentDraftCode,next)) throw new Error('Deletion failed. Check the connection and retry.');
    setUndoStack(prev=>[...prev,{items,wires}]); setRedoStack([]);
    setItems(next.items); setWires(next.wires);
    setActiveTool('select'); setFocusedItemId(null);
  };
  const handleSelectTool = setActiveTool;
  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previousSnapshot = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, { items, wires }]);
    setItems(previousSnapshot.items);
    setWires(previousSnapshot.wires);
    setActiveTool('select');
    void persistDraftSnapshot(currentDraftCode, previousSnapshot);
  };
  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const nextSnapshot = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, { items, wires }]);
    setItems(nextSnapshot.items);
    setWires(nextSnapshot.wires);
    setActiveTool('select');
    void persistDraftSnapshot(currentDraftCode, nextSnapshot);
  };

  const handleManualSave = async () => {
    await persistDraftSnapshot(currentDraftCode, { items, wires });
  };
  const handlePromoteDraft = async () => {
    if (isPromoting || isSaving) return;
    if (isValidationBlocked) {
        return;
    }
    setIsPromoting(true);
    setApiError(null);
    setLastFailedAction(null);
    try {
      const result = await promoteDraftWithFallback(
        currentDraftCode,
        items,
        wires
      );
      setItems(result.approvedItems);
      onPromoteToLiveMapData?.(result.approvedItems);
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : 'Failed to promote draft.'
      );
      setLastFailedAction('promote');
    } finally {
      setIsPromoting(false);
    }
  };
  const handleRetryLastAction = async () => {
    if (lastFailedAction === 'load') {
      await loadDraftData(currentDraftCode);
    } else if (lastFailedAction === 'save') {
      await persistDraftSnapshot(currentDraftCode, { items, wires });
    } else if (lastFailedAction === 'promote') {
      await handlePromoteDraft();
    }
  };

  const handleSwitchDraft = (nextCode: string) => {
    if (isSaving || !nextCode || nextCode === currentDraftCode) return;
    setCurrentDraftCode(nextCode);
    setFocusedItemId(null);
  };

  // Database drawings start empty. The first edit references an approved source.
  const handleCreateDraft = async (nextCode: string, title?: string) => {
    const normalizedCode = nextCode.trim().toUpperCase();
    if (!normalizedCode) return;

    const created = await createDraftWithFallback(normalizedCode, title);
    setDrafts(prev => [created, ...prev.filter(d => d.draftCode !== normalizedCode)]);
    setCurrentDraftCode(normalizedCode);
    setFocusedItemId(null);
    if (normalizedCode === currentDraftCode) await loadDraftData(normalizedCode);
  };
  const openDraftModal = (mode: DraftModalMode) => {
    setDraftModalMode(mode);
    void refreshDraftsList(currentDraftCode);
    setIsDraftModalOpen(true);
  };
  return {
    canvasRef, currentDraftCode, drafts, isDraftModalOpen,
    setIsDraftModalOpen, draftModalMode, isLoadingDrafts, activeLayers,
    isLayerCardOpen, setIsLayerCardOpen, isLayerCardMinimized, setIsLayerCardMinimized,
    isValidationOpen, setIsValidationOpen, activeTool, items,
    wires, baseCounts, undoStack, redoStack,
    commitTopologyChange, focusedItemId, isSaving, isPromoting,
    apiError, isValidationBlocked, handleLayersUpdate, handleToggleLayer,
    handleSelectTool, handleUndo,
    handleRedo, handleManualSave, handlePromoteDraft, handleRetryLastAction,
    handleSwitchDraft, handleCreateDraft, openDraftModal, children,
    mapViewport, isCollapsed, ready, savedId, removeDraft, setFocusedItemId, deleteSelection, lastFailedAction
  };
};
