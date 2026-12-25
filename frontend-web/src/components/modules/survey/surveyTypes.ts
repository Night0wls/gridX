export type ConflictStatus =
  | 'PENDING_RESOLUTION'
  | 'ACCEPTED_FIELD'
  | 'KEPT_LEGACY';

export type ConflictFilter = ConflictStatus | 'ALL';

export interface SpatialConflictItem {
  conflict_id: string;
  conflict_code: string;
  asset_type: string;
  asset_id: string;
  asset_code: string;
  feeder_code: string | null;
  legacy_gis: {
    source: string;
    coordinates: [number, number];
    recorded_height_m?: number | null;
  };
  field_submission: {
    surveyor: string;
    device: string | null;
    coordinates: [number, number];
    accuracy_m?: number | null;
    measured_height_m?: number | null;
    timestamp: string | null;
    photo_verified?: boolean;
    notes?: string | null;
  };
  discrepancy_meters: number;
  tolerance_meters: number;
  conflict_reason: string;
  status: ConflictStatus;
  created_at: string;
  resolved_by: string | null;
  resolved_at: string | null;
  resolution_notes: string | null;
}

export interface ConflictsListResponse {
  total_conflicts: number;
  conflicts: SpatialConflictItem[];
}

export interface SurveyorSyncStatus {
  surveyor_id: string;
  surveyor_name: string;
  assigned_area: string | null;
  device_id: string | null;
  battery_pct: number | null;
  gnss_fix: string | null;
  gnss_accuracy_meters: number | null;
  queued_records: number;
  synced_today: number;
  last_sync_at: string | null;
}

export interface SyncQueueResponse {
  surveyors: SurveyorSyncStatus[];
  pending_conflicts: number;
  sync_health: 'OPTIMAL' | 'ATTENTION';
  generated_at: string;
}

export const IS_MOCK_MODE =
  import.meta.env.VITE_MOCK_MODE === 'true';

export const MOCK_SYNC_QUEUE: SyncQueueResponse = {
  surveyors: [
    {
      surveyor_id: '00000000-0000-0000-0000-000000000003',
      surveyor_name: 'gimhana_surveyor',
      assigned_area: 'Katubedda Feeder 11kV-F04',
      device_id: 'TRIMBLE-RTK-09',
      battery_pct: 84,
      gnss_fix: 'RTK_FIXED',
      gnss_accuracy_meters: 0.04,
      queued_records: 2,
      synced_today: 1,
      last_sync_at: '2026-12-23T08:30:00Z',
    },
  ],
  pending_conflicts: 1,
  sync_health: 'ATTENTION',
  generated_at: '2026-12-23T08:35:00Z',
};

export function formatCoordPair(coords?: [number, number] | null): string {
  if (!coords || coords.length !== 2) return '—';
  const [lon, lat] = coords;
  return `${lat.toFixed(5)}° N, ${lon.toFixed(5)}° E`;
}

export function formatTimestamp(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}