import type { GisLayersResponse, OutageTraceResult } from '../../../types';

export type FaultType =
  | 'AIR_BREAK_SWITCH_OPEN'
  | 'BREAKER_TRIP'
  | 'CONDUCTOR_FAULT'
  | 'TRANSFORMER_FAILURE';

export type FaultOriginKind = 'SWITCH' | 'POLE' | 'TRANSFORMER';

export interface FaultOriginOption {
  id: string;
  code: string;
  label: string;
  kind: FaultOriginKind;
  coordinates: [number, number] | null;
  feederCode?: string;
  isDraft?: boolean;
  /** Heading this option sits under in the origin picker. */
  group: string;
  /** Backup link between feeders that carries no power in normal operation. */
  isNormallyOpen?: boolean;
}

export interface AnalyticsPointAsset {
  id: string;
  code: string;
  coordinates: [number, number];
  isDraft: boolean;
  feederCode?: string;
  name?: string;
  capacityMva?: number;
}

export interface AnalyticsConductorAsset {
  id: string;
  code: string;
  voltageLevel: string;
  coordinates: Array<[number, number]>;
  isDraft: boolean;
}

export interface AnalyticsSwitchAsset extends AnalyticsPointAsset {
  poleCode: string;
  switchType: string;
  normalState: 'OPEN' | 'CLOSED';
  currentState: 'OPEN' | 'CLOSED';
}

export interface AnalyticsTransformerAsset extends AnalyticsPointAsset {
  poleCode: string;
  ratedKva: number;
  loadStatus?: string;
  dynamicAdmdLoadKva?: number | null;
  utilizationPct?: number | null;
}

export interface AnalyticsMeterAsset extends AnalyticsPointAsset {
  meterNo: string;
  customerName: string;
  transformerCode: string;
  isCritical: boolean;
  contractDemandKva: number;
  priorityLevel: string;
}

export interface AnalyticsNetworkSnapshot {
  substations: AnalyticsPointAsset[];
  poles: AnalyticsPointAsset[];
  conductors: AnalyticsConductorAsset[];
  switches: AnalyticsSwitchAsset[];
  transformers: AnalyticsTransformerAsset[];
  meters: AnalyticsMeterAsset[];
  originOptions: FaultOriginOption[];
  switchDefaults: Record<string, 'OPEN' | 'CLOSED'>;
  transformerCoordsByCode: Record<string, [number, number]>;
  totalAssets: number;
  generatedAt: string | null;
}

export type ExtendedOutageTraceResult = OutageTraceResult;

export const ADMD_DIVERSITY_FACTOR = 0.4;
export const PHASE_UNBALANCE_LIMIT_PCT = 15;

export const EMPTY_ANALYTICS_NETWORK: AnalyticsNetworkSnapshot = {
  substations: [],
  poles: [],
  conductors: [],
  switches: [],
  transformers: [],
  meters: [],
  originOptions: [],
  switchDefaults: {},
  transformerCoordsByCode: {},
  totalAssets: 0,
  generatedAt: null,
};

export function defaultFaultTypeForKind(kind: FaultOriginKind): FaultType {
  if (kind === 'SWITCH') return 'AIR_BREAK_SWITCH_OPEN';
  if (kind === 'TRANSFORMER') return 'TRANSFORMER_FAILURE';
  return 'CONDUCTOR_FAULT';
}

export function getPhaseUnbalanceSeverity(
  phaseUnbalancePct: number | null | undefined,
  thresholdPct = PHASE_UNBALANCE_LIMIT_PCT
): 'WARNING' | 'NORMAL' | 'UNKNOWN' {
  if (
    phaseUnbalancePct === null ||
    phaseUnbalancePct === undefined ||
    Number.isNaN(phaseUnbalancePct)
  ) {
    return 'UNKNOWN';
  }
  return phaseUnbalancePct > thresholdPct ? 'WARNING' : 'NORMAL';
}

const SWITCH_TYPE_LABELS: Record<string, string> = {
  AUTO_RECLOSER: 'Main switch',
  LOAD_BREAK_SWITCH: 'Section switch',
  DDLO_FUSE: 'Branch fuse',
  AIR_BREAK_SWITCH: 'Line switch',
};

export function getSwitchTypeLabel(
  sw: Pick<AnalyticsSwitchAsset, 'switchType' | 'normalState'>
): string {
  if (sw.normalState === 'OPEN') return 'Backup link';
  return SWITCH_TYPE_LABELS[sw.switchType] ?? 'Switch';
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asSwitchState(value: unknown): 'OPEN' | 'CLOSED' {
  return value === 'OPEN' ? 'OPEN' : 'CLOSED';
}

/**
 * Parses a live `GET /api/v1/gis/layers` GeoJSON FeatureCollection into
 * typed structures for OutageMap, fault origin selectors, and switch overrides.
 */
export function parseGisLayersToAnalyticsNetwork(
  response: GisLayersResponse
): AnalyticsNetworkSnapshot {
  const substations: AnalyticsPointAsset[] = [];
  const poles: AnalyticsPointAsset[] = [];
  const conductors: AnalyticsConductorAsset[] = [];
  const switches: AnalyticsSwitchAsset[] = [];
  const transformers: AnalyticsTransformerAsset[] = [];
  const meters: AnalyticsMeterAsset[] = [];
  const switchDefaults: Record<string, 'OPEN' | 'CLOSED'> = {};
  const transformerCoordsByCode: Record<string, [number, number]> = {};

  for (const feature of response.features ?? []) {
    const props = feature.properties;
    if (!props) continue;

    const assetType = props.asset_type;
    const code = asString(props.code);
    const isDraft = Boolean(props.is_draft);

    if (assetType === 'CONDUCTOR') {
      if (feature.geometry?.type !== 'LineString') continue;
      conductors.push({
        id: String(feature.id),
        code,
        voltageLevel: asString(props.voltage_level, '11kV'),
        coordinates: feature.geometry.coordinates,
        isDraft,
      });
      continue;
    }

    if (feature.geometry?.type !== 'Point') continue;
    const coords = feature.geometry.coordinates;

    if (assetType === 'SUBSTATION') {
      substations.push({
        id: String(feature.id),
        code,
        coordinates: coords,
        isDraft,
        name: asString(props.name, code),
        capacityMva: asNumber(props.capacity_mva),
      });
    } else if (assetType === 'POLE') {
      poles.push({
        id: String(feature.id),
        code,
        coordinates: coords,
        isDraft,
        feederCode: asString(props.feeder_code),
      });
    } else if (assetType === 'SWITCH') {
      const currentState = asSwitchState(props.current_state);
      const normalState = asSwitchState(props.normal_state);
      switches.push({
        id: String(feature.id),
        code,
        poleCode: asString(props.pole_code),
        switchType: asString(props.switch_type, 'AIR_BREAK_SWITCH'),
        normalState,
        currentState,
        coordinates: coords,
        isDraft,
      });
      switchDefaults[code] = currentState;
    } else if (assetType === 'TRANSFORMER') {
      const dynamicLoad =
        typeof props.dynamic_admd_load_kva === 'number' &&
        Number.isFinite(props.dynamic_admd_load_kva)
          ? props.dynamic_admd_load_kva
          : null;
      const utilPct =
        typeof props.utilization_pct === 'number' &&
        Number.isFinite(props.utilization_pct)
          ? props.utilization_pct
          : null;
      transformers.push({
        id: String(feature.id),
        code,
        poleCode: asString(props.pole_code),
        feederCode: asString(props.feeder_code),
        ratedKva: asNumber(props.rated_kva),
        loadStatus: asString(props.load_status, 'NORMAL'),
        dynamicAdmdLoadKva: dynamicLoad,
        utilizationPct: utilPct,
        coordinates: coords,
        isDraft,
      });
      transformerCoordsByCode[code] = coords;
    } else if (assetType === 'METER') {
      const meterNo = asString(props.meter_no, code);
      meters.push({
        id: String(feature.id),
        code: meterNo,
        meterNo,
        customerName: asString(props.customer_name, meterNo),
        transformerCode: asString(props.transformer_code),
        isCritical: Boolean(props.is_critical),
        contractDemandKva: asNumber(props.contract_demand_kva),
        priorityLevel: asString(
          props.priority_level,
          props.is_critical ? 'CRITICAL' : 'STANDARD'
        ),
        coordinates: coords,
        isDraft,
      });
    }
  }

  const feederByPole = new Map(poles.map(p => [p.code, p.feederCode]));
  const draftSuffix = (isDraft: boolean) => (isDraft ? ' [Draft]' : '');

  const originOptions: FaultOriginOption[] = [
    ...switches.map(sw => {
      const feederCode = feederByPole.get(sw.poleCode);
      return {
        id: sw.id,
        code: sw.code,
        label: `${getSwitchTypeLabel(sw)} (${sw.code})${draftSuffix(sw.isDraft)}`,
        group: feederCode ? `Feeder ${feederCode}` : 'Other switches',
        kind: 'SWITCH' as const,
        coordinates: sw.coordinates,
        feederCode,
        isDraft: sw.isDraft,
        isNormallyOpen: sw.normalState === 'OPEN',
      };
    }),
    ...poles.map(p => ({
      id: p.id,
      code: p.code,
      label: `Pole ${p.code}${draftSuffix(p.isDraft)}`,
      group: 'Poles',
      kind: 'POLE' as const,
      coordinates: p.coordinates,
      feederCode: p.feederCode,
      isDraft: p.isDraft,
    })),
    ...transformers.map(tr => ({
      id: tr.id,
      code: tr.code,
      label: `Transformer ${tr.code}${draftSuffix(tr.isDraft)}`,
      group: 'Transformers',
      kind: 'TRANSFORMER' as const,
      coordinates: tr.coordinates,
      feederCode: tr.feederCode,
      isDraft: tr.isDraft,
    })),
  ];

  return {
    substations,
    poles,
    conductors,
    switches,
    transformers,
    meters,
    originOptions,
    switchDefaults,
    transformerCoordsByCode,
    totalAssets:
      transformers.length + poles.length + meters.length + switches.length,
    generatedAt: response.metadata?.generated_at ?? null,
  };
}

export function exportAffectedMetersCsv(trace: OutageTraceResult): void {
  const headers = [
    'Meter No',
    'Account No',
    'Customer Name',
    'Priority Level',
    'Critical Facility',
    'Connected Transformer',
    'Contract Demand (kVA)',
    'ADMD Load 0.4 (kVA)',
  ];

  const rows = trace.affected_meters.map(m => [
    m.meter_no,
    m.account_no,
    `"${m.customer_name.replace(/"/g, '""')}"`,
    m.priority_level,
    m.is_critical ? 'YES' : 'NO',
    m.connected_transformer,
    m.contract_demand_kva.toFixed(1),
    (m.contract_demand_kva * ADMD_DIVERSITY_FACTOR).toFixed(1),
  ]);

  const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join(
    '\n'
  );
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `gridx-outage-${trace.fault_origin.toLowerCase()}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
