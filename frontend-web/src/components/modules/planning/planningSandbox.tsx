
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PlannedAssetKind,
  PlannedGridItem,
  PlanningHistorySnapshot,
  PlanningLayerCounts,
  PlanningLayerToggles,
  PlanningToolMode,
  PlanningWireConnection,
} from './planning';
import {
  calculateLayerCounts,
  createDraftWithFallback,
  createPlannedAsset,
  createWireConnection,
  getSeedPlanningDraft,
  listDraftsWithFallback,
  loadInitialPlanningDraft,
  PlanningDraftRecord,
  PlanningFeasibility,
  advancePlanningDraft,
  type DraftAccess,
  rememberPlanningDraft,
  saveDraftWithFallback,
} from './planningService';
import { loadSession, type AuthSession } from '../../../services/authService';
import { DraftSwitcherModal } from './draftSwitcher';
import { PlanningBottomToolbar } from './bottomToolBar';
import { DraftValidationCard } from './draftValidation';
import { MapLayer } from '../../layout/mapLayerFloatingCard';
import { GisMapViewport } from '../gis/GisMap';
import { GridAssetIcon } from '../../common/GridAssetIcon';
import { normalizeAssetKind } from '../../common/gridAssetSvg';
import './planningSandbox.css';

export const DEFAULT_PLANNING_LAYERS: PlanningLayerToggles = {
  substations: true,
  feeders: true,
  poles: true,
  conductors: true,
  transformers: true,
  switches: true,
  meters: true,
};

const INITIAL_BASE_COUNTS: PlanningLayerCounts = {
  transformers: 0,
  poles: 0,
  meters: 0,
  switches: 0,
};

const BASE_MAP_ZOOM = 16;
type FailedAction = 'load' | 'save' | 'promote' | null;
type DraftModalMode = 'switch' | 'create';

export interface PlanningSandboxProps {
  accessToken: string;
  draftCode?: string;
  selectedAssetId?: string | null;
  layers?: PlanningLayerToggles;
  onLayersChange?: (nextLayers: PlanningLayerToggles) => void;
  isCollapsed?: boolean;
  mapViewport?: GisMapViewport | null;
  onPromoteToLiveMapData?: (approvedItems: PlannedGridItem[]) => void;
  children?: React.ReactNode;
}

const TOOL_TO_KIND_MAP: Partial<Record<PlanningToolMode, PlannedAssetKind>> = {
  'add-transformer': 'transformer',
  'add-pole': 'pole',
  'add-switch': 'switch',
  'connect-home': 'home_connection',
};

export const PlanningSandbox: React.FC<PlanningSandboxProps> = props => {
  const session = loadSession();
  if (!session || session.access_token !== props.accessToken || props.accessToken.startsWith('mock-jwt-token-')) {
    return <div role="alert">Sign in with the backend online to use Planning.</div>;
  }
  if (session.role === 'FIELD_SURVEYOR') {
    return <div role="alert">Planning requires an engineer or administrator account.</div>;
  }
  return <PlanningCanvas key={session.user_id} {...props} session={session} />;
};

const PlanningCanvas: React.FC<PlanningSandboxProps & { session: AuthSession }> = ({
  session,
  accessToken,
  draftCode = 'DRAFT-MRT-2026-01',
  selectedAssetId = null,
  layers,
  onLayersChange,
  isCollapsed = false,
  mapViewport = null,
  onPromoteToLiveMapData,
  children,
}) => {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const prevPropDraftCodeRef = useRef<string | undefined>(draftCode);

  const [currentDraftCode, setCurrentDraftCode] = useState<string>(draftCode);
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
  const [feasibility, setFeasibility] =
    useState<PlanningFeasibility | null>(null);

  const [undoStack, setUndoStack] = useState<PlanningHistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<PlanningHistorySnapshot[]>([]);

  const [pendingWireSourceId, setPendingWireSourceId] = useState<string | null>(
    null
  );
  const [focusedItemId, setFocusedItemId] = useState<string | null>(
    selectedAssetId
  );

  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const revision = useRef(0);
  const preparedCanvas = useRef<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isPromoting, setIsPromoting] = useState(false);
  const [access, setAccess] = useState<DraftAccess | null>(null);
  const active = access?.code === currentDraftCode ? access : null;
  const admin = session.role === 'SUPER_ADMIN';
  const canEdit = !!active && !isPromoting &&
    (admin || active.authorId === session.user_id) &&
    (active.status === 'STAGED_DRAFT' || active.status === 'REJECTED');
  const action = admin && active?.status === 'PENDING_APPROVAL' ? 'promote'
    : canEdit && active?.status === 'STAGED_DRAFT' ? 'submit' : null;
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

  // Load the selected draft using the authenticated backend request.
  const loadDraftData = useCallback(
    async (targetDraftCode: string) => {
      setAccess(null);
      setActiveTool('select');
      setPendingWireSourceId(null);
      const version = ++revision.current;
      setApiError(null);
      setLastFailedAction(null);
      setFeasibility(null);

      try {
        await saveQueue.current;
        if (version !== revision.current) return;
        const data = await loadInitialPlanningDraft(
          targetDraftCode,
          accessToken
        );

        if (version !== revision.current) return;
        setAccess(data.access);
        const code = data.resolvedCode;
        rememberPlanningDraft(accessToken, code);
        if (code !== targetDraftCode) {
          preparedCanvas.current = code;
          setCurrentDraftCode(code);
        }
        setItems(data.items);
        setWires(data.wires);
        setBaseCounts(data.baseCounts);
        setFeasibility(data.feasibility);

        setDraftLayersByCode((prev) => ({
          ...prev,
          [code]:
            prev[code] ?? { ...DEFAULT_PLANNING_LAYERS },
        }));

        setUndoStack([]);
        setRedoStack([]);
        setPendingWireSourceId(null);
      } catch (err) {
        if (version !== revision.current) return;
        setApiError(
          err instanceof Error
            ? err.message
            : 'Unable to load planning draft.'
        );
        setLastFailedAction('load');
      }
    },
    [accessToken]
  );

  // Refresh the list of available drafts.
  const refreshDraftsList = useCallback(
    async (activeCode: string) => {
      setIsLoadingDrafts(true);

      try {
        const list = await listDraftsWithFallback(activeCode, accessToken);

        setDrafts((prev) => {
          const merged = [...list];

          for (const localDraft of prev) {
            if (
              !merged.some(
                (item) => item.draftCode === localDraft.draftCode
              )
            ) {
              merged.unshift(localDraft);
            }
          }

          return merged;
        });
      } catch (err) {
        setApiError(
          err instanceof Error
            ? err.message
            : 'Unable to load the drafts list.'
        );
      } finally {
        setIsLoadingDrafts(false);
      }
    },
    [accessToken]
  );

  useEffect(() => {
    let isMounted = true;

    // New and restored drafts already have their canvas in state.
    if (preparedCanvas.current === currentDraftCode) {
      preparedCanvas.current = null;
      void refreshDraftsList(currentDraftCode);
      return;
    }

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
        setPendingWireSourceId(null);
        setActiveTool('select');
        setIsDraftModalOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const isValidationBlocked = useMemo(
    () =>
      items.length === 0 ||
      feasibility === null ||
      feasibility.overall === 'BLOCKED',
    [items.length, feasibility]
  );

  // Save the draft to the authenticated backend.
  const persistDraftSnapshot = useCallback(
    async (
      targetDraftCode: string,
      snapshot: {
        items: PlannedGridItem[];
        wires: PlanningWireConnection[];
      }
    ) => {
      // Each save replaces the full draft. Keep writes in edit order.
      const version = ++revision.current;
      const write = saveQueue.current.then(() =>
        saveDraftWithFallback(targetDraftCode, snapshot, accessToken)
      );
      // A failed write must not prevent a later edit or retry.
      saveQueue.current = write.then(() => undefined, () => undefined);
      const pending = saveQueue.current;

      setIsSaving(true);
      setApiError(null);
      setLastFailedAction(null);
      setFeasibility(null);

      try {
        const result = await write;
        if (version !== revision.current) return;

        setAccess(prev => prev?.code === targetDraftCode ? { ...prev, status: result.status } : prev);
        setFeasibility(result.feasibility);
        if (result.usedFallback) {
          setApiError('Planning draft could not be saved to the backend.');
          setLastFailedAction('save');
        }
      } catch (err) {
        if (version !== revision.current) return;
        setApiError(
          err instanceof Error ? err.message : 'Failed to save draft changes.'
        );
        setLastFailedAction('save');
      } finally {
        if (saveQueue.current === pending) setIsSaving(false);
      }
    },
    [accessToken]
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
    setIsValidationOpen(true);

    void persistDraftSnapshot(currentDraftCode, {
      items: nextItems,
      wires: nextWires,
    });
  };

  const handleSelectTool = (tool: PlanningToolMode) => {
    setActiveTool(tool);

    if (tool !== 'draw-line') {
      setPendingWireSourceId(null);
    }
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const kindToPlace = TOOL_TO_KIND_MAP[activeTool];

    if (!canEdit || !kindToPlace || !canvasRef.current) {
      return;
    }

    const rect = canvasRef.current.getBoundingClientRect();

    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }

    const xPercent = ((e.clientX - rect.left) / rect.width) * 100;
    const yPercent = ((e.clientY - rect.top) / rect.height) * 100;
    const lngLat = mapViewport?.unprojectClientPoint(e.clientX, e.clientY);

    const newItem = createPlannedAsset({
      draftCode: currentDraftCode,
      kind: kindToPlace,
      position: {
        xPercent,
        yPercent,
        lat: lngLat?.lat,
        lng: lngLat?.lng,
      },
    });

    const nextItems = [...items, newItem];

    commitTopologyChange(nextItems, wires);
    setFocusedItemId(newItem.id);
  };

  const handleAssetClick = (
    e: React.MouseEvent<HTMLButtonElement>,
    clickedItem: PlannedGridItem
  ) => {
    e.stopPropagation();

    if (canEdit && activeTool === 'draw-line') {
      if (!pendingWireSourceId) {
        setPendingWireSourceId(clickedItem.id);
        setFocusedItemId(clickedItem.id);
        return;
      }

      if (pendingWireSourceId === clickedItem.id) {
        setPendingWireSourceId(null);
        return;
      }

      const sourceItem = items.find((item) => item.id === pendingWireSourceId);
      const wireKind: PlanningWireConnection['kind'] =
        clickedItem.kind === 'home_connection' ||
        sourceItem?.kind === 'home_connection'
          ? 'service_drop'
          : 'lv_line';

      const newWire = createWireConnection(
        currentDraftCode,
        pendingWireSourceId,
        clickedItem.id,
        wires,
        wireKind
      );

      if (newWire) {
        commitTopologyChange(items, [...wires, newWire]);
      }

      setPendingWireSourceId(null);
      setFocusedItemId(clickedItem.id);
      return;
    }

    setFocusedItemId((prev) =>
      prev === clickedItem.id ? null : clickedItem.id
    );
  };

  const handleUndo = () => {
    if (!canEdit || undoStack.length === 0) return;

    const previousSnapshot = undoStack[undoStack.length - 1];

    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, { items, wires }]);
    setItems(previousSnapshot.items);
    setWires(previousSnapshot.wires);
    setPendingWireSourceId(null);

    void persistDraftSnapshot(currentDraftCode, previousSnapshot);
  };

  const handleRedo = () => {
    if (!canEdit || redoStack.length === 0) return;

    const nextSnapshot = redoStack[redoStack.length - 1];

    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, { items, wires }]);
    setItems(nextSnapshot.items);
    setWires(nextSnapshot.wires);
    setPendingWireSourceId(null);

    void persistDraftSnapshot(currentDraftCode, nextSnapshot);
  };

  const handleManualSave = async () => {
    await persistDraftSnapshot(currentDraftCode, { items, wires });
  };

  const handlePromoteDraft = async () => {
    if (!action || isPromoting || isSaving) return;

    if (isValidationBlocked) {
      setIsValidationOpen(true);
      return;
    }

    setIsPromoting(true);
    setApiError(null);
    setLastFailedAction(null);

    try {
      const status = await advancePlanningDraft(currentDraftCode, action, accessToken);
      setAccess(prev => prev && { ...prev, status });
      setActiveTool('select');
      setPendingWireSourceId(null);
      if (status === 'PROMOTED_LIVE') {
        const approved = items.map(item => ({ ...item, status: 'approved' as const }));
        setItems(approved);
        onPromoteToLiveMapData?.(approved);
      }
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : 'Failed to update approval status.'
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

  // Creates a new draft layer populated with live starter grid topology.
  const handleCreateDraft = async (nextCode: string, title?: string) => {
    const normalizedCode = nextCode.trim().toUpperCase();

    if (!normalizedCode) return;

    try {
      const created = await createDraftWithFallback(
        normalizedCode,
        title,
        accessToken
      );

      const seed = getSeedPlanningDraft(created.draftCode);

      const liveItems =
        created.items && created.items.length > 0
          ? created.items
          : seed.items;

      const liveWires =
        created.wires && created.wires.length > 0
          ? created.wires
          : seed.wires;

      const newRecord: PlanningDraftRecord = {
        ...created,
        draftCode: created.draftCode,
        title: created.title ?? title,
        items: liveItems,
        wires: liveWires,
      };

      setDrafts((prev) => {
        const filtered = prev.filter(
          (d) => d.draftCode !== newRecord.draftCode
        );

        return [newRecord, ...filtered];
      });

      setDraftLayersByCode((prev) => ({
        ...prev,
        [newRecord.draftCode]: { ...DEFAULT_PLANNING_LAYERS },
      }));

      rememberPlanningDraft(accessToken, newRecord.draftCode);
      setAccess({ code: newRecord.draftCode, authorId: session.user_id, status: 'STAGED_DRAFT' });
      preparedCanvas.current = newRecord.draftCode;
      setCurrentDraftCode(newRecord.draftCode);
      setItems(liveItems);
      setWires(liveWires);
      setBaseCounts(seed.baseCounts);
      setFeasibility(created.feasibility ?? null);
      setUndoStack([]);
      setRedoStack([]);
      setFocusedItemId(null);
      setPendingWireSourceId(null);

      await persistDraftSnapshot(newRecord.draftCode, {
        items: liveItems,
        wires: liveWires,
      });
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : 'Failed to create planning draft.'
      );
      setLastFailedAction(null);
    }
  };

  const openDraftModal = (mode: DraftModalMode) => {
    setDraftModalMode(mode);
    void refreshDraftsList(currentDraftCode);
    setIsDraftModalOpen(true);
  };

  const getProjectedPercent = useCallback(
    (item: PlannedGridItem) => {
      if (
        mapViewport &&
        typeof item.position.lng === 'number' &&
        typeof item.position.lat === 'number'
      ) {
        const projected = mapViewport.projectLngLat(
          item.position.lng,
          item.position.lat
        );

        if (projected) {
          return projected;
        }
      }

      return {
        xPercent: item.position.xPercent,
        yPercent: item.position.yPercent,
      };
    },
    [mapViewport]
  );

  const liveLayerCounts = useMemo(
    () => calculateLayerCounts(baseCounts, items),
    [baseCounts, items]
  );

  const visibleItems = useMemo(() => {
    return items.filter((item) => {
      if (item.kind === 'transformer') return activeLayers.transformers;
      if (item.kind === 'pole') return activeLayers.poles;
      if (item.kind === 'switch') return activeLayers.switches;
      if (item.kind === 'home_connection') return activeLayers.meters;
      return true;
    });
  }, [items, activeLayers]);

  const projectedPositionById = useMemo(() => {
    const map = new Map<string, { xPercent: number; yPercent: number }>();

    // Wire endpoints must remain available even when their marker layer is hidden.
    for (const item of items) {
      map.set(item.id, getProjectedPercent(item));
    }

    return map;
  }, [items, getProjectedPercent]);

  const pendingWireSourceLabel = useMemo(() => {
    if (!pendingWireSourceId) return null;

    const source = items.find((item) => item.id === pendingWireSourceId);

    return source ? source.generatedAssetId : null;
  }, [items, pendingWireSourceId]);

  const currentZoom = mapViewport?.zoom ?? BASE_MAP_ZOOM;
  const safeZoom = currentZoom > 0 ? currentZoom : BASE_MAP_ZOOM;

  const markerScale = Math.max(
    0.5,
    Math.min(1.8, BASE_MAP_ZOOM / safeZoom)
  );

  const isPlacingMode = Boolean(TOOL_TO_KIND_MAP[activeTool]);

  const markerStyle = (item: PlannedGridItem): React.CSSProperties => {
    const coords = projectedPositionById.get(item.id) ?? {
      xPercent: item.position.xPercent,
      yPercent: item.position.yPercent,
    };

    return {
      left: `${coords.xPercent}%`,
      top: `${coords.yPercent}%`,
      '--gx-marker-scale': markerScale,
    } as React.CSSProperties;
  };

  return (
    <section
      className={`gx-sandbox-shell is-full-width ${
        isCollapsed ? 'is-sidebar-collapsed' : ''
      }`}
      aria-label="Planning Mode Workspace"
    >
      <div
        ref={canvasRef}
        onClick={handleCanvasClick}
        className={`gx-sandbox-canvas ${
          isPlacingMode ? 'is-placing-cursor' : ''
        }`}
      >
        {children}

        {activeLayers.conductors && (
          <svg
            className="gx-sandbox-wires-svg"
            aria-label="Planned Wire Connections"
          >
            {wires.map((wire) => {
              const fromCoords = projectedPositionById.get(wire.fromAssetId);
              const toCoords = projectedPositionById.get(wire.toAssetId);

              if (!fromCoords || !toCoords) return null;

              const isServiceDrop = wire.kind === 'service_drop';

              return (
                <g key={wire.id}>
                  <line
                    x1={`${fromCoords.xPercent}%`}
                    y1={`${fromCoords.yPercent}%`}
                    x2={`${toCoords.xPercent}%`}
                    y2={`${toCoords.yPercent}%`}
                    className={`gx-wire-line ${
                      isServiceDrop ? 'is-service-drop' : 'is-lv-line'
                    }`}
                  />
                </g>
              );
            })}
          </svg>
        )}

        <div className="gx-sandbox-markers-layer">
          {visibleItems.map((item) => {
            const isSelected = focusedItemId === item.id;
            const isWireSource = pendingWireSourceId === item.id;

            return (
              <button
                key={item.id}
                type="button"
                onClick={(e) => handleAssetClick(e, item)}
                style={markerStyle(item)}
                className={`gx-planned-marker is-${item.kind} ${
                  isSelected ? 'is-selected' : ''
                } ${isWireSource ? 'is-wire-source' : ''}`}
                title={`${item.generatedAssetId} • ${item.label} (${item.voltageSpec})`}
              >
                <GridAssetIcon
                  kind={normalizeAssetKind(item.kind)}
                  state="draft"
                  size={28}
                  className="shrink-0 drop-shadow-sm"
                />
                <span className="gx-marker-badge">
                  {item.generatedAssetId}
                </span>
              </button>
            );
          })}
        </div>

        <div onClick={(e) => e.stopPropagation()}>
          <MapLayer
            draftCode={currentDraftCode}
            layers={activeLayers}
            counts={liveLayerCounts}
            isOpen={isLayerCardOpen}
            isMinimized={isLayerCardMinimized}
            onToggleLayer={handleToggleLayer}
            onChangeLayers={handleLayersUpdate}
            onToggleMinimize={() =>
              setIsLayerCardMinimized((prev) => !prev)
            }
            onClose={() => setIsLayerCardOpen(false)}
            onReopen={() => {
              setIsLayerCardOpen(true);
              setIsLayerCardMinimized(false);
            }}
          />
        </div>

        <div
          className="gx-sandbox-top-actions"
          onClick={(e) => e.stopPropagation()}
        >
          <span className="gx-draft-pill">Layer: {currentDraftCode}
            {active && !canEdit && !isPromoting && (
              active.status === 'PENDING_APPROVAL' ? ' · Pending approval' :
              active.status === 'PROMOTED_LIVE' ? ' · Live' : ' · Read only'
            )}
          </span>

          <select
            aria-label="Switch draft layer"
            value={currentDraftCode}
            disabled={isSaving || isPromoting}
            onChange={(e) => handleSwitchDraft(e.target.value)}
            className="gx-draft-select"
          >
            {drafts.length === 0 ? (
              <option value={currentDraftCode}>{currentDraftCode}</option>
            ) : (
              drafts.map((d) => (
                <option key={d.draftCode} value={d.draftCode}>
                  {d.draftCode}
                  {d.title ? ` • ${d.title}` : ''}
                </option>
              ))
            )}
          </select>

          <button
            type="button"
            disabled={isSaving || isPromoting}
            onClick={() => openDraftModal('create')}
            className="gx-new-draft-btn"
          >
            + New Draft
          </button>

          <button
            type="button"
            disabled={isSaving || isPromoting}
            onClick={() => openDraftModal('switch')}
            className="gx-draft-switch-btn"
          >
            Drafts
          </button>

          <button
            type="button"
            onClick={() => void handleManualSave()}
            disabled={!canEdit || isSaving}
            className="gx-save-draft-btn"
          >
            {isSaving ? 'Saving...' : 'Save Draft'}
          </button>

          <button
            type="button"
            onClick={() => setIsValidationOpen((prev) => !prev)}
            className="gx-validate-btn"
          >
            {isValidationOpen ? 'Hide Validation' : 'Validate Draft'}
          </button>

          {action && (
            <button
              type="button"
              onClick={() => void handlePromoteDraft()}
              disabled={isValidationBlocked || isPromoting || isSaving}
              className="gx-promote-btn"
            >
              {isPromoting ? 'Updating…' :
                action === 'submit' ? 'Submit for approval' : 'Approve and promote'}
            </button>
          )}
        </div>

        {apiError && (
          <div
            className="gx-api-error-banner"
            role="alert"
            onClick={(e) => e.stopPropagation()}
          >
            <span>{apiError}</span>
            <button
              type="button"
              onClick={() => void handleRetryLastAction()}
              disabled={isSaving || isPromoting}
            >
              Retry
            </button>
          </div>
        )}

        <div onClick={(e) => e.stopPropagation()}>
          <DraftValidationCard
            draftCode={currentDraftCode}
            items={items}
            wires={wires}
            feasibility={feasibility}
            isOpen={isValidationOpen}
            onClose={() => setIsValidationOpen(false)}
          />
        </div>

        <div onClick={(e) => e.stopPropagation()}>
          <DraftSwitcherModal
            isOpen={isDraftModalOpen}
            initialMode={draftModalMode}
            activeDraftCode={currentDraftCode}
            drafts={drafts}
            isLoading={isLoadingDrafts}
            onClose={() => setIsDraftModalOpen(false)}
            onSelectDraft={handleSwitchDraft}
            onCreateDraft={handleCreateDraft}
          />
        </div>

        <PlanningBottomToolbar
          readOnly={!canEdit}
          activeTool={canEdit ? activeTool : 'select'}
          onSelectTool={handleSelectTool}
          pendingWireSourceLabel={pendingWireSourceLabel}
          canUndo={canEdit && undoStack.length > 0}
          canRedo={canEdit && redoStack.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
        />
      </div>
    </section>
  );
};

export default PlanningSandbox;
