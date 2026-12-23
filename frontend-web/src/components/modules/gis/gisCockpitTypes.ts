import type { LayerKey, SearchAsset, TransformerData } from './gisHelpers';

export type LayerVisibility = Record<LayerKey, boolean>;

export interface GisCockpitProps {
  onTriggerOutage?: (originId: string) => void;
  onSelectAsset?: (assetId: string) => void;
  searchQuery?: string;
  resizeKey?: string | number;
  isDraftMode?: boolean;
}

export interface LayerOption {
  key: LayerKey;
  label: string;
  count: number;
  color: string;
  shape: 'square' | 'circle' | 'diamond';
}

export interface GisCockpitData {
  geoJsonData: any;
  usingFallback: boolean;
  layersLoading: boolean;
  refreshing: boolean;
  apiError: string | null;
  setApiError: (value: string | null) => void;
  loadGisLayers: (isRefresh?: boolean) => Promise<void>;
  allAssets: SearchAsset[];
  searchMatches: SearchAsset[];
  selectedAsset: SearchAsset | undefined;
  selectedTransformer: TransformerData | null;
  assetDetailLoading: boolean;
  assetDetailError: string | null;
  displayedDetails: Array<[string, string]>;
  selectedTransformerStatus: unknown;
  selectedTransformerRated: number;
  selectedTransformerLoad: number;
  selectedTransformerPercentage: number;
  totalVisibleAssets: number;
  transformersAtRisk: number;
  openSwitches: number;
  layerOptions: LayerOption[];
}