import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { apiFetch, mockMode } from './planningApi';
import { PlanningBottomToolbar } from './bottomToolBar';
import { createPlannedAsset, createWireConnection } from './drawingService';
import { connectedPoles, metres, placementOptions } from './drawingRules';
import { DrawingMarkers } from './DrawingMarkers';
import { DrawingProperties } from './DrawingProperties';
import { DrawingSpans } from './DrawingSpans';
import { DrawingToolOptions, type ToolOptions } from './DrawingToolOptions';
import { useDrawingMap } from './useDrawingMap';
import type { usePlanningCanvas } from './usePlanningCanvas';
import type { MapPoint, PlannedGridItem, PlanningToolMode } from './planning';
import type { selectionInfo } from './PlanningDelete';

type Canvas = ReturnType<typeof usePlanningCanvas>;
type Props = {
  canvas: Canvas;
  live: PlannedGridItem[];
  locked: boolean;
  hidden: boolean;
  selection: ReturnType<typeof selectionInfo>;
  remove: () => void;
  canRemove: boolean;
  onDistance: (n: number | null) => void;
};
type SpanRule = {
  parameter_key: string;
  is_active: boolean;
  threshold_value: number;
  severity: string;
};

export function DrawingLayer({
  canvas,
  live,
  locked,
  hidden,
  selection,
  remove,
  canRemove,
  onDistance,
}: Props) {
  const {
    items,
    wires,
    currentDraftCode,
    activeTool,
    handleSelectTool,
    commitTopologyChange,
    focusedItemId,
    setFocusedItemId,
    activeLayers: layers,
    children,
  } = canvas;
  const [cursor, point] = useState<MapPoint | null>(null);
  const [properties, inspect] = useState<string | null>(null);
  const [message, tell] = useState('');
  const [limit, setLimit] = useState<number | null>(mockMode ? 45 : null);
  const [options, setOptions] = useState<ToolOptions>({
    voltage: '11kV',
    material: 'ABC_70MM',
    poleType: 'SPUN_CONCRETE',
    rating: 100,
    demand: 5,
    switchType: 'AIR_BREAK_SWITCH',
    switchState: 'CLOSED',
  });
  const {
    voltage,
    material,
    poleType,
    rating,
    demand,
    switchType,
    switchState,
  } = options;
  const map = useDrawingMap(canvas, live);
  const { all, visible, mapPoint, crowded } = map;
  const down = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (mockMode) return;
    let active = true;
    async function read() {
      try {
        const rules = await apiFetch<SpanRule[]>('/rules');
        const rule = rules.find(
          r =>
            r.parameter_key === 'max_span_distance_meters' &&
            r.is_active &&
            r.severity === 'BLOCK_ERROR'
        );
        if (active) setLimit(rule?.threshold_value ?? null);
      } catch {
        if (active) setLimit(null);
      } // The backend preview remains authoritative.
    }
    void read();
    window.addEventListener('focus', read);
    return () => {
      active = false;
      window.removeEventListener('focus', read);
    };
  }, []);
  useEffect(() => {
    point(null);
    tell('');
  }, [currentDraftCode, activeTool, focusedItemId, locked]);
  useEffect(() => {
    if (!message) return;
    const id = setTimeout(() => tell(''), 4000);
    return () => clearTimeout(id);
  }, [message]);
  const picked = focusedItemId ? all.get(focusedItemId) : undefined;
  const source = picked && visible(picked) ? picked : undefined;
  const allowed = placementOptions(source, { items, wires });
  const supplied = useMemo(
    () => connectedPoles({ items, wires }),
    [items, wires]
  );
  if (
    source?.kind === 'pole' &&
    !source.liveReference &&
    !supplied.has(source.id) &&
    !mockMode
  ) {
    allowed['add-pole'] =
      allowed['draw-line'] =
      allowed['add-transformer'] =
      allowed['add-switch'] =
        false;
  }
  const extending = activeTool === 'add-pole' || activeTool === 'draw-line';
  const distance =
    source && cursor && extending ? metres(source.position, cursor) : null;
  useEffect(() => {
    onDistance(distance);
    return () => onDistance(null);
  }, [distance, onDistance]);
  function choose(mode: PlanningToolMode) {
    inspect(null);
    if (locked || !allowed[mode]) return;
    if (source && mode !== 'select')
      setOptions(previous => ({ ...previous, voltage: source.voltageSpec }));
    handleSelectTool(mode);
    tell('');
    point(null);
  }
  function pick(id: string) {
    if (locked) return;
    inspect(null);
    choose('select');
    setFocusedItemId(id);
  }
  function openProperties(id: string) {
    pick(id);
    inspect(id);
  }

  function insert(p: MapPoint) {
    if (locked || !source || !allowed[activeTool]) return;
    const kind = extending
      ? 'pole'
      : activeTool === 'add-switch'
        ? 'switch'
        : activeTool === 'add-transformer'
          ? 'transformer'
          : 'home_connection';
    const mount = kind === 'switch' || kind === 'transformer';
    if (!mount && crowded(p))
      return tell(
        'Too close to another asset. Zoom in or choose a clear position.'
      );
    if (extending) {
      const len = metres(source.position, p);
      if (len == null) return tell('Wait for the map coordinates.');
      if (limit != null && len > limit) {
        if (limit <= 0)
          return tell('The active span rule does not allow an extension.');
        const extra = Math.ceil(len / limit) - 1;
        return tell(
          'Limit ' +
            limit +
            ' m. Try ' +
            extra +
            ' intermediate pole' +
            (extra === 1 ? '' : 's') +
            ' along this route.'
        );
      }
      if (
        voltage !== source.voltageSpec &&
        !(allowed.canStepDown && voltage === '400V_LV')
      )
        return tell('Select a compatible voltage.');
    }
    const capacityKva =
      kind === 'transformer' ? rating : kind === 'home_connection' ? demand : 0;
    if (
      (kind === 'transformer' || kind === 'home_connection') &&
      !(capacityKva > 0)
    )
      return tell('Enter a positive kVA value.');
    const item = createPlannedAsset({
      draftCode: currentDraftCode,
      kind,
      position: p,
      capacityKva,
      sourceAssetId: source.id,
      voltageSpec:
        kind === 'home_connection'
          ? '400V_LV'
          : extending
            ? voltage
            : source.voltageSpec,
    });
    item.feederCode = source.feederCode;
    if (mount) item.mountingPole = source.generatedAssetId;
    if (kind === 'pole') item.poleType = poleType;
    if (kind === 'switch') {
      item.switchType = switchType;
      item.switchState = switchState;
    }
    const wire = createWireConnection(
      currentDraftCode,
      source.id,
      item.id,
      wires,
      kind === 'home_connection'
        ? 'service_drop'
        : item.voltageSpec === '400V_LV'
          ? 'lv_line'
          : 'mv_line'
    );
    if (!wire) return;
    if (extending) {
      wire.voltage = voltage;
      wire.conductorType = material;
    }
    const next = items.some(i => i.id === source.id)
      ? items
      : [...items, source];
    commitTopologyChange([...next, item], [...wires, wire]);
    canvas.handleLayersUpdate({
      ...layers,
      [kind === 'home_connection'
        ? 'meters'
        : kind === 'switch'
          ? 'switches'
          : kind === 'pole'
            ? 'poles'
            : 'transformers']: true,
      ...(extending ? { conductors: true } : {}),
    });
    if (!extending) handleSelectTool('select');
    setFocusedItemId(item.id);
    point(null);
  }
  function attachExisting(item: PlannedGridItem) {
    if (
      !source ||
      !allowed['draw-line'] ||
      item.kind !== 'pole' ||
      item.liveReference ||
      item.id === source.id ||
      supplied.has(item.id) ||
      wires.some(
        w => w.toAssetId === item.id && all.get(w.fromAssetId)?.kind === 'pole'
      )
    ) {
      return tell(
        'Choose an unconnected draft pole or click open ground to extend.'
      );
    }
    const len = metres(source.position, item.position);
    if (len == null || (limit != null && len > limit))
      return tell('Place a closer pole before connecting this one.');
    const wire = createWireConnection(
      currentDraftCode,
      source.id,
      item.id,
      wires,
      voltage === '400V_LV' ? 'lv_line' : 'mv_line'
    );
    if (!wire) return tell('These poles already share a span.');
    const updated = items.map(n =>
      n.id === item.id
        ? {
            ...n,
            sourceAssetId: source.id,
            feederCode: source.feederCode,
            voltageSpec: voltage,
          }
        : n
    );
    commitTopologyChange(
      updated.some(n => n.id === source.id) ? updated : [...updated, source],
      [...wires, { ...wire, voltage, conductorType: material }]
    );
    pick(item.id);
  }
  function clickMap(e: React.MouseEvent) {
    if (locked || (e.target as Element).closest('.maplibregl-ctrl')) return;
    if (
      down.current &&
      Math.hypot(down.current.x - e.clientX, down.current.y - e.clientY) > 5
    )
      return;
    if (activeTool === 'select') {
      inspect(null);
      setFocusedItemId(null);
      return;
    }
    if (!source) return tell('Select an existing asset first.');
    if (!extending && activeTool !== 'connect-home')
      return tell('Click the highlighted mounting pole.');
    const p = mapPoint(e.clientX, e.clientY);
    if (p) insert(p);
  }
  function finishMove(id: string, p: MapPoint | null) {
    if (
      !p ||
      p.xPercent < 0 ||
      p.xPercent > 100 ||
      p.yPercent < 0 ||
      p.yPercent > 100 ||
      crowded(p, id)
    )
      return tell('Move to a clear map location.');
    const tooLong = wires.some(w => {
      if (w.fromAssetId !== id && w.toAssetId !== id) return false;
      const other = all.get(w.fromAssetId === id ? w.toAssetId : w.fromAssetId);
      return (
        other?.kind === 'pole' &&
        limit != null &&
        (metres(p, other.position) ?? 0) > limit
      );
    });
    if (tooLong)
      return tell('Moving here would exceed the ' + limit + ' m span limit.');
    commitTopologyChange(
      items.map(n =>
        n.id === id || (n.mountingPole && n.sourceAssetId === id)
          ? { ...n, position: p }
          : n
      ),
      wires
    );
    setFocusedItemId(id);
  }

  function clickMarker(item: PlannedGridItem) {
    if (locked) return;
    if (activeTool === 'draw-line') return attachExisting(item);
    if (
      source?.id === item.id &&
      (activeTool === 'add-switch' || activeTool === 'add-transformer')
    )
      insert(item.position);
    else pick(item.id);
  }

  const hint =
    activeTool === 'draw-line'
      ? 'Click a free pole or extend on the map'
      : extending
        ? 'Click to extend · Esc to finish'
        : activeTool === 'connect-home'
          ? 'Click the customer location'
          : activeTool !== 'select'
            ? 'Click the selected pole to mount'
            : source?.kind === 'pole'
              ? 'Extend or mount equipment'
              : source?.kind === 'transformer'
                ? 'Choose Meter to connect a customer'
                : selection?.detail || 'Select a pole or transformer to begin';
  const wireSelected = wires.find(w => w.id === focusedItemId);
  const target = source || wireSelected;
  const showDock = canvas.ready && !hidden && !locked;
  const meters = activeTool === 'connect-home';
  return (
    <>
      <div
        className={'plan-base ' + (activeTool === 'select' ? '' : 'drawing')}
        onPointerDown={e => {
          down.current = { x: e.clientX, y: e.clientY };
        }}
        onClick={clickMap}
        onPointerMove={e => {
          if (!locked && source && (extending || meters) && !e.buttons)
            point(mapPoint(e.clientX, e.clientY));
        }}
        onPointerLeave={() => point(null)}
      >
        {children}
      </div>
      {!hidden && (
        <>
          <DrawingSpans
            map={map}
            wires={wires}
            showConductors={layers.conductors}
            selectable={activeTool === 'select'}
            selected={wireSelected}
            source={source}
            cursor={extending || meters ? cursor : null}
            limit={limit}
            distance={distance}
            onPick={pick}
            onInspect={openProperties}
          />
          <DrawingMarkers
            map={map}
            activeTool={activeTool}
            selectedId={source?.id}
            draftCode={currentDraftCode}
            locked={locked}
            onClick={clickMarker}
            onInspect={openProperties}
            onMove={finishMove}
          />
        </>
      )}

      {showDock && !canvas.isDraftModalOpen && (
        <>
          {properties && properties === focusedItemId && target && (
            <DrawingProperties
              key={properties}
              target={target}
              detail={selection?.detail}
              items={items}
              wires={wires}
              onApply={commitTopologyChange}
              onClose={() => inspect(null)}
            />
          )}
          <div className="plan-hint" aria-live="polite">
            {source && <b>{source.generatedAssetId}</b>}
            <DrawingToolOptions
              activeTool={activeTool}
              sourceVoltage={source?.voltageSpec}
              canStepDown={allowed.canStepDown}
              options={options}
              onChange={patch => setOptions(prev => ({ ...prev, ...patch }))}
            />
            <span>{message || hint}</span>
            {activeTool === 'select' && target && (
              <button
                onClick={() => inspect(properties ? null : focusedItemId)}
              >
                Properties
              </button>
            )}
            {(source || selection) && (
              <button
                aria-label="Cancel selection"
                onClick={() => {
                  choose('select');
                  setFocusedItemId(null);
                }}
              >
                <X size={16} />
              </button>
            )}
          </div>
          <PlanningBottomToolbar
            activeTool={activeTool}
            allowed={allowed}
            onSelectTool={choose}
            onDelete={remove}
            canDelete={
              canRemove &&
              !!selection &&
              activeTool === 'select' &&
              !!(source || (wireSelected && layers.conductors))
            }
          />
        </>
      )}
    </>
  );
}
