import type { LayerKey } from './gisHelpers';
import type { LiveGisLayers } from './useLiveGisLayers';
import type { GlobalFiltersState } from '../../layout';
import type { MapFocusTarget } from '../../../App';

export type LayerVisibility = Record<LayerKey, boolean>;

export interface GisCockpitProps {
  gis: LiveGisLayers;
  onTriggerOutage?: (originId: string) => void;
  onSelectAsset?: (assetId: string) => void;
  focusTarget?: MapFocusTarget | null;
  globalFilters?: GlobalFiltersState;
  searchQuery?: string;
  resizeKey?: string | number;
  isDraftMode?: boolean;
  selectedExternalAssetId?: string | null;
}

export interface LayerOption {
  key: LayerKey;
  label: string;
  count: number;
  color: string;
  shape: 'square' | 'circle' | 'diamond';
  disabled?: boolean;
  hint?: string;
}
