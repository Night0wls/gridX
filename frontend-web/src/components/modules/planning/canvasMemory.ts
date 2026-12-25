import type { PlanningHistorySnapshot, PlanningLayerToggles } from './planning';
import { loadSession } from '../../../services/authService';

type Memory = {
  snapshot: PlanningHistorySnapshot;
  undo: PlanningHistorySnapshot[];
  redo: PlanningHistorySnapshot[];
  layers: PlanningLayerToggles;
};

const key = (id:string) => 'gridx.history.v2.' + loadSession()?.user_id + '.' + id;

// PostgreSQL JSONB can return object keys in a different order.
const canonical = (snapshot:PlanningHistorySnapshot) =>
  JSON.stringify(snapshot, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k,v[k]])) : v);

export function restoreHistory(id:string, snapshot: PlanningHistorySnapshot) {
  try {
    const raw = sessionStorage.getItem(key(id));
    if (!raw) return null;
    const memory = JSON.parse(raw) as Memory;
    if (canonical(memory.snapshot) === canonical(snapshot) &&
        Array.isArray(memory.undo) && Array.isArray(memory.redo)) return memory;
  } catch { /* Optional tab storage. Database data always takes priority. */ }
  return null;
}

export function cacheHistory(id:string, memory:Memory) {
  try {
    const record = {...memory,undo:memory.undo.slice(-40),redo:memory.redo.slice(-40)};
    while (JSON.stringify(record).length > 600000 && (record.undo.length || record.redo.length)) {
      record.undo.shift();
      record.redo.shift();
    }
    sessionStorage.setItem(key(id),JSON.stringify(record));
  } catch { /* Saving to PostGIS is independent of the browser quota. */ }
}

export function forgetHistory(id:string) {
  try { sessionStorage.removeItem(key(id)); } catch { /* Storage disabled */ }
}
