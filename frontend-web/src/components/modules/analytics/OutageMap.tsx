import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';

import { registerGridAssetMapIcons } from '../../common/gridAssetSvg';
import {
  buildAllOutageCollections,
  EMPTY_COLLECTION,
  OUTAGE_MAP_DEFAULT_CENTER,
  OUTAGE_MAP_DEFAULT_ZOOM,
  OUTAGE_MAP_ICONS,
  OUTAGE_MAP_STYLE,
  type OutageMapLayers,
} from './outageMapGeoJson';
import type { ExtendedOutageTraceResult } from './outageTraversal';

export type { OutageMapLayers };

setWorkerUrl(workerUrl);

type MapLibreMap = maplibregl.Map;

interface OutageMapProps {
  traceResult: ExtendedOutageTraceResult | null;
  layers: OutageMapLayers;
  switchStates: Record<string, 'OPEN' | 'CLOSED'>;
  selectedOriginCode: string;
  focusCoordinates: [number, number] | null;
  resizeKey?: string | number;
  onSelectOrigin: (
    originCode: string,
    kind: 'POLE' | 'SWITCH' | 'TRANSFORMER'
  ) => void;
}

function registerOutageSourcesAndLayers(map: MapLibreMap): void {
  map.addSource('outage-zone', {
    type: 'geojson',
    data: EMPTY_COLLECTION as never,
  });
  map.addSource('analytics-conductors', {
    type: 'geojson',
    data: EMPTY_COLLECTION as never,
  });
  map.addSource('analytics-nodes', {
    type: 'geojson',
    data: EMPTY_COLLECTION as never,
  });
  map.addSource('analytics-meters', {
    type: 'geojson',
    data: EMPTY_COLLECTION as never,
  });

  // Red blast radius polygon
  map.addLayer({
    id: 'outage-zone-fill',
    type: 'fill',
    source: 'outage-zone',
    paint: {
      'fill-color': '#EF4444',
      'fill-opacity': 0.16,
    },
  });

  map.addLayer({
    id: 'outage-zone-outline',
    type: 'line',
    source: 'outage-zone',
    paint: {
      'line-color': '#DC2626',
      'line-width': 2.5,
      'line-dasharray': [2, 2],
    },
  });

  // Energized conductors
  map.addLayer({
    id: 'analytics-conductors-energized',
    type: 'line',
    source: 'analytics-conductors',
    filter: ['==', ['get', 'is_outage'], false],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': [
        'match',
        ['get', 'voltage_level'],
        '33kV',
        '#DC2626',
        '11kV',
        '#D97706',
        '400V_LV',
        '#0D9488',
        '#64748B',
      ],
      'line-width': 3.5,
      'line-opacity': 0.9,
    },
  });

  // De-energized conductors
  map.addLayer({
    id: 'analytics-conductors-outage',
    type: 'line',
    source: 'analytics-conductors',
    filter: ['==', ['get', 'is_outage'], true],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#EF4444',
      'line-width': 5,
      'line-dasharray': [2, 1.5],
      'line-opacity': 0.95,
    },
  });

  // Customer meters
  map.addLayer({
    id: 'analytics-meters-layer',
    type: 'symbol',
    source: 'analytics-meters',
    layout: {
      'icon-image': [
        'case',
        ['==', ['get', 'is_critical'], true],
        [
          'case',
          ['==', ['get', 'is_outage'], true],
          'outage-meter-critical-outage',
          'outage-meter-critical-normal',
        ],
        [
          'case',
          ['==', ['get', 'is_outage'], true],
          'outage-meter-outage',
          'outage-meter-normal',
        ],
      ],
      'icon-size': ['case', ['==', ['get', 'is_critical'], true], 0.95, 0.75],
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    },
  });

  // Origin highlight halo
  map.addLayer({
    id: 'analytics-origin-halo',
    type: 'circle',
    source: 'analytics-nodes',
    filter: ['==', ['get', 'is_origin'], true],
    paint: {
      'circle-radius': 18,
      'circle-color': '#EF4444',
      'circle-opacity': 0.25,
      'circle-stroke-width': 2,
      'circle-stroke-color': '#DC2626',
    },
  });

  // Grid nodes (substations, poles, switches, transformers)
  map.addLayer({
    id: 'analytics-nodes-layer',
    type: 'symbol',
    source: 'analytics-nodes',
    layout: {
      'icon-image': [
        'match',
        ['get', 'kind'],
        'SUBSTATION',
        'outage-substation-normal',
        'TRANSFORMER',
        [
          'case',
          ['==', ['get', 'is_outage'], true],
          'outage-transformer-outage',
          'outage-transformer-normal',
        ],
        'SWITCH',
        [
          'case',
          ['==', ['get', 'is_open_switch'], true],
          'outage-switch-open',
          ['==', ['get', 'is_outage'], true],
          'outage-switch-outage',
          'outage-switch-normal',
        ],
        [
          'case',
          ['==', ['get', 'is_outage'], true],
          'outage-pole-outage',
          'outage-pole-normal',
        ],
      ],
      'icon-size': [
        'match',
        ['get', 'kind'],
        'SUBSTATION',
        1.2,
        'TRANSFORMER',
        1.1,
        'SWITCH',
        0.95,
        0.85,
      ],
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    },
  });

  // Asset code labels
  map.addLayer({
    id: 'analytics-labels',
    type: 'symbol',
    source: 'analytics-nodes',
    layout: {
      'text-field': ['get', 'code'],
      'text-font': ['Open Sans Regular'],
      'text-size': 10.5,
      'text-offset': [0, 1.4],
      'text-anchor': 'top',
      'text-allow-overlap': false,
    },
    paint: {
      'text-color': '#0F172A',
      'text-halo-color': '#FFFFFF',
      'text-halo-width': 2,
    },
    minzoom: 15.5,
  });
}

export const OutageMap: React.FC<OutageMapProps> = ({
  traceResult,
  layers,
  switchStates,
  selectedOriginCode,
  focusCoordinates,
  resizeKey,
  onSelectOrigin,
}) => {
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const onSelectOriginRef = useRef(onSelectOrigin);
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    onSelectOriginRef.current = onSelectOrigin;
  }, [onSelectOrigin]);

  useEffect(() => {
    if (!mapContainer.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainer.current,
      center: OUTAGE_MAP_DEFAULT_CENTER,
      zoom: OUTAGE_MAP_DEFAULT_ZOOM,
      style: OUTAGE_MAP_STYLE,
    });

    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl(), 'top-right');

    let isCancelled = false;

    map.on('load', async () => {
      await registerGridAssetMapIcons(map, OUTAGE_MAP_ICONS);
      if (isCancelled || mapRef.current !== map) return;

      registerOutageSourcesAndLayers(map);

      map.on('click', 'analytics-nodes-layer', event => {
        const props = event.features?.[0]?.properties;
        const code = props?.code ? String(props.code) : '';
        const kind = props?.kind ? String(props.kind) : '';
        if (
          code &&
          (kind === 'POLE' || kind === 'SWITCH' || kind === 'TRANSFORMER')
        ) {
          onSelectOriginRef.current(code, kind);
        }
      });

      map.on('mouseenter', 'analytics-nodes-layer', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'analytics-nodes-layer', () => {
        map.getCanvas().style.cursor = '';
      });

      setMapReady(true);
      requestAnimationFrame(() => map.resize());
    });

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    resizeObserver.observe(mapContainer.current);

    return () => {
      isCancelled = true;
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  // Sync GeoJSON layers with live trace state
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const collections = buildAllOutageCollections({
      traceResult,
      layers,
      switchStates,
      selectedOriginCode,
    });

    (
      map.getSource('outage-zone') as maplibregl.GeoJSONSource | undefined
    )?.setData(collections.zone as never);
    (
      map.getSource('analytics-conductors') as
        maplibregl.GeoJSONSource | undefined
    )?.setData(collections.conductors as never);
    (
      map.getSource('analytics-nodes') as maplibregl.GeoJSONSource | undefined
    )?.setData(collections.nodes as never);
    (
      map.getSource('analytics-meters') as maplibregl.GeoJSONSource | undefined
    )?.setData(collections.meters as never);
  }, [traceResult, layers, switchStates, selectedOriginCode, mapReady]);

  // Resize after sidebar toggle
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    map.resize();
    const timer = window.setTimeout(() => {
      map.resize();
    }, 200);

    return () => window.clearTimeout(timer);
  }, [resizeKey]);

  // Fly to selected facility or transformer
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !focusCoordinates) return;

    map.flyTo({
      center: focusCoordinates,
      zoom: 18,
      duration: 850,
    });
  }, [focusCoordinates, mapReady]);

  return (
    <div className="relative h-full w-full">
      <div ref={mapContainer} className="h-full w-full" />
    </div>
  );
};

export default OutageMap;
