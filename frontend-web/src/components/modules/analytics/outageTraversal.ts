import {
  INITIAL_CONDUCTORS,
  INITIAL_METERS,
  INITIAL_POLES,
  INITIAL_SWITCHES,
  INITIAL_TRANSFORMERS,
} from '../../../services/mockData';
import type {
  CustomerMeter,
  OutageTraceResult,
  Transformer,
} from '../../../types';

export type FaultType =
  | 'AIR_BREAK_SWITCH_OPEN'
  | 'BREAKER_TRIP'
  | 'CONDUCTOR_FAULT'
  | 'TRANSFORMER_FAILURE';

export interface FaultOriginOption {
  id: string;
  code: string;
  label: string;
  kind: 'SWITCH' | 'POLE' | 'TRANSFORMER';
  coordinates: [number, number];
}

export interface ExtendedOutageTraceResult extends OutageTraceResult {
  pruned_switches: string[];
  fault_origin_coordinates?: [number, number];
}

export interface TransformerAdmdMetrics {
  admdLoadKva: number;
  baseContractKva: number;
  connectedCustomers: number;
  utilizationPct: number;
  headroomKva: number;
  phaseUnbalancePct: number;
  status: 'NORMAL' | 'HIGH_LOAD' | 'OVERLOADED';
}

const ADMD_FACTOR = 0.4;
const UNSERVED_ENERGY_PF = 0.9;

export function getFaultOriginOptions(): FaultOriginOption[] {
  const switches: FaultOriginOption[] = INITIAL_SWITCHES.filter(
    sw => !sw.is_draft
  ).map(sw => ({
    id: sw.id,
    code: sw.code,
    label: `${sw.code} — Air-Break Switch (${sw.pole_code})`,
    kind: 'SWITCH',
    coordinates: sw.coordinates,
  }));

  const poles: FaultOriginOption[] = INITIAL_POLES.filter(
    pole => !pole.is_draft
  ).map(pole => ({
    id: pole.id,
    code: pole.code,
    label: `${pole.code} — ${pole.pole_type.replace('_', ' ')} Pole`,
    kind: 'POLE',
    coordinates: pole.coordinates,
  }));

  const transformers: FaultOriginOption[] = INITIAL_TRANSFORMERS.filter(
    tr => !tr.is_draft
  ).map(tr => ({
    id: tr.id,
    code: tr.code,
    label: `${tr.code} — ${tr.rated_kva} kVA Transformer (${tr.pole_code})`,
    kind: 'TRANSFORMER',
    coordinates: tr.coordinates,
  }));

  return [...switches, ...poles, ...transformers];
}

/**
 * Domain Rule 5: Dynamic ADMD Transformer Loading (0.4 diversity factor).
 * Never reads static `current_load_kva`; computes from connected CustomerMeters
 * via `transformer_code`, with mock fallback only when no meters are linked.
 */
export function computeTransformerAdmdMetrics(
  transformer: Transformer,
  meters: CustomerMeter[] = INITIAL_METERS,
  extraContractKva = 0
): TransformerAdmdMetrics {
  const linkedMeters = meters.filter(
    meter => !meter.is_draft && meter.transformer_code === transformer.code
  );

  const hasLinkedMeters = linkedMeters.length > 0;
  const baseContractKva = hasLinkedMeters
    ? linkedMeters.reduce((sum, meter) => sum + meter.contract_demand_kva, 0)
    : (transformer.dynamic_admd_load_kva ?? 0) / ADMD_FACTOR;

  const baseAdmdKva = hasLinkedMeters
    ? baseContractKva * ADMD_FACTOR
    : (transformer.dynamic_admd_load_kva ?? 0);

  const admdLoadKva = baseAdmdKva + extraContractKva * ADMD_FACTOR;
  const utilizationPct =
    transformer.rated_kva > 0 ? (admdLoadKva / transformer.rated_kva) * 100 : 0;
  const headroomKva = transformer.rated_kva - admdLoadKva;

  const phases = [
    transformer.phase_a_amps,
    transformer.phase_b_amps,
    transformer.phase_c_amps,
  ];
  const avgAmps = phases.reduce((sum, val) => sum + val, 0) / 3;
  const maxDev = Math.max(...phases.map(val => Math.abs(val - avgAmps)));
  const phaseUnbalancePct = avgAmps > 0 ? (maxDev / avgAmps) * 100 : 0;

  const status: TransformerAdmdMetrics['status'] =
    utilizationPct > 100
      ? 'OVERLOADED'
      : utilizationPct >= 80
        ? 'HIGH_LOAD'
        : 'NORMAL';

  return {
    admdLoadKva: Number(admdLoadKva.toFixed(1)),
    baseContractKva: Number((baseContractKva + extraContractKva).toFixed(1)),
    connectedCustomers: hasLinkedMeters ? linkedMeters.length : 42,
    utilizationPct: Number(utilizationPct.toFixed(1)),
    headroomKva: Number(headroomKva.toFixed(1)),
    phaseUnbalancePct: Number(phaseUnbalancePct.toFixed(1)),
    status,
  };
}

function buildIsolationPolygon(
  points: Array<[number, number]>
): Array<[number, number]> {
  if (points.length === 0) return [];

  let minLng = points[0][0];
  let maxLng = points[0][0];
  let minLat = points[0][1];
  let maxLat = points[0][1];

  for (const [lng, lat] of points) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  const padLng = 0.00022;
  const padLat = 0.00018;

  return [
    [minLng - padLng, minLat - padLat],
    [maxLng + padLng, minLat - padLat],
    [maxLng + padLng, maxLat + padLat],
    [minLng - padLng, maxLat + padLat],
    [minLng - padLng, minLat - padLat],
  ];
}

/**
 * Executes downstream graph traversal from a fault origin while honoring:
 * - Rule 1: `start_pole_code` -> `end_pole_code` conductor edges
 * - Rule 2: Meter resolution strictly via `transformer_code`
 * - Rule 3: Pruning traversal at downstream `OPEN` switches
 * - Rule 4: Cycle guard via `visited` Set
 * - Rule 5: Dynamic ADMD interrupted load (0.4 factor)
 * - Rule 6: Live assets only (`!is_draft`)
 */
export function runOutageTrace(
  originCode: string,
  faultType: FaultType,
  switchStates: Record<string, 'OPEN' | 'CLOSED'>
): ExtendedOutageTraceResult {
  const livePoles = INITIAL_POLES.filter(p => !p.is_draft);
  const liveConductors = INITIAL_CONDUCTORS.filter(c => !c.is_draft);
  const liveSwitches = INITIAL_SWITCHES.filter(sw => !sw.is_draft);
  const liveTransformers = INITIAL_TRANSFORMERS.filter(tr => !tr.is_draft);
  const liveMeters = INITIAL_METERS.filter(m => !m.is_draft);

  const originSwitch = liveSwitches.find(sw => sw.code === originCode);
  const originPole = livePoles.find(p => p.code === originCode);
  const originTransformer = liveTransformers.find(tr => tr.code === originCode);

  const isolatedSwitches: string[] = [];
  const prunedSwitches: string[] = [];
  const downstreamPoles: string[] = [];
  const downstreamConductors: string[] = [];
  let isolatedTransformerObjects: Transformer[] = [];
  let faultOriginCoords: [number, number] | undefined;

  if (originTransformer) {
    faultOriginCoords = originTransformer.coordinates;
    const mountedPole = livePoles.find(
      p => p.code === originTransformer.pole_code
    );
    if (mountedPole) {
      downstreamPoles.push(mountedPole.code);
    }
    isolatedTransformerObjects = [originTransformer];
  } else {
    const startPoleCode = originSwitch?.pole_code ?? originPole?.code;
    faultOriginCoords = originSwitch?.coordinates ?? originPole?.coordinates;

    if (originSwitch) {
      isolatedSwitches.push(originSwitch.code);
    }

    if (startPoleCode) {
      // Rule 4: Cycle guard tracking visited poles
      const visited = new Set<string>([startPoleCode]);
      const queue: string[] = [startPoleCode];

      while (queue.length > 0) {
        const currentPoleCode = queue.shift()!;
        downstreamPoles.push(currentPoleCode);

        // Rule 3: Prune downstream traversal at open air-break switches
        const switchesAtPole = liveSwitches.filter(
          sw => sw.pole_code === currentPoleCode
        );
        let isPrunedHere = false;

        for (const sw of switchesAtPole) {
          const state = switchStates[sw.code] ?? sw.current_state;
          if (currentPoleCode !== startPoleCode && state === 'OPEN') {
            prunedSwitches.push(sw.code);
            isPrunedHere = true;
          } else if (!isolatedSwitches.includes(sw.code)) {
            isolatedSwitches.push(sw.code);
          }
        }

        if (isPrunedHere) {
          continue;
        }

        // Rule 1: Traverse via start_pole_code -> end_pole_code
        const outgoing = liveConductors.filter(
          c => c.start_pole_code === currentPoleCode
        );

        for (const conductor of outgoing) {
          if (!downstreamConductors.includes(conductor.code)) {
            downstreamConductors.push(conductor.code);
          }
          if (!visited.has(conductor.end_pole_code)) {
            visited.add(conductor.end_pole_code);
            queue.push(conductor.end_pole_code);
          }
        }
      }
    }

    const downstreamPoleSet = new Set(downstreamPoles);
    isolatedTransformerObjects = liveTransformers.filter(tr =>
      downstreamPoleSet.has(tr.pole_code)
    );
  }

  const isolatedTransformers = isolatedTransformerObjects.map(tr => tr.code);
  const isolatedTransformerSet = new Set(isolatedTransformers);

  // Rule 2: Resolve affected meters strictly via transformer_code
  const affectedMeters = liveMeters.filter(m =>
    isolatedTransformerSet.has(m.transformer_code)
  );

  const criticalCount = affectedMeters.filter(m => m.is_critical).length;

  let aggregateContractDemandKva = affectedMeters.reduce(
    (sum, m) => sum + m.contract_demand_kva,
    0
  );

  // Account for unlinked mock transformers (e.g., DT-0119)
  for (const tr of isolatedTransformerObjects) {
    const hasLinked = affectedMeters.some(m => m.transformer_code === tr.code);
    if (!hasLinked && tr.dynamic_admd_load_kva) {
      aggregateContractDemandKva += tr.dynamic_admd_load_kva / ADMD_FACTOR;
    }
  }

  const admdInterruptedLoadKva = aggregateContractDemandKva * ADMD_FACTOR;
  const estimatedUnservedEnergy = admdInterruptedLoadKva * UNSERVED_ENERGY_PF;

  const polygonPoints: Array<[number, number]> = [];
  if (faultOriginCoords) polygonPoints.push(faultOriginCoords);

  const downstreamPoleSet = new Set(downstreamPoles);
  for (const p of livePoles) {
    if (downstreamPoleSet.has(p.code)) polygonPoints.push(p.coordinates);
  }
  for (const tr of isolatedTransformerObjects) {
    polygonPoints.push(tr.coordinates);
  }
  for (const m of affectedMeters) {
    polygonPoints.push(m.coordinates);
  }

  return {
    status: 'ISOLATED',
    fault_origin: originCode,
    fault_type: faultType,
    isolated_switches: isolatedSwitches,
    pruned_switches: prunedSwitches,
    downstream_poles: downstreamPoles,
    downstream_conductors: downstreamConductors,
    isolated_transformers: isolatedTransformers,
    total_affected_customers:
      affectedMeters.length > 0
        ? affectedMeters.length
        : isolatedTransformerObjects.length > 0
          ? 42
          : 0,
    critical_facilities_count: criticalCount,
    aggregate_contract_demand_kva: Number(
      aggregateContractDemandKva.toFixed(1)
    ),
    admd_interrupted_load_kva: Number(admdInterruptedLoadKva.toFixed(1)),
    estimated_unserved_energy_kwh_per_hour: Number(
      estimatedUnservedEnergy.toFixed(1)
    ),
    affected_meters: affectedMeters.map(m => ({
      meter_no: m.meter_no,
      account_no: m.account_no,
      customer_name: m.customer_name,
      priority_level: m.priority_level,
      is_critical: m.is_critical,
      contract_demand_kva: m.contract_demand_kva,
      connected_transformer: m.transformer_code,
      coordinates: m.coordinates,
    })),
    isolation_polygon: buildIsolationPolygon(polygonPoints),
    fault_origin_coordinates: faultOriginCoords,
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
    (m.contract_demand_kva * ADMD_FACTOR).toFixed(1),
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
