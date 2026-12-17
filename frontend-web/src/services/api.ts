import {
  PlannedGridItem,
  PlanningLayerCounts,
  PlanningWireConnection,
} from '../components/modules/planning/planning';

export interface PlanningDraftRecord {
  draftCode: string;
  title?: string;
  updatedAt?: string;
  items: PlannedGridItem[];
  wires: PlanningWireConnection[];
  baseCounts?: PlanningLayerCounts;
}

const PLANNING_BASE = '/api/v1/planning';

export async function listPlanningDraftsApi(): Promise<PlanningDraftRecord[]> {
  const res = await fetch(`${PLANNING_BASE}/drafts`, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Failed to load drafts (${res.status})`);
  }
  const data = await res.json();
  return Array.isArray(data) ? data : data.drafts ?? [];
}

export async function getPlanningDraftApi(
  draftCode: string
): Promise<PlanningDraftRecord> {
  const res = await fetch(
    `${PLANNING_BASE}/drafts/${encodeURIComponent(draftCode)}`,
    {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
    }
  );
  if (!res.ok) {
    throw new Error(`Failed to load draft ${draftCode} (${res.status})`);
  }
  return res.json();
}

export async function createPlanningDraftApi(payload: {
  draftCode: string;
  title?: string;
}): Promise<PlanningDraftRecord> {
  const res = await fetch(`${PLANNING_BASE}/drafts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`Failed to create draft (${res.status})`);
  }
  return res.json();
}

export async function savePlanningDraftApi(
  draftCode: string,
  payload: {
    items: PlannedGridItem[];
    wires: PlanningWireConnection[];
  }
): Promise<void> {
  const res = await fetch(
    `${PLANNING_BASE}/drafts/${encodeURIComponent(draftCode)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) {
    throw new Error(`Failed to save draft ${draftCode} (${res.status})`);
  }
}

export async function promotePlanningDraftApi(
  draftCode: string,
  payload: {
    items: PlannedGridItem[];
    wires: PlanningWireConnection[];
  }
): Promise<PlannedGridItem[]> {
  const res = await fetch(
    `${PLANNING_BASE}/drafts/${encodeURIComponent(draftCode)}/promote`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) {
    throw new Error(`Failed to promote draft ${draftCode} (${res.status})`);
  }
  const data = await res.json();
  return Array.isArray(data) ? data : data.approvedItems ?? payload.items;
}