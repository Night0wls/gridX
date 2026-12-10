export interface MaintenanceAsset {
  id: string;
  code: string;
  type: string;
  status: string;
  voltage: string;
  geometry: {
    type: string;
    coordinates: unknown;
  };
  properties: Record<string, unknown>;
}

interface GisFeature {
  id: string;
  geometry: MaintenanceAsset['geometry'];
  properties: Record<string, unknown>;
}

interface GisResponse {
  type: string;
  features: GisFeature[];
}

export const maintenanceService = {
  async getAssets(
    signal?: AbortSignal
  ): Promise<MaintenanceAsset[]> {
    const response = await fetch('/api/v1/gis/layers', {
      signal,
    });

    if (!response.ok) {
      throw new Error(
        `Failed to load assets (${response.status})`
      );
    }

    const data: GisResponse = await response.json();

    if (!Array.isArray(data.features)) {
      throw new Error('Invalid GIS asset response');
    }

    return data.features
      .filter(
        (feature) => feature.properties.is_draft !== true
      )
      .map((feature) => {
        const properties = feature.properties;

        return {
          id: String(feature.id),

          code: String(
            properties.code ??
            properties.meter_no ??
            feature.id
          ),

          type: String(
            properties.asset_type ?? 'UNKNOWN'
          ),

          status: String(
            properties.status ?? 'UNKNOWN'
          ),

          voltage: String(
            properties.voltage_level ?? 'N/A'
          ),

          geometry: feature.geometry,
          properties,
        };
      });
  },
};