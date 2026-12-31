import type { Overlay } from './NetworkOverlay';
import type { PlanningFeasibility } from './networkRules';
import type {
  MapPoint,
  PlannedGridItem,
  PlanningHistorySnapshot,
  VoltageSpec,
} from './planning';

export const PLANNING_MARKER_SIZE = 16;

export function metres(a: MapPoint, b: MapPoint) {
  if (a.lng == null || a.lat == null || b.lng == null || b.lat == null)
    return null;
  const r = Math.PI / 180;
  // Local WGS84 radii match the server's geographic measurements at span scale.
  const lat = ((a.lat + b.lat) * r) / 2;
  const eccentricitySquared = 0.00669437999014;
  const k = 1 - eccentricitySquared * Math.sin(lat) ** 2;
  const east = (6378137 * Math.cos(lat)) / Math.sqrt(k);
  const north = (6378137 * (1 - eccentricitySquared)) / k ** 1.5;
  return Math.hypot((b.lng - a.lng) * r * east, (b.lat - a.lat) * r * north);
}

type Feature = Overlay['features'][number] & {
  properties: {
    feeder_code?: string;
    pole_code?: string;
    has_switch?: boolean;
    has_transformer?: boolean;
    rated_kva?: number;
    voltage_kv?: number;
    voltage_level?: VoltageSpec;
    start_pole_code?: string;
    end_pole_code?: string;
  };
};
export type LiveLayer = { features: Feature[] };
export function networkOverlayFeatures(
  features: Overlay['features'],
  draftId: string,
  promoted: boolean
) {
  // A promoted draft keeps its draft_id after its assets become live.
  return features.filter(({ properties: p }) =>
    promoted
      ? !p.is_draft && p.draft_id === draftId
      : !p.is_draft || p.draft_id === draftId
  );
}

export function liveSources(features: Feature[]): PlannedGridItem[] {
  const feeders = new Map(
    features
      .filter(f => f.properties.asset_type === 'FEEDER')
      .map(f => [f.properties.code, f.properties.voltage_kv])
  );
  const voltage = new Map<string, VoltageSpec>();
  for (const { properties: p } of features) {
    if (p.is_draft || !p.voltage_level) continue;
    if (p.end_pole_code) voltage.set(p.end_pole_code, p.voltage_level);
    if (p.start_pole_code && !voltage.has(p.start_pole_code))
      voltage.set(p.start_pole_code, p.voltage_level);
  }
  const out: PlannedGridItem[] = [];
  for (const { id, properties: p, geometry: g } of features) {
    if (
      p.is_draft ||
      !p.code ||
      g?.type !== 'Point' ||
      !['POLE', 'TRANSFORMER', 'SWITCH'].includes(p.asset_type)
    )
      continue;
    const [lng, lat] = g.coordinates;
    const kind =
      p.asset_type === 'POLE'
        ? 'pole'
        : p.asset_type === 'TRANSFORMER'
          ? 'transformer'
          : 'switch';
    out.push({
      id,
      generatedAssetId: p.code,
      kind,
      label: p.asset_type,
      liveReference: true,
      status: 'approved',
      draftCode: '',
      sourceAssetId: id,
      targetAssetId: id,
      createdAt: '',
      capacityKva: p.rated_kva ?? 0,
      mountingPole: p.pole_code,
      feederCode: p.feeder_code,
      hasSwitch: p.has_switch,
      hasTransformer: p.has_transformer,
      voltageSpec:
        voltage.get(p.code) ??
        (feeders.get(p.feeder_code || '') === 33 ? '33kV' : '11kV'),
      position: { xPercent: 0, yPercent: 0, lng, lat },
    });
  }
  return out;
}

// Follow the conductor direction. A cycle cannot supply itself.
export function connectedPoles({ items, wires }: PlanningHistorySnapshot) {
  const connected = new Set(
    items.filter(i => i.liveReference && i.kind === 'pole').map(i => i.id)
  );
  const poles = new Set(items.filter(i => i.kind === 'pole').map(i => i.id));
  const children = new Map<string, string[]>();
  for (const w of wires) {
    if (!poles.has(w.toAssetId)) continue;
    const branch = children.get(w.fromAssetId) ?? [];
    branch.push(w.toAssetId);
    children.set(w.fromAssetId, branch);
  }
  for (const id of connected)
    for (const child of children.get(id) ?? []) connected.add(child);
  return connected;
}

export function placementOptions(
  source: PlannedGridItem | undefined,
  { items, wires }: PlanningHistorySnapshot
) {
  const mounted = (kind: string) =>
    items.some(
      i =>
        i.kind === kind &&
        wires.some(
          w =>
            (w.fromAssetId === source?.id && w.toAssetId === i.id) ||
            (w.toAssetId === source?.id && w.fromAssetId === i.id)
        )
    );
  const transformer = source?.hasTransformer || mounted('transformer');
  const pole = source?.kind === 'pole';
  return {
    select: true,
    'add-pole': pole,
    'draw-line': pole,
    'add-transformer': pole && !transformer && source.voltageSpec !== '400V_LV',
    'add-switch': pole && !source.hasSwitch && !mounted('switch'),
    'connect-home': source?.kind === 'transformer',
    canStepDown: pole && !!transformer,
  };
}

// Only auto-connected branches have a defined parent. Keep legacy free-form
// connections independent and never include approved equipment in a deletion.
export function removeBranch(snapshot: PlanningHistorySnapshot, id: string) {
  const { items, wires } = snapshot;
  const removed = new Set<string>();
  const byId = new Map(items.map(i => [i.id, i]));
  const root = byId.get(id);
  if (root?.status === 'draft') removed.add(id);
  const children = new Map<string, string[]>();
  for (const w of wires) {
    const child = byId.get(w.toAssetId);
    if (child?.status !== 'draft' || child.sourceAssetId !== w.fromAssetId)
      continue;
    if (w.id === id) removed.add(child.id);
    const siblings = children.get(w.fromAssetId) ?? [];
    siblings.push(child.id);
    children.set(w.fromAssetId, siblings);
  }
  for (const parent of removed)
    for (const child of children.get(parent) ?? []) removed.add(child);
  const keep = wires.filter(
    w => w.id !== id && !removed.has(w.fromAssetId) && !removed.has(w.toAssetId)
  );
  const used = new Set(keep.flatMap(w => [w.fromAssetId, w.toAssetId]));
  return {
    items: items.filter(
      i => !removed.has(i.id) && (!i.liveReference || used.has(i.id))
    ),
    wires: keep,
  };
}
// Match planning_service._can_submit. Road coverage and missing data share a rule code.
const reviewableSpatialChecks = new Set(['ROAD_CROSSING', 'CONDUCTOR_CROSSING', 'OUTSIDE_ROAD_MAP']);

export function passed(report?: Pick<PlanningFeasibility, 'overall' | 'violations'> | null) {
  if (!report) return false;
  if (report.overall === 'PASS') return report.violations.length === 0;
  return report.overall === 'WARNING' && report.violations.length > 0 &&
    report.violations.every(v =>
      v.severity === 'WARNING_NOTICE' && reviewableSpatialChecks.has(v.details?.spatial_check ?? '')
    );
}
