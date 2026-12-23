
import React, { useRef } from 'react';
import 'maplibre-gl/dist/maplibre-gl.css';

import { useGisMap } from './useGisMap';
import { useGisMapUpdates } from './useGisMapUpdates';
import { useGisMapFocus } from './useGisMapFocus';
import { useGisMapFilters } from './useGisMapFilters';

import type { GisMapProps } from './gisMapTypes';

export type { GisMapViewport } from './gisMapTypes';

export const GisMap: React.FC<GisMapProps> = props => {
  const mapContainer = useRef<HTMLDivElement>(null);

  const { mapRef, mapReady } = useGisMap(
    mapContainer,
    props
  );

  useGisMapUpdates({
    mapRef,
    mapReady,
    assets: props.assets,
    geoJsonData: props.geoJsonData,
    resizeKey: props.resizeKey,
    layers: props.layers,
  });

  useGisMapFocus({
    mapRef,
    mapReady,
    focusAssetId: props.focusAssetId,
    focusTarget: props.focusTarget,
    assets: props.assets,
    geoJsonData: props.geoJsonData,
  });

  useGisMapFilters({
    mapRef,
    mapReady,
    globalFilters: props.globalFilters,
  });

  return (
    <div
      ref={mapContainer}
      style={{
        width: '100%',
        height: '100%',
        minHeight: '420px',
      }}
    />
  );
};

export default GisMap;
