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
  createPlannedAsset,
  createWireConnection,
  loadInitialPlanningDraft,
  promotePlanningDraftMock,
  saveDraftToLocalMock,
} from './planningService';
import { PlanningBottomToolbar } from './bottomToolBar';
import { DraftValidationCard } from './draftValidation';
import { MapLayer } from '../../layout/mapLayerFloatingCard';
import { GisMapViewport } from '../gis/GisMap';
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
  transformers: 329,
  poles: 3742,
  meters: 8421,
  switches: 354,
};

const BASE_MAP_ZOOM = 16;
const BASELINE_LOAD_KVA = 240;
const RATED_CAPACITY_KVA = 250;

export interface PlanningSandboxProps {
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

export const PlanningSandbox: React.FC<PlanningSandboxProps> = ({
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

  const [internalLayers, setInternalLayers] = useState<PlanningLayerToggles>(
    layers ?? DEFAULT_PLANNING_LAYERS
  );
  const activeLayers = layers ?? internalLayers;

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

  const [pendingWireSourceId, setPendingWireSourceId] = useState<string | null>(
    null
  );
  const [focusedItemId, setFocusedItemId] = useState<string | null>(
    selectedAssetId
  );

  useEffect(() => {
    if (selectedAssetId !== undefined) {
      setFocusedItemId(selectedAssetId);
    }
  }, [selectedAssetId]);

  useEffect(() => {
    let isMounted = true;
    loadInitialPlanningDraft(draftCode).then((data) => {
      if (!isMounted) return;
      setItems(data.items);
      setWires(data.wires);
      setBaseCounts(data.baseCounts);
      setUndoStack([]);
      setRedoStack([]);
      setPendingWireSourceId(null);
    });
    return () => {
      isMounted = false;
    };
  }, [draftCode]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPendingWireSourceId(null);
        setActiveTool('select');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const isValidationBlocked = useMemo(() => {
    if (items.length === 0 && wires.length === 0) {
      return true;
    }

    const addedLoadKva = items.reduce((sum, item) => {
      if (item.kind === 'home_connection') return sum + 4;
      if (item.kind === 'transformer') return sum + 12;
      return sum;
    }, 0);

    const proposedLoadKva = BASELINE_LOAD_KVA + addedLoadKva;
    const exceedsCapacity = proposedLoadKva > RATED_CAPACITY_KVA;
    const hasLongSpan = items.some((item) => (item.spanMeters ?? 0) > 50);

    return exceedsCapacity || hasLongSpan;
  }, [items, wires]);

  const handleLayersUpdate = (nextLayers: PlanningLayerToggles) => {
    if (onLayersChange) {
      onLayersChange(nextLayers);
    } else {
      setInternalLayers(nextLayers);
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
    void saveDraftToLocalMock(draftCode, { items: nextItems, wires: nextWires });
  };

  const handleSelectTool = (tool: PlanningToolMode) => {
    setActiveTool(tool);
    if (tool !== 'draw-line') {
      setPendingWireSourceId(null);
    }
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const kindToPlace = TOOL_TO_KIND_MAP[activeTool];
    if (!kindToPlace || !canvasRef.current) {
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
      draftCode,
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

    if (activeTool === 'draw-line') {
      if (!pendingWireSourceId) {
        setPendingWireSourceId(clickedItem.id);
        setFocusedItemId(clickedItem.id);
        return;
      }

      if (pendingWireSourceId === clickedItem.id) {
        setPendingWireSourceId(null);
        return;
      }

      const wireKind: PlanningWireConnection['kind'] =
        clickedItem.kind === 'home_connection' ? 'service_drop' : 'lv_line';

      const newWire = createWireConnection(
        draftCode,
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
    if (undoStack.length === 0) return;
    const previousSnapshot = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, { items, wires }]);
    setItems(previousSnapshot.items);
    setWires(previousSnapshot.wires);
    setPendingWireSourceId(null);
    void saveDraftToLocalMock(draftCode, previousSnapshot);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const nextSnapshot = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, { items, wires }]);
    setItems(nextSnapshot.items);
    setWires(nextSnapshot.wires);
    setPendingWireSourceId(null);
    void saveDraftToLocalMock(draftCode, nextSnapshot);
  };

  const handlePromoteDraft = async () => {
    if (isValidationBlocked) {
      setIsValidationOpen(true);
      return;
    }

    const approvedItems = await promotePlanningDraftMock(
      draftCode,
      items,
      wires
    );
    setItems(approvedItems);
    onPromoteToLiveMapData?.(approvedItems);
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
    for (const item of visibleItems) {
      map.set(item.id, getProjectedPercent(item));
    }
    return map;
  }, [visibleItems, getProjectedPercent]);

  const pendingWireSourceLabel = useMemo(() => {
    if (!pendingWireSourceId) return null;
    const source = items.find((item) => item.id === pendingWireSourceId);
    return source ? source.generatedAssetId : null;
  }, [items, pendingWireSourceId]);

  const currentZoom = mapViewport?.zoom ?? BASE_MAP_ZOOM;
  const safeZoom = currentZoom > 0 ? currentZoom : BASE_MAP_ZOOM;
  const markerScale = Math.max(0.5, Math.min(1.8, BASE_MAP_ZOOM / safeZoom));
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
                <span className="gx-marker-dot" aria-hidden="true" />
                <span className="gx-marker-badge">
                  {item.generatedAssetId}
                </span>
              </button>
            );
          })}
        </div>

        <div onClick={(e) => e.stopPropagation()}>
          <MapLayer
            draftCode={draftCode}
            layers={activeLayers}
            counts={liveLayerCounts}
            isOpen={isLayerCardOpen}
            isMinimized={isLayerCardMinimized}
            onToggleLayer={handleToggleLayer}
            onChangeLayers={handleLayersUpdate}
            onToggleMinimize={() => setIsLayerCardMinimized((prev) => !prev)}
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
          <span className="gx-draft-pill">{draftCode}</span>
          <button
            type="button"
            onClick={() => setIsValidationOpen((prev) => !prev)}
            className="gx-validate-btn"
          >
            {isValidationOpen ? 'Hide Validation' : 'Validate Draft'}
          </button>
          {items.length > 0 && (
            <button
              type="button"
              onClick={() => void handlePromoteDraft()}
              disabled={isValidationBlocked}
              title={
                isValidationBlocked
                  ? 'Resolve blocked rules before promoting draft'
                  : 'Promote draft to live map'
              }
              className="gx-promote-btn"
            >
              Promote Draft ({items.length})
            </button>
          )}
        </div>

        <div onClick={(e) => e.stopPropagation()}>
          <DraftValidationCard
            draftCode={draftCode}
            items={items}
            wires={wires}
            isOpen={isValidationOpen}
            onClose={() => setIsValidationOpen(false)}
          />
        </div>

        <PlanningBottomToolbar
          activeTool={activeTool}
          onSelectTool={handleSelectTool}
          pendingWireSourceLabel={pendingWireSourceLabel}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
        />
      </div>
    </section>
  );
};

export default PlanningSandbox;