
import { useEffect } from 'react';

import type { useGisMap } from './useGisMap';
import type { GlobalFiltersState } from '../../layout';

type MapRef = ReturnType<typeof useGisMap>['mapRef'];

interface UseGisMapFiltersProps {
  mapRef: MapRef;
  mapReady: boolean;
  globalFilters?: GlobalFiltersState;
}

export function useGisMapFilters({
  mapRef,
  mapReady,
  globalFilters,
}: UseGisMapFiltersProps): void {
  useEffect(() => {
    const map = mapRef.current;

    if (!map || !mapReady || !globalFilters) return;

    const allowedVoltages = (
      Object.entries(globalFilters.voltages) as Array<
        [string, boolean]
      >
    )
      .filter(([, enabled]) => enabled)
      .map(([voltage]) => voltage);

    // Voltage filter for conductors.
    if (map.getLayer('asset-conductors')) {
      map.setFilter(
        'asset-conductors',
        allowedVoltages.length === 3
          ? null
          : [
              'in',
              ['get', 'voltage_level'],
              ['literal', allowedVoltages],
            ]
      );
    }

    // Overloaded transformer filter.
    if (map.getLayer('asset-transformers')) {
      map.setFilter(
        'asset-transformers',
        globalFilters.onlyOverloadedTransformers
          ? [
              'all',
              ['==', ['get', 'layer'], 'transformers'],
              [
                'in',
                ['get', 'load_status'],
                ['literal', ['OVERLOADED', 'HIGH_LOAD']],
              ],
            ]
          : ['==', ['get', 'layer'], 'transformers']
      );
    }

    // Open switch filter.
    if (map.getLayer('asset-switches')) {
      map.setFilter(
        'asset-switches',
        globalFilters.onlyOpenSwitches
          ? [
              'all',
              ['==', ['get', 'layer'], 'switches'],
              ['==', ['get', 'current_state'], 'OPEN'],
            ]
          : ['==', ['get', 'layer'], 'switches']
      );
    }
  }, [mapRef, mapReady, globalFilters]);
}
