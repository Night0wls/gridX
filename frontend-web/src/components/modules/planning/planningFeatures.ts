import type {
  MapPoint,
  PlannedAssetKind,
  PlannedGridItem,
  PlanningLayerCounts,
  PlanningWireConnection,
  VoltageSpec,
} from './planning';
import type {
  GeoJsonFeature,
} from './planningContracts';

export function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

export function featureProperties(feature: GeoJsonFeature): Record<string, unknown> {
  return feature.properties ?? {};
}

export function featureCode(feature: GeoJsonFeature): string {
  const props = featureProperties(feature);
  return String(props.code ?? props.meter_no ?? '');
}

export function featureId(feature: GeoJsonFeature): string {
  const props = featureProperties(feature);
  return String(feature.id ?? props.id ?? featureCode(feature));
}

export function featureType(feature: GeoJsonFeature): string {
  const props = featureProperties(feature);
  return String(props.asset_type ?? props.element_type ?? '');
}

export function pointCoordinates(feature: GeoJsonFeature): [number, number] | null {
  const coordinates = feature.geometry?.coordinates;

  if (
    feature.geometry?.type !== 'Point' ||
    !Array.isArray(coordinates) ||
    typeof coordinates[0] !== 'number' ||
    typeof coordinates[1] !== 'number'
  ) {
    return null;
  }

  return [coordinates[0], coordinates[1]];
}

function itemPosition(feature: GeoJsonFeature): MapPoint {
  const coordinates = pointCoordinates(feature);

  if (!coordinates) {
    return { xPercent: 50, yPercent: 50 };
  }

  return {
    xPercent: 50,
    yPercent: 50,
    lng: coordinates[0],
    lat: coordinates[1],
  };
}

export function countsFromFeatures(features: GeoJsonFeature[]): PlanningLayerCounts {
  const live = features.filter(
    (feature) => featureProperties(feature).is_draft !== true
  );

  return {
    transformers: live.filter((f) => featureType(f) === 'TRANSFORMER').length,
    poles: live.filter((f) => featureType(f) === 'POLE').length,
    meters: live.filter((f) => featureType(f) === 'METER').length,
    switches: live.filter((f) => featureType(f) === 'SWITCH').length,
  };
}

function toDraftStatus(status: string): PlannedGridItem['status'] {
  if (status === 'PROMOTED_LIVE') return 'approved';
  if (status === 'PENDING_APPROVAL') return 'pending_chief_engineer';
  if (status === 'REJECTED') return 'rejected';
  return 'draft';
}
export function mapDraftFeatures(
  features: GeoJsonFeature[],
  draftCode: string,
  status: string,
  updatedAt?: string
): { items: PlannedGridItem[]; wires: PlanningWireConnection[] } {
  const staged = features.filter(
    (feature) => featureProperties(feature).is_draft === true
  );

  const items: PlannedGridItem[] = [];
  const wires: PlanningWireConnection[] = [];
  const itemByCode = new Map<string, PlannedGridItem>();

  // First, map all staged assets.
  for (const feature of staged) {
    const type = featureType(feature);

    if (type === 'CONDUCTOR') continue;

    let kind: PlannedAssetKind | null = null;

    if (type === 'POLE') kind = 'pole';
    else if (type === 'TRANSFORMER') kind = 'transformer';
    else if (type === 'SWITCH') kind = 'switch';
    else if (type === 'METER') kind = 'home_connection';

    if (!kind) continue;

    const props = featureProperties(feature);
    const code = featureCode(feature);

    const item: PlannedGridItem = {
      id: featureId(feature),
      generatedAssetId: code,
      draftCode,
      kind,
      label:
        kind === 'transformer'
          ? 'Step-Down Transformer'
          : kind === 'pole'
            ? 'Concrete Distribution Pole'
            : kind === 'switch'
              ? 'Sectionalizer Switch'
              : String(
                  props.customer_name ??
                    'Residential LV Service Drop'
                ),
      sourceAssetId: String(
        props.pole_code ??
          props.feeder_code ??
          props.transformer_code ??
          ''
      ),
      targetAssetId: String(
        props.pole_code ??
          props.feeder_code ??
          props.transformer_code ??
          ''
      ),
      position: itemPosition(feature),
      voltageSpec:
        kind === 'transformer'
          ? Number(props.primary_voltage_v) === 33000
            ? '33kV'
            : '11kV'
          : (String(props.voltage_level ?? '400V_LV') as VoltageSpec),
      capacityKva: Number(
        props.rated_kva ??
          props.contract_demand_kva ??
          0
      ),
      status: toDraftStatus(status),
      createdAt: updatedAt ?? '',
    };

    items.push(item);
    itemByCode.set(code, item);
  }

  // Restore conductor connections, including connections to live poles.
  for (const feature of staged) {
    const type = featureType(feature);
    const props = featureProperties(feature);

    if (type === 'CONDUCTOR') {
      const startId = String(props.start_pole_id ?? '');
      const endId = String(props.end_pole_id ?? '');
      const startCode = String(props.start_pole_code ?? '');
      const endCode = String(props.end_pole_code ?? '');

      let from = itemByCode.get(startCode);
      let to = itemByCode.get(endCode);

      // A conductor can connect a staged pole to an existing live pole.
      // Live poles are not in the staged list, so look them up in all features.
      const findOrCreatePole = (
        code: string,
        id: string
      ): PlannedGridItem | undefined => {
        const existing = itemByCode.get(code);

        if (existing) return existing;

        const liveFeature = features.find(
          (candidate) =>
            featureType(candidate) === 'POLE' &&
            (
              featureCode(candidate) === code ||
              featureId(candidate) === id
            )
        );

        if (!liveFeature) return undefined;

        const liveCode = featureCode(liveFeature);

        const livePole: PlannedGridItem = {
          id: featureId(liveFeature),
          generatedAssetId: liveCode,
          draftCode,
          kind: 'pole',
          label: 'Existing Network Pole',
          sourceAssetId: '',
          targetAssetId: '',
          position: itemPosition(liveFeature),
          voltageSpec: '400V_LV',
          capacityKva: 0,
          status: 'approved',
          createdAt: '',
        };

        itemByCode.set(liveCode, livePole);
        items.push(livePole);

        return livePole;
      };

      from =
        from ??
        findOrCreatePole(startCode, startId);

      to =
        to ??
        findOrCreatePole(endCode, endId);

      if (!from || !to) {
        console.warn(
          'Could not restore conductor connection:',
          {
            code: featureCode(feature),
            startCode,
            endCode,
            startId,
            endId,
          }
        );

        continue;
      }

      wires.push({
        id: featureId(feature),
        draftCode,
        fromAssetId: from.id,
        toAssetId: to.id,
        kind:
          String(props.voltage_level ?? '').includes('11') ||
          String(props.voltage_level ?? '').includes('33')
            ? 'mv_line'
            : 'lv_line',
        status:
          toDraftStatus(status) === 'approved'
            ? 'approved'
            : 'draft',
      });
    } else if (type === 'METER') {
      const transformer = itemByCode.get(
        String(props.transformer_code ?? '')
      );

      const meter = itemByCode.get(featureCode(feature));

      if (transformer && meter) {
        wires.push({
          id: `service-${featureId(feature)}`,
          draftCode,
          fromAssetId: transformer.id,
          toAssetId: meter.id,
          kind: 'service_drop',
          status:
            toDraftStatus(status) === 'approved'
              ? 'approved'
              : 'draft',
        });
      }
    }
  }

  return { items, wires };
}
