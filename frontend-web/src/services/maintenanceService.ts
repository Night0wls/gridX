import { sessionRequest } from '../components/auth/sessionValidation';
import { readStoredAccessToken } from './http';
import { mapLiveInventory, nonNegative, transformerLoading } from './maintenanceAssetMapper';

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
    } | null;
    properties: Record<string, unknown>;
}

// Fixture-only allowlist for isolated engineering tests.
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
    async getAssetSnapshot(signal?: AbortSignal) {
        const token = readStoredAccessToken();
        if (!token) throw new Error('Sign in to retrieve maintenance assets.');
        const timeout = AbortSignal.timeout(10000);
        const data = await sessionRequest<unknown>(token, '/gis/layers', {
            method: 'GET',
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        return mapLiveInventory(data);
    },

    async getAssets(signal?: AbortSignal): Promise<MaintenanceAsset[]> {
        return (await this.getAssetSnapshot(signal)).assets;
    },
};
