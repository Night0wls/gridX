import type {
  PlannedGridItem,
  PlanningHistorySnapshot,
} from './planning';
import type {
  GeoJsonFeature,
} from './planningContracts';
import {
  featureProperties,
  featureCode,
  featureId,
  featureType,
  pointCoordinates,
} from './planningFeatures';

export function requirePoint(item: PlannedGridItem): [number, number] {
  const longitude = item.position.lng;
  const latitude = item.position.lat;

  if (
    typeof longitude !== 'number' ||
    typeof latitude !== 'number' ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(latitude)
  ) {
    throw new Error(
      `Cannot save ${item.generatedAssetId}: the map did not provide valid coordinates.`
    );
  }

  return [longitude, latitude];
}

function distanceMeters(
  a: [number, number],
  b: [number, number]
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = radians(b[1] - a[1]);
  const dLon = radians(b[0] - a[0]);
  const lat1 = radians(a[1]);
  const lat2 = radians(b[1]);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;

  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function featurePoint(feature: GeoJsonFeature): [number, number] | null {
  return pointCoordinates(feature);
}

function nearestFeature(
  candidates: GeoJsonFeature[],
  point: [number, number],
  predicate: (feature: GeoJsonFeature) => boolean = () => true
): GeoJsonFeature | undefined {
  let nearest: GeoJsonFeature | undefined;
  let nearestDistance = Number.POSITIVE_INFINITY;

  for (const feature of candidates) {
    if (!predicate(feature)) continue;

    const coordinates = featurePoint(feature);
    if (!coordinates) continue;

    const distance = distanceMeters(point, coordinates);

    if (distance < nearestDistance) {
      nearest = feature;
      nearestDistance = distance;
    }
  }

  return nearest;
}

export function nearestFeederCode(
  features: GeoJsonFeature[],
  point: [number, number],
  reference: string
): string {
  const feeders = features.filter(
    (feature) => featureType(feature) === 'FEEDER'
  );

  const referenced = feeders.find(
    (feature) =>
      featureId(feature) === reference || featureCode(feature) === reference
  );

  if (referenced) return featureCode(referenced);

  let nearest: GeoJsonFeature | undefined;
  let best = Number.POSITIVE_INFINITY;

  for (const feeder of feeders) {
    const coordinates = feeder.geometry?.coordinates;

    if (
      feeder.geometry?.type !== 'LineString' ||
      !Array.isArray(coordinates)
    ) {
      continue;
    }

    for (const coordinate of coordinates) {
      if (
        !Array.isArray(coordinate) ||
        typeof coordinate[0] !== 'number' ||
        typeof coordinate[1] !== 'number'
      ) {
        continue;
      }

      const distance = distanceMeters(point, [
        coordinate[0],
        coordinate[1],
      ]);

      if (distance < best) {
        best = distance;
        nearest = feeder;
      }
    }
  }

  if (!nearest) {
    throw new Error('No real feeder was found for the new planning pole.');
  }

  return featureCode(nearest);
}

export function nearestPoleCode(
  features: GeoJsonFeature[],
  point: [number, number],
  preferredReference: string,
  excludeOccupied: boolean
): string {
  const poles = features.filter(
    (feature) => featureType(feature) === 'POLE'
  );

  const referenced = poles.find(
    (feature) =>
      featureId(feature) === preferredReference ||
      featureCode(feature) === preferredReference
  );

  if (referenced) return featureCode(referenced);

  const nearest = nearestFeature(
    poles,
    point,
    (feature) =>
      !excludeOccupied ||
      featureProperties(feature).has_transformer !== true
  );

  if (!nearest) {
    throw new Error(
      'A real network pole is required before this transformer or switch can be saved.'
    );
  }

  return featureCode(nearest);
}

export function nearestTransformerCode(
  features: GeoJsonFeature[],
  point: [number, number],
  preferredReference: string
): string {
  const transformers = features.filter(
    (feature) => featureType(feature) === 'TRANSFORMER'
  );

  const referenced = transformers.find(
    (feature) =>
      featureId(feature) === preferredReference ||
      featureCode(feature) === preferredReference
  );

  if (referenced) return featureCode(referenced);

  const nearest = nearestFeature(transformers, point);

  if (!nearest) {
    throw new Error(
      'A real transformer is required before a meter can be added.'
    );
  }

  return featureCode(nearest);
}

/** Follows the drawn wires from a home, through poles and switches, to a transformer. */
export function wiredTransformer(
  home: PlannedGridItem,
  { items, wires }: PlanningHistorySnapshot
): PlannedGridItem | undefined {
  const itemById = new Map(items.map((item) => [item.id, item]));
  const visited = new Set([home.id]);

  // A Set also visits ids added while looping, nearest connections first.
  for (const id of visited) {
    const item = itemById.get(id);
    if (item?.kind === 'transformer') return item;
    if (!item || (item.kind === 'home_connection' && item !== home)) continue;

    for (const wire of wires) {
      if (wire.fromAssetId === id) visited.add(wire.toAssetId);
      else if (wire.toAssetId === id) visited.add(wire.fromAssetId);
    }
  }

  return undefined;
}
