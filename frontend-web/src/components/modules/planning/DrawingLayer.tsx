import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { GridAssetIcon } from '../../common/GridAssetIcon';
import { normalizeAssetKind } from '../../common/gridAssetSvg';
import { apiFetch, mockMode } from './planningApi';
import { PlanningBottomToolbar } from './bottomToolBar';
import { createPlannedAsset, createWireConnection } from './drawingService';
import { connectedPoles, metres, placementOptions, PLANNING_MARKER_SIZE } from './drawingRules';
import type { usePlanningCanvas } from './usePlanningCanvas';
import type {
  MapPoint,
  PlannedGridItem,
  PlanningToolMode,
  VoltageSpec,
} from './planning';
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
    canvasRef,
    currentDraftCode,
    activeTool,
    handleSelectTool,
    commitTopologyChange,
    focusedItemId,
    setFocusedItemId,
    mapViewport,
    activeLayers: layers,
    children,
  } = canvas;
  const [cursor, point] = useState<MapPoint | null>(null);
  const [properties, inspect] = useState<string | null>(null);
  const [message, tell] = useState('');
  const [limit, setLimit] = useState<number | null>(mockMode ? 45 : null);
  const [voltage, setVoltage] = useState<VoltageSpec>('11kV');
  const [material, setMaterial] = useState('ABC_70MM');
  const [poleType, setPoleType] = useState('SPUN_CONCRETE');
  const [rating, setRating] = useState(100);
  const [demand, setDemand] = useState(5);
  const [switchType, setSwitch] = useState('AIR_BREAK_SWITCH');
  const [switchState, setState] = useState<'OPEN' | 'CLOSED'>('CLOSED');
  const [moving, move] = useState<{ id: string; position: MapPoint } | null>(
    null
  );
  const down = useRef<{ x: number; y: number } | null>(null);
  const drag = useRef<{ x: number; y: number; id: string } | null>(null);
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
    move(null);
    drag.current = null;
  }, [currentDraftCode, activeTool, focusedItemId, locked]);
  useEffect(() => {
    if (!message) return;
    const id = setTimeout(() => tell(''), 4000);
    return () => clearTimeout(id);
  }, [message]);
  const all = useMemo(() => {
    const index = new Map(items.map(i => [i.id, i]));
    live.forEach(i => index.set(i.id, i));
    return index;
  }, [items, live]);
  function visible(i: PlannedGridItem) {
    if (i.kind === 'pole') return layers.poles;
    if (i.kind === 'switch') return layers.switches;
    if (i.kind === 'transformer') return layers.transformers;
    return layers.meters;
  }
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
    if (source && mode !== 'select') setVoltage(source.voltageSpec);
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
  function mapPoint(x: number, y: number): MapPoint | null {
    const rect = canvasRef.current?.getBoundingClientRect();
    const ll = mapViewport?.unprojectClientPoint(x, y);
    if (!rect?.width || !rect.height || !ll) return null;
    return {
      ...ll,
      xPercent: ((x - rect.left) * 100) / rect.width,
      yPercent: ((y - rect.top) * 100) / rect.height,
    };
  }
  const [{ width, height }, resize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = canvasRef.current;
    if (!element) return;
    const update = () =>
      resize({ width: element.clientWidth, height: element.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [canvasRef]);
  const location = useCallback(
    (p: MapPoint) => {
      const q =
        p.lat != null && p.lng != null
          ? (mapViewport?.projectLngLat(p.lng, p.lat) ?? p)
          : p;
      return { x: (q.xPercent * width) / 100, y: (q.yPercent * height) / 100 };
    },
    [width, height, mapViewport]
  );
  const positions = useMemo(() => {
    const positions = new Map<string, { x: number; y: number }>();
    const occupied = new Set<string>();
    const cell = (x: number, y: number) =>
      Math.round(x / 26) + ',' + Math.round(y / 26);
    for (const i of all.values()) {
      const pos = location(i.id === moving?.id ? moving.position : i.position);
      positions.set(i.id, pos);
      if (!i.mountingPole) occupied.add(cell(pos.x, pos.y));
    }
    // Move the symbol, never the equipment's stored mounting coordinates.
    for (const item of all.values()) {
      if (!item.mountingPole) continue;
      const position = positions.get(item.id)!;
      const parent = all.get(item.sourceAssetId);
      if (parent && moving?.id === parent.id)
        Object.assign(position, location(moving.position));
      const dy = item.kind === 'transformer' ? -34 : 34;
      const offsets = [
        [0, dy],
        [34, 0],
        [-34, 0],
        [0, -dy],
        [26, dy],
        [-26, dy],
      ];
      const [dx, sy] =
        offsets.find(
          ([x, y]) => !occupied.has(cell(position.x + x, position.y + y))
        ) ?? offsets[0];
      position.x += dx;
      position.y += sy;
      occupied.add(cell(position.x, position.y));
    }
    return positions;
  }, [location, all, moving]);
  function crowded(p: MapPoint, except?: string) {
    const pos = location(p);
    return [...all.values()].some(n => {
      if (
        n.id === except ||
        (n.mountingPole && n.sourceAssetId === except && except != null)
      )
        return false;
      const xy = positions.get(n.id)!;
      return Math.hypot(pos.x - xy.x, pos.y - xy.y) < 21;
    });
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
  function finishMove(e: React.PointerEvent) {
    const start = drag.current;
    drag.current = null;
    move(null);
    if (
      !start ||
      locked ||
      Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5
    )
      return;
    const p = mapPoint(e.clientX, e.clientY);
    if (
      !p ||
      p.xPercent < 0 ||
      p.xPercent > 100 ||
      p.yPercent < 0 ||
      p.yPercent > 100 ||
      crowded(p, start.id)
    )
      return tell('Move to a clear map location.');
    const tooLong = wires.some(w => {
      if (w.fromAssetId !== start.id && w.toAssetId !== start.id) return false;
      const other = all.get(
        w.fromAssetId === start.id ? w.toAssetId : w.fromAssetId
      );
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
        n.id === start.id || (n.mountingPole && n.sourceAssetId === start.id)
          ? { ...n, position: p }
          : n
      ),
      wires
    );
    setFocusedItemId(start.id);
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
          <svg className="plan-spans" aria-label="Planned connections">
            {wires.map(w => {
              const a = all.get(w.fromAssetId),
                b = all.get(w.toAssetId);
              if (!a || !b) return null;
              const span = a.kind === 'pole' && b.kind === 'pole';
              if (span ? !layers.conductors : !visible(b)) return null;
              const u = positions.get(a.id)!,
                v = positions.get(b.id)!;
              const d = span
                ? metres(
                    moving?.id === a.id ? moving.position : a.position,
                    moving?.id === b.id ? moving.position : b.position
                  )
                : null;
              const coords = { x1: u.x, y1: u.y, x2: v.x, y2: v.y };
              return (
                <g
                  key={w.id}
                  tabIndex={span ? 0 : undefined}
                  role={span ? 'button' : undefined}
                  aria-label={span ? 'Select conductor ' + w.id : undefined}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      pick(w.id);
                    }
                  }}
                  onClick={() => pick(w.id)}
                  onContextMenu={e => {
                    e.preventDefault();
                    pick(w.id);
                    inspect(w.id);
                  }}
                >
                  {span && (
                    <line
                      {...coords}
                      stroke={wireSelected === w ? '#93c5fd' : 'transparent'}
                      strokeWidth={14}
                      style={{
                        pointerEvents:
                          activeTool === 'select' ? 'stroke' : 'none',
                        cursor: 'pointer',
                      }}
                    />
                  )}
                  <line
                    {...coords}
                    stroke={
                      limit != null && d != null && d > limit
                        ? '#b91c1c'
                        : '#7c3aed'
                    }
                    strokeWidth={span ? 3 : 1.7}
                    strokeDasharray={
                      w.kind === 'service_drop' ? '4 5' : undefined
                    }
                  />
                  {d != null && (
                    <text x={(u.x + v.x) / 2} y={(u.y + v.y) / 2 - 10}>
                      {d.toFixed(1)} m
                    </text>
                  )}
                </g>
              );
            })}
            {source && cursor && (extending || meters) && (
              <g>
                <line
                  x1={positions.get(source.id)?.x}
                  y1={positions.get(source.id)?.y}
                  x2={location(cursor).x}
                  y2={location(cursor).y}
                  stroke={
                    distance != null && limit != null && distance > limit
                      ? '#dc2626'
                      : '#7c3aed'
                  }
                  strokeWidth={2}
                  strokeDasharray="5 4"
                />
                {distance != null && (
                  <text x={location(cursor).x} y={location(cursor).y - 18}>
                    {distance.toFixed(1)} m
                  </text>
                )}
              </g>
            )}
          </svg>
          <div className="plan-markers">
            {[...all.values()].filter(visible).map(item => {
              const p = positions.get(item.id)!;
              if (
                !width ||
                !height ||
                p.x < -22 ||
                p.y < -22 ||
                p.x > width + 22 ||
                p.y > height + 22 ||
                (item.liveReference &&
                  (!mapViewport || mapViewport.zoom < 13.5))
              )
                return null;
              const color = item.liveReference ? '#059669' : '#7c3aed';
              const selected = source?.id === item.id;
              const draggable =
                item.status === 'draft' &&
                (item.kind === 'pole' || item.kind === 'home_connection') &&
                activeTool === 'select';
              return (
                <button
                  key={item.id}
                  type="button"
                  className="plan-marker"
                  aria-pressed={selected}
                  title={
                    item.generatedAssetId +
                    ' · ' +
                    item.label +
                    (draggable ? ' · Drag to move' : '')
                  }
                  aria-label={item.generatedAssetId}
                  style={{
                    left: p.x,
                    top: p.y,
                    color,
                    cursor: draggable ? 'grab' : 'pointer',
                  }}
                  onPointerDown={e => {
                    if (draggable && !locked && e.button === 0) {
                      drag.current = {
                        x: e.clientX,
                        y: e.clientY,
                        id: item.id,
                      };
                      e.currentTarget.setPointerCapture(e.pointerId);
                    }
                  }}
                  onPointerMove={e => {
                    if (drag.current?.id === item.id) {
                      const pos = mapPoint(e.clientX, e.clientY);
                      if (pos) move({ id: item.id, position: pos });
                    }
                  }}
                  onPointerUp={finishMove}
                  onPointerCancel={() => {
                    move(null);
                    drag.current = null;
                  }}
                  onClick={() => {
                    if (!locked && activeTool === 'draw-line')
                      return attachExisting(item);
                    if (
                      !locked &&
                      selected &&
                      (activeTool === 'add-switch' ||
                        activeTool === 'add-transformer')
                    )
                      insert(item.position);
                    else pick(item.id);
                  }}
                  onContextMenu={e => {
                    e.preventDefault();
                    pick(item.id);
                    inspect(item.id);
                  }}
                >
                  <GridAssetIcon
                    kind={normalizeAssetKind(item.kind)}
                    size={PLANNING_MARKER_SIZE}
                    color={color}
                    state={item.liveReference ? 'normal' : 'draft'}
                  />
                  {selected && <small>{item.generatedAssetId}</small>}
                </button>
              );
            })}
          </div>
        </>
      )}

      {showDock && !canvas.isDraftModalOpen && (
        <>
          {properties &&
            properties === focusedItemId &&
            (source || wireSelected) && (
              <form
                key={properties}
                className="plan-properties"
                onSubmit={e => {
                  e.preventDefault();
                  const value = String(
                    new FormData(e.currentTarget).get('value')
                  );
                  const next = items.map(i => {
                    if (i.id !== properties || i.status !== 'draft') return i;
                    if (i.kind === 'pole') return { ...i, poleType: value };
                    if (i.kind === 'switch')
                      return { ...i, switchState: value as 'OPEN' | 'CLOSED' };
                    return { ...i, capacityKva: Number(value) };
                  });
                  commitTopologyChange(
                    next,
                    wires.map(w =>
                      w.id === properties ? { ...w, conductorType: value } : w
                    )
                  );
                  inspect(null);
                }}
              >
                <header>
                  {source?.generatedAssetId || 'Conductor'}
                  <button
                    type="button"
                    aria-label="Close properties"
                    onClick={() => inspect(null)}
                  >
                    <X size={16} />
                  </button>
                </header>
                <p>
                  {source
                    ? source.label + ' · ' + source.voltageSpec
                    : selection?.detail}
                </p>
                {source?.liveReference ? (
                  <span>Live equipment · Read only</span>
                ) : (
                  <>
                    {source?.kind === 'pole' ? (
                      <label>
                        Material
                        <select name="value" defaultValue={source.poleType}>
                          <option>SPUN_CONCRETE</option>
                          <option>TUBULAR_STEEL</option>
                          <option>WOODEN</option>
                          <option>LATTICE</option>
                        </select>
                      </label>
                    ) : source?.kind === 'switch' ? (
                      <label>
                        State
                        <select name="value" defaultValue={source.switchState}>
                          <option>CLOSED</option>
                          <option>OPEN</option>
                        </select>
                      </label>
                    ) : wireSelected ? (
                      <label>
                        Conductor
                        <select
                          name="value"
                          defaultValue={wireSelected.conductorType}
                        >
                          <option>ABC_70MM</option>
                          <option>ABC_50MM</option>
                          <option>BARE_ALL_ALUMINIUM</option>
                          <option>COPPER</option>
                        </select>
                      </label>
                    ) : (
                      <label>
                        {source?.kind === 'transformer'
                          ? 'Rating'
                          : 'Contract demand'}{' '}
                        (kVA)
                        <input
                          type="number"
                          name="value"
                          min="0.01"
                          step="any"
                          defaultValue={source?.capacityKva}
                          required
                        />
                      </label>
                    )}
                    <button type="submit">Apply changes</button>
                  </>
                )}
              </form>
            )}
          <div className="plan-hint" aria-live="polite">
            {source && <b>{source.generatedAssetId}</b>}
            {extending && (
              <>
                <select
                  aria-label="Pole type"
                  value={poleType}
                  onChange={e => setPoleType(e.target.value)}
                >
                  <option value="SPUN_CONCRETE">Spun concrete</option>
                  <option value="TUBULAR_STEEL">Steel</option>
                  <option value="WOODEN">Wooden</option>
                </select>
                <select
                  aria-label="Conductor voltage"
                  value={voltage}
                  onChange={e => setVoltage(e.target.value as VoltageSpec)}
                >
                  <option value={source?.voltageSpec}>
                    {source?.voltageSpec}
                  </option>
                  {allowed.canStepDown && source?.voltageSpec !== '400V_LV' && (
                    <option value="400V_LV">400 V LV</option>
                  )}
                </select>
                <select
                  aria-label="Conductor type"
                  value={material}
                  onChange={e => setMaterial(e.target.value)}
                >
                  <option value="ABC_70MM">ABC 70 mm²</option>
                  <option value="ABC_50MM">ABC 50 mm²</option>
                  <option value="BARE_ALL_ALUMINIUM">Bare aluminium</option>
                  <option value="COPPER">Copper</option>
                </select>
              </>
            )}
            {activeTool === 'add-switch' && (
              <>
                <select
                  aria-label="Switch type"
                  value={switchType}
                  onChange={e => setSwitch(e.target.value)}
                >
                  {[
                    'AIR_BREAK_SWITCH',
                    'DDLO_FUSE',
                    'AUTO_RECLOSER',
                    'LOAD_BREAK_SWITCH',
                  ].map(t => (
                    <option key={t} value={t}>
                      {t.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Switch state"
                  value={switchState}
                  onChange={e => setState(e.target.value as 'OPEN' | 'CLOSED')}
                >
                  <option>CLOSED</option>
                  <option>OPEN</option>
                </select>
              </>
            )}
            {(activeTool === 'add-transformer' || meters) && (
              <label>
                {meters ? 'Demand' : 'Rating'}{' '}
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={(meters ? demand : rating) || ''}
                  onChange={e =>
                    (meters ? setDemand : setRating)(Number(e.target.value))
                  }
                />{' '}
                kVA
              </label>
            )}
            <span>{message || hint}</span>
            {activeTool === 'select' && (source || wireSelected) && (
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
