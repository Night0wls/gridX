import {
  MapPoint,
  PlannedAssetKind,
  PlannedGridItem,
  PlanningHistorySnapshot,
  PlanningLayerCounts,
  PlanningWireConnection,
  VoltageSpec,
} from './planning';
import type { InitialPlanningDraftData } from './planningService';
const DEFAULT_DRAFT_CODE = 'DRAFT-MRT-2026-01';

export function createDraftLayerTopology(draftCode: string): {
  items: PlannedGridItem[];
  wires: PlanningWireConnection[];
} {
  const normalized = draftCode.trim().toUpperCase();
  const suffix = normalized.replace(/[^A-Z0-9]/g, '').slice(-4) || 'NEW';
  const offsetSeed =
    normalized.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % 9;
  const xShift = (offsetSeed - 4) * 2.2;
  const yShift = ((offsetSeed % 5) - 2) * 2.0;

  const txId = `tx-${suffix.toLowerCase()}-${Date.now().toString(36)}`;
  const poleId = `pole-${suffix.toLowerCase()}-${(Date.now() + 1).toString(36)}`;
  const hcId = `hc-${suffix.toLowerCase()}-${(Date.now() + 2).toString(36)}`;

  const items: PlannedGridItem[] = [
    {
      id: txId,
      generatedAssetId: `TX-${suffix}-01`,
      draftCode: normalized,
      kind: 'transformer',
      label: `Step-Down Transformer (${normalized})`,
      sourceAssetId: 'FDR-MRT-01',
      targetAssetId: 'FDR-MRT-01',
      position: {
        xPercent: Math.max(12, Math.min(85, 46 + xShift)),
        yPercent: Math.max(15, Math.min(82, 45 + yShift)),
        lat: 6.7969 + yShift * 0.0002,
        lng: 79.9008 + xShift * 0.0002,
      },
      voltageSpec: '11kV',
      capacityKva: 250,
      status: 'draft',
      createdAt: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
    },
    {
      id: poleId,
      generatedAssetId: `POLE-${suffix}-01`,
      draftCode: normalized,
      kind: 'pole',
      label: 'Concrete Distribution Pole',
      sourceAssetId: txId,
      targetAssetId: txId,
      position: {
        xPercent: Math.max(12, Math.min(85, 55 + xShift)),
        yPercent: Math.max(15, Math.min(82, 49 + yShift)),
        lat: 6.7964 + yShift * 0.0002,
        lng: 79.9016 + xShift * 0.0002,
      },
      voltageSpec: '400V_LV',
      capacityKva: 0,
      spanMeters: 36,
      status: 'draft',
      createdAt: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
    },
    {
      id: hcId,
      generatedAssetId: `HC-${suffix}-01`,
      draftCode: normalized,
      kind: 'home_connection',
      label: 'Residential LV Service Drop',
      sourceAssetId: poleId,
      targetAssetId: poleId,
      position: {
        xPercent: Math.max(12, Math.min(85, 62 + xShift)),
        yPercent: Math.max(15, Math.min(82, 54 + yShift)),
        lat: 6.7957 + yShift * 0.0002,
        lng: 79.9022 + xShift * 0.0002,
      },
      voltageSpec: '400V_LV',
      capacityKva: 4.5,
      spanMeters: 22,
      status: 'draft',
      createdAt: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
    },
  ];

  const wires: PlanningWireConnection[] = [
    {
      id: `wire-${suffix.toLowerCase()}-1`,
      draftCode: normalized,
      fromAssetId: txId,
      toAssetId: poleId,
      kind: 'lv_line',
      status: 'draft',
    },
    {
      id: `wire-${suffix.toLowerCase()}-2`,
      draftCode: normalized,
      fromAssetId: poleId,
      toAssetId: hcId,
      kind: 'service_drop',
      status: 'draft',
    },
  ];

  return { items, wires };
}

export function getSeedPlanningDraft(draftCode: string): InitialPlanningDraftData {
  const normalized = draftCode.trim().toUpperCase() || DEFAULT_DRAFT_CODE;

  const items: PlannedGridItem[] =
    normalized === DEFAULT_DRAFT_CODE
      ? [
          {
            id: 'seed-tx-1',
            generatedAssetId: 'TX-MRT-042',
            draftCode: normalized,
            kind: 'transformer',
            label: 'Step-Down Transformer',
            sourceAssetId: 'FDR-MRT-01',
            targetAssetId: 'FDR-MRT-01',
            position: { xPercent: 45, yPercent: 44, lat: 6.7969, lng: 79.9008 },
            voltageSpec: '11kV',
            capacityKva: 250,
            status: 'draft',
            createdAt: '08:15',
          },
          {
            id: 'seed-pole-1',
            generatedAssetId: 'POLE-MRT-001',
            draftCode: normalized,
            kind: 'pole',
            label: 'Concrete Distribution Pole',
            sourceAssetId: 'TX-MRT-042',
            targetAssetId: 'TX-MRT-042',
            position: { xPercent: 54, yPercent: 48, lat: 6.7964, lng: 79.9016 },
            voltageSpec: '400V_LV',
            capacityKva: 0,
            spanMeters: 38,
            status: 'draft',
            createdAt: '08:18',
          },
          {
            id: 'seed-sw-1',
            generatedAssetId: 'SW-MRT-009',
            draftCode: normalized,
            kind: 'switch',
            label: 'Sectionalizer Switch',
            sourceAssetId: 'POLE-MRT-001',
            targetAssetId: 'POLE-MRT-001',
            position: { xPercent: 49, yPercent: 53, lat: 6.7959, lng: 79.9012 },
            voltageSpec: '400V_LV',
            capacityKva: 0,
            status: 'draft',
            createdAt: '08:20',
          },
          {
            id: 'seed-home-1',
            generatedAssetId: 'HC-MRT-001',
            draftCode: normalized,
            kind: 'home_connection',
            label: 'Residential LV Service Drop',
            sourceAssetId: 'POLE-MRT-001',
            targetAssetId: 'POLE-MRT-001',
            position: { xPercent: 61, yPercent: 55, lat: 6.7956, lng: 79.9023 },
            endPosition: { xPercent: 54, yPercent: 48, lat: 6.7964, lng: 79.9016 },
            voltageSpec: '400V_LV',
            capacityKva: 4.5,
            spanMeters: 24,
            status: 'draft',
            createdAt: '08:24',
          },
        ]
      : createDraftLayerTopology(normalized).items;

  const wires: PlanningWireConnection[] =
    normalized === DEFAULT_DRAFT_CODE
      ? [
          {
            id: 'seed-wire-1',
            draftCode: normalized,
            fromAssetId: 'seed-tx-1',
            toAssetId: 'seed-pole-1',
            kind: 'lv_line',
            status: 'draft',
          },
          {
            id: 'seed-wire-2',
            draftCode: normalized,
            fromAssetId: 'seed-pole-1',
            toAssetId: 'seed-sw-1',
            kind: 'lv_line',
            status: 'draft',
          },
          {
            id: 'seed-wire-3',
            draftCode: normalized,
            fromAssetId: 'seed-pole-1',
            toAssetId: 'seed-home-1',
            kind: 'service_drop',
            status: 'draft',
          },
        ]
      : createDraftLayerTopology(normalized).wires;

  const baseCounts: PlanningLayerCounts = {
    transformers: 329,
    poles: 3742,
    meters: 8421,
    switches: 354,
  };

  return { items, wires, baseCounts };
}
