
import {
    INITIAL_SUBSTATIONS,
    INITIAL_FEEDERS,
    INITIAL_POLES,
    INITIAL_CONDUCTORS,
    INITIAL_TRANSFORMERS,
    INITIAL_SWITCHES,
    INITIAL_METERS,
} from './mockData';

export type MaintenanceDataSource = 'API' | 'MOCK';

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

export interface MaintenanceAssetResponse {
    assets: MaintenanceAsset[];
    source: MaintenanceDataSource;
    message?: string;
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

// Convert existing team mock fixtures into maintenance assets.
function createMockAsset(
    asset: {
        id: string;
        is_draft?: boolean;
    },
    type: string,
    code: string,
    status: string,
    voltage: string,
    coordinates: unknown,
    extraProperties: Record<string, unknown> = {}
): MaintenanceAsset {
    return {
        id: asset.id,
        code,
        type,
        status,
        voltage,

        geometry: {
            type: type === 'CONDUCTOR' ? 'LineString' : 'Point',
            coordinates: coordinates ?? null,
        },

        properties: {
            ...asset,
            ...extraProperties,
            code,
            asset_type: type,
            status,
            voltage_level: voltage,
            data_source: 'MOCK',
            location_source: coordinates
                ? 'MOCK_COORDINATES'
                : 'UNAVAILABLE',
        },
    };
}

export function getMockMaintenanceAssets(): MaintenanceAsset[] {
    const assets: MaintenanceAsset[] = [
        // Substations
        ...INITIAL_SUBSTATIONS.map(asset =>
            createMockAsset(
                asset,
                'SUBSTATION',
                asset.code,
                'UNKNOWN',
                `${asset.primary_voltage_kv}/${asset.secondary_voltage_kv}kV`,
                asset.coordinates
            )
        ),

        // Feeders
        ...INITIAL_FEEDERS.map(asset =>
            createMockAsset(
                asset,
                'FEEDER',
                asset.code,
                asset.status,
                `${asset.voltage_kv}kV`,
                null
            )
        ),

        // Poles
        ...INITIAL_POLES.map(asset =>
            createMockAsset(
                asset,
                'POLE',
                asset.code,
                asset.status,
                '11kV',
                asset.coordinates
            )
        ),

        // Conductors
        ...INITIAL_CONDUCTORS.map(asset =>
            createMockAsset(
                asset,
                'CONDUCTOR',
                asset.code,
                'UNKNOWN',
                asset.voltage_level,
                asset.coordinates
            )
        ),

        // Transformers
        ...INITIAL_TRANSFORMERS.map(asset => {


            const rated = asset.rated_kva;

            const currents = [
                asset.phase_a_amps,
                asset.phase_b_amps,
                asset.phase_c_amps,
            ];

            const average =
                currents.reduce((sum, value) => sum + value, 0) / 3;

            const phaseUnbalance =
                currents.every(value =>
                    Number.isFinite(value) && value >= 0
                ) && average > 0
                    ? (
                        Math.max(
                            ...currents.map(value =>
                                Math.abs(value - average)
                            )
                        ) / average
                    ) * 100
                    : null;

         const connectedMeters = INITIAL_METERS.filter(
    meter =>
        meter.transformer_code === asset.code &&
        meter.is_draft !== true
);

const knownContractDemand = connectedMeters.reduce(
    (sum, meter) => sum + meter.contract_demand_kva,
    0
);

const ADMD_FACTOR = 0.4;

const load =
    connectedMeters.length > 0
        ? knownContractDemand * ADMD_FACTOR
        : asset.dynamic_admd_load_kva ?? null;

            return createMockAsset(
                asset,
                'TRANSFORMER',
                asset.code,
                asset.status,
                `${asset.primary_voltage_v / 1000}kV/${asset.secondary_voltage_v}V`,
                asset.coordinates,
                {
                    rated_kva: rated,
                    current_load_kva: load,
                    estimated_load_kva: load,
                    load_source: 'ADMD_ESTIMATE',

                    loading_pct:
                        rated > 0 && load !== null
                            ? (load / rated) * 100
                            : null,

                    headroom_kva:
  load !== null ? rated - load : null,

                    oil_temp_celsius: asset.oil_temp_celsius,
                    phase_unbalance_pct: phaseUnbalance,

                    connected_customers:
                        connectedMeters.length || null,

                    total_contract_kva:
                        connectedMeters.length > 0
                            ? knownContractDemand
                            : null,
                }
            );
        }),

        // Switches
        ...INITIAL_SWITCHES.map(asset =>
            createMockAsset(
                asset,
                'SWITCH',
                asset.code,
                asset.current_state,
                '11kV',
                asset.coordinates
            )
        ),

        // Meters
        ...INITIAL_METERS.map(asset => {
            const maintenanceAsset = createMockAsset(
                asset,
                'METER',
                asset.meter_no,
                asset.is_energized ? 'ENERGIZED' : 'DE_ENERGIZED',
                'N/A',
                asset.coordinates
            );

            // Exclude unnecessary customer identifiers.
            delete maintenanceAsset.properties.customer_name;
            delete maintenanceAsset.properties.account_no;

            return maintenanceAsset;
        }),
    ];

    return assets.filter(
        asset => asset.properties.is_draft !== true
    );
}

export const maintenanceService = {
    async getAssetSnapshot(
        signal?: AbortSignal
    ): Promise<MaintenanceAssetResponse> {
        try {
            const response = await fetch('/api/v1/gis/layers', {
                signal,
                cache: 'no-store',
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

            const validFeatures = data.features.every(
                feature =>
                    feature !== null &&
                    typeof feature === 'object' &&
                    feature.id != null &&
                    feature.properties !== null &&
                    typeof feature.properties === 'object'
            );

            if (!validFeatures) {
                throw new Error('Invalid GIS feature data');
            }

            const assets: MaintenanceAsset[] = data.features
                .filter(
                    feature => feature.properties.is_draft !== true
                )
                .map(feature => {
                    const properties = { ...feature.properties };

                    delete properties.customer_name;
                    delete properties.account_no;
                    if (
    String(properties.asset_type).toUpperCase() ===
    'TRANSFORMER'
) {
   const connectedMeters = data.features.filter(
    feature =>
        feature.properties.asset_type === 'METER' &&
        feature.properties.is_draft !== true &&
        feature.properties.transformer_code ===
            properties.code
);

const demandValues = connectedMeters.map(
    meter => meter.properties.contract_demand_kva
);

const hasValidDemand =
    demandValues.length > 0 &&
    demandValues.every(
        value =>
            typeof value === 'number' &&
            Number.isFinite(value) &&
            value >= 0
    );

const demand = hasValidDemand
    ? demandValues.reduce<number>(
          (sum, value) => sum + Number(value),
          0
      )
    : null;

properties.connected_customers =
    connectedMeters.length > 0
        ? connectedMeters.length
        : null;

properties.total_contract_kva = demand;
    const suppliedEstimate =
        properties.estimated_load_kva ??
        properties.dynamic_admd_load_kva;

    const load =
        typeof demand === 'number' &&
        Number.isFinite(demand) &&
        demand >= 0
            ? demand * 0.4
            : typeof suppliedEstimate === 'number' &&
              Number.isFinite(suppliedEstimate) &&
              suppliedEstimate >= 0
                ? suppliedEstimate
                : null;

    const rated = properties.rated_kva;

    properties.estimated_load_kva = load;

    properties.load_source =
        load !== null ? 'ADMD_ESTIMATE' : 'UNAVAILABLE';

    properties.loading_pct =
        typeof rated === 'number' &&
        Number.isFinite(rated) &&
        rated > 0 &&
        load !== null
            ? (load / rated) * 100
            : null;

    properties.headroom_kva =
        typeof rated === 'number' &&
        Number.isFinite(rated) &&
        rated > 0 &&
        load !== null
            ? rated - load
            : null;

    // Keep existing maintenance engines compatible.
    properties.current_load_kva = load;
}

                    return {
                        id: String(feature.id),

                        code: String(
                            properties.code ??
                            properties.meter_no ??
                            feature.id
                        ),

                        type: String(
                            properties.asset_type ?? 'UNKNOWN'
                        ).toUpperCase(),

                        status: String(
                            properties.status ?? 'UNKNOWN'
                        ),

                        voltage: String(
                            properties.voltage_level ?? 'N/A'
                        ),

                        geometry: feature.geometry ?? {
                            type: 'Point',
                            coordinates: null,
                        },

                        properties,
                    };
                });

            return {
                assets,
                source: 'API',
            };

        } catch (error) {
            // Do not treat a cancelled request as an offline failure.
            if (signal?.aborted) {
                throw error;
            }

            console.warn(
                'Maintenance API unavailable. Using mock assets.',
                error
            );

            return {
                assets: getMockMaintenanceAssets(),
                source: 'MOCK',
                message:
                    'Asset API unavailable. Displaying local demonstration data.',
            };
        }
    },

    // Preserve compatibility with existing components.
    async getAssets(
        signal?: AbortSignal
    ): Promise<MaintenanceAsset[]> {
        const snapshot = await this.getAssetSnapshot(signal);
        return snapshot.assets;
    },
};
