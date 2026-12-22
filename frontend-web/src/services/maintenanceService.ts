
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

// Only pass through GIS and fixture fields used by maintenance. Loading
// aliases are derived below, never copied from incoming properties.
const maintenanceFields = new Set([
    'id', 'code', 'asset_type', 'is_draft', 'draft_id', 'coordinates',
    'status', 'condition', 'physical_condition', 'voltage_level', 'location_source',
    'name', 'primary_voltage_kv', 'secondary_voltage_kv', 'capacity_mva',
    'substation_id', 'substation_code', 'voltage_kv', 'max_capacity_amps',
    'feeder_code', 'pole_type', 'height_meters', 'has_switch', 'switch_code',
    'has_transformer', 'transformer_code', 'start_pole_id', 'end_pole_id',
    'start_pole_code', 'end_pole_code', 'conductor_type', 'length_meters',
    'pole_code', 'switch_type', 'rated_current_amps', 'normal_state', 'current_state',
    'rated_kva', 'primary_voltage_v', 'secondary_voltage_v', 'connected_customers',
    'load_status', 'oil_temp_celsius', 'phase_unbalance_pct', 'phase_a_amps',
    'phase_b_amps', 'phase_c_amps', 'meter_no', 'transformer_id', 'tariff_category',
    'priority_level', 'contract_demand_kva', 'is_critical', 'is_energized',
]);

function selectProperties(source: object): Record<string, unknown> {
    return Object.fromEntries(
        Object.entries(source).filter(([key]) => maintenanceFields.has(key))
    );
}

function nonNegative(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0
        ? value : null;
}

function transformerLoading(rating: unknown, demandLoad: unknown, utilization?: unknown) {
    const rated = nonNegative(rating);
    const load = nonNegative(demandLoad);
    const reported = nonNegative(utilization);
    const calculated = rated !== null && rated > 0 && load !== null
        ? nonNegative((load / rated) * 100) : null;

    return {
        dynamic_admd_load_kva: load,
        utilization_pct: reported ?? calculated,
        estimated_load_kva: load,
        loading_pct: reported ?? calculated,
        headroom_kva: rated !== null && rated > 0 && load !== null
            ? rated - load : null,
        load_source: load === null && reported === null ? 'UNAVAILABLE' : 'ADMD_ESTIMATE',
    };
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
            ...selectProperties(asset),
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

            const connectedMeters = INITIAL_METERS.filter(meter =>
                meter.transformer_code === asset.code && meter.is_draft !== true
            );
            const demands = connectedMeters.map(meter => meter.contract_demand_kva);
            const demand = demands.length && demands.every(value => nonNegative(value) !== null)
                ? nonNegative(demands.reduce((sum, value) => sum + value, 0))
                : null;
            const load = demand === null ? null : demand * 0.4;

            return createMockAsset(
                asset,
                'TRANSFORMER',
                asset.code,
                asset.status,
                `${asset.primary_voltage_v / 1000}kV/${asset.secondary_voltage_v}V`,
                asset.coordinates,
                {
                    ...transformerLoading(rated, load),
                    phase_unbalance_pct: phaseUnbalance,
                    connected_customers: connectedMeters.length,
                    total_contract_kva: demand,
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
        ...INITIAL_METERS.map(asset =>
            createMockAsset(
                asset,
                'METER',
                asset.meter_no,
                asset.is_energized ? 'ENERGIZED' : 'DE_ENERGIZED',
                'N/A',
                asset.coordinates
            )
        ),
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
                    const source = feature.properties;
                    const properties = selectProperties(source);
                    // A GIS snapshot may contain only a subset of the meters.
                    if (String(source.asset_type).toUpperCase() === 'TRANSFORMER') {
                        Object.assign(properties, transformerLoading(
                            source.rated_kva,
                            source.dynamic_admd_load_kva,
                            source.utilization_pct
                        ));
                        properties.total_contract_kva = nonNegative(source.total_contract_kva);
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
