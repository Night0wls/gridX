import {
  PRIORITY_ORDER,
  type AssessmentContext,
  type MaintenancePriority,
} from './maintenancePriorityEngine';
import type { MaintenanceAsset } from './maintenanceService';

export interface RegisterFilters {
  search: string;
  assetType: string;
  status: string;
  priority: MaintenancePriority | 'ALL';
  sortByPriority: boolean;
}

export const allAssets: RegisterFilters = {
  search: '',
  assetType: 'ALL',
  status: 'ALL',
  priority: 'ALL',
  sortByPriority: false,
};

export function selectRegister(
  assets: MaintenanceAsset[],
  context: AssessmentContext,
  { search, assetType, status, priority, sortByPriority }: RegisterFilters
) {
  const query = search.trim().toLowerCase();
  const rows = assets
    .map(asset => ({ asset, assessment: context.byId.get(asset.id)! }))
    .filter(
      ({ asset, assessment }) =>
        [asset.code, asset.id, asset.type].some(value => value.toLowerCase().includes(query)) &&
        (assetType === 'ALL' || asset.type === assetType) &&
        (status === 'ALL' || asset.status === status) &&
        (priority === 'ALL' || assessment.priority === priority)
    );
  if (sortByPriority)
    rows.sort(
      (a, b) =>
        PRIORITY_ORDER.indexOf(a.assessment.priority) -
        PRIORITY_ORDER.indexOf(b.assessment.priority)
    );
  return rows;
}

export function describeScope(filters: RegisterFilters, count: number, total: number) {
  const terms = [
    filters.search.trim() && 'Search ' + JSON.stringify(filters.search.trim()),
    filters.assetType !== 'ALL' && 'Type ' + filters.assetType,
    filters.status !== 'ALL' && 'Status ' + filters.status,
    filters.priority !== 'ALL' && 'Priority ' + filters.priority,
  ].filter(Boolean);
  return [
    terms.length ? `Filtered register (${count} of ${total} assets)` : `All GIS assets (${total})`,
    ...terms,
    filters.sortByPriority && 'Sorted by priority',
  ]
    .filter(Boolean)
    .join(' | ');
}
