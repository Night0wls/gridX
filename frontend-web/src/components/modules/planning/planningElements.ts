import type {
  PlannedGridItem,
  PlanningHistorySnapshot,
} from './planning';
import type {
  GeoJsonFeature,
  StagedElement,
} from './planningContracts';
import {
  featureCode,
  featureType,
  pointCoordinates,
} from './planningFeatures';
import {
  requirePoint,
  nearestFeederCode,
  nearestPoleCode,
  nearestTransformerCode,
  wiredTransformer,
} from './planningConnections';

export function buildStagedElements(
  snapshot: PlanningHistorySnapshot,
  networkFeatures: GeoJsonFeature[]
): StagedElement[] {
  const stagedElements: StagedElement[] = [];
  const liveAndDraft = [...networkFeatures];

  const stagedPoles = snapshot.items.filter(
    (item) => item.kind === 'pole' && item.status !== 'approved'
  );

  for (const item of stagedPoles) {
    const point = requirePoint(item);

    const feederCode = nearestFeederCode(
      liveAndDraft,
      point,
      item.sourceAssetId
    );

    liveAndDraft.push({
      id: item.id,
      geometry: { type: 'Point', coordinates: point },
      properties: {
        asset_type: 'POLE',
        code: item.generatedAssetId,
        feeder_code: feederCode,
        is_draft: true,
      },
    });

    stagedElements.push({
      element_type: 'POLE',
      code: item.generatedAssetId,
      geometry: { type: 'Point', coordinates: point },
      properties: {
        feeder_code: feederCode,
        pole_type: 'SPUN_CONCRETE',
        height_meters: 10,
        status: 'GOOD',
      },
    });
  }

  const stagedTransformers = snapshot.items.filter(
    (item) => item.kind === 'transformer'
  );

  for (const item of stagedTransformers) {
    const point = requirePoint(item);

    const poleCode = nearestPoleCode(
      liveAndDraft,
      point,
      item.sourceAssetId,
      true
    );

    const primaryVoltage = item.voltageSpec === '33kV' ? 33000 : 11000;

    // Mark the pole as occupied so the next transformer picks another one.
    const poleIndex = liveAndDraft.findIndex(
      (feature) =>
        featureType(feature) === 'POLE' && featureCode(feature) === poleCode
    );
    const pole = liveAndDraft[poleIndex];
    liveAndDraft[poleIndex] = {
      ...pole,
      properties: { ...pole.properties, has_transformer: true },
    };

    liveAndDraft.push({
      id: item.id,
      geometry: { type: 'Point', coordinates: point },
      properties: {
        asset_type: 'TRANSFORMER',
        code: item.generatedAssetId,
        pole_code: poleCode,
        rated_kva: item.capacityKva || 250,
        is_draft: true,
      },
    });

    stagedElements.push({
      element_type: 'TRANSFORMER',
      code: item.generatedAssetId,
      geometry: { type: 'Point', coordinates: point },
      properties: {
        pole_code: poleCode,
        rated_kva: item.capacityKva || 250,
        primary_voltage_v: primaryVoltage,
        secondary_voltage_v: 415,
      },
    });
  }

  const stagedSwitches = snapshot.items.filter(
    (item) => item.kind === 'switch'
  );

  for (const item of stagedSwitches) {
    const point = requirePoint(item);

    const poleCode = nearestPoleCode(
      liveAndDraft,
      point,
      item.sourceAssetId,
      false
    );

    stagedElements.push({
      element_type: 'SWITCH',
      code: item.generatedAssetId,
      geometry: { type: 'Point', coordinates: point },
      properties: {
        pole_code: poleCode,
        switch_type: 'AIR_BREAK_SWITCH',
        normal_state: 'CLOSED',
        current_state: 'CLOSED',
        rated_current_amps: 400,
      },
    });
  }

  // Save distribution wires as GeoJSON LineString conductors.
  for (const wire of snapshot.wires) {
    if (wire.kind === 'service_drop') continue;

    const fromItem = snapshot.items.find(
      (item) => item.id === wire.fromAssetId
    );

    const toItem = snapshot.items.find(
      (item) => item.id === wire.toAssetId
    );

    if (!fromItem || !toItem) {
      throw new Error(
        'A planned conductor references an asset that no longer exists.'
      );
    }

    const getPoleCode = (item: PlannedGridItem): string => {
      if (item.kind === 'pole') {
        return item.generatedAssetId;
      }

      if (item.kind === 'transformer') {
        const staged = stagedElements.find(
          (element) =>
            element.element_type === 'TRANSFORMER' &&
            element.code === item.generatedAssetId
        );

        return String(staged?.properties.pole_code ?? '');
      }

      if (item.kind === 'switch') {
        const staged = stagedElements.find(
          (element) =>
            element.element_type === 'SWITCH' &&
            element.code === item.generatedAssetId
        );

        return String(staged?.properties.pole_code ?? '');
      }

      throw new Error(
        'Distribution conductors must connect poles or pole-mounted equipment.'
      );
    };

    const startPoleCode = getPoleCode(fromItem);
    const endPoleCode = getPoleCode(toItem);

    if (!startPoleCode || !endPoleCode) {
      throw new Error('A conductor must connect two network poles.');
    }

    // Equipment is already connected to the pole it is mounted on.
    if (startPoleCode === endPoleCode) continue;

    // Find the actual pole geometries for the conductor endpoints.
    const startPole = liveAndDraft.find(
      (feature) =>
        featureType(feature) === 'POLE' &&
        featureCode(feature) === startPoleCode
    );

    const endPole = liveAndDraft.find(
      (feature) =>
        featureType(feature) === 'POLE' &&
        featureCode(feature) === endPoleCode
    );

    const startCoordinates = startPole
      ? pointCoordinates(startPole)
      : null;

    const endCoordinates = endPole
      ? pointCoordinates(endPole)
      : null;

    if (!startCoordinates || !endCoordinates) {
      throw new Error(
        `Cannot save conductor SPAN-${startPoleCode}-${endPoleCode}: connected pole coordinates were not found.`
      );
    }

    const code = `SPAN-${startPoleCode}-${endPoleCode}`.slice(0, 50);

    stagedElements.push({
      element_type: 'CONDUCTOR',
      code,
      geometry: {
        type: 'LineString',
        coordinates: [
          startCoordinates,
          endCoordinates,
        ],
      },
      properties: {
        start_pole_code: startPoleCode,
        end_pole_code: endPoleCode,
        voltage_level:
          wire.kind === 'mv_line' ? '11kV' : '400V_LV',
        conductor_type: 'ABC_70MM',
      },
    });
  }

  const stagedMeters = snapshot.items.filter(
    (item) => item.kind === 'home_connection'
  );

  for (const item of stagedMeters) {
    const point = requirePoint(item);

    // The lines the user drew decide the supply; otherwise use the nearest.
    const supply = wiredTransformer(item, snapshot);

    const transformerCode = nearestTransformerCode(
      liveAndDraft,
      point,
      supply?.generatedAssetId ?? item.sourceAssetId
    );

    stagedElements.push({
      element_type: 'METER',
      code: item.generatedAssetId,
      geometry: { type: 'Point', coordinates: point },
      properties: {
        transformer_code: transformerCode,
        customer_name: item.label || 'New Planning Connection',
        account_no: `${item.generatedAssetId}-ACC`,
        contract_demand_kva: item.capacityKva || 4.5,
        tariff_category: 'DOMESTIC',
        priority_level: 'STANDARD',
        is_critical: false,
      },
    });
  }

  return stagedElements;
}
