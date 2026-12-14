import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';

import {
  INITIAL_CONDUCTORS,
  INITIAL_METERS,
  INITIAL_POLES,
  INITIAL_SUBSTATIONS,
  INITIAL_SWITCHES,
  INITIAL_TRANSFORMERS,
} from '../../../services/mockData';
import type { ExtendedOutageTraceResult } from './outageTraversal';
import { registerGridAssetMapIcons } from '../../common/gridAssetSvg';

setWorkerUrl(workerUrl);

type MapLibreMap = maplibregl.Map;

export interface OutageMapLayers {
  transformers: boolean;
  poles: boolean;
  meters: boolean;
  switches: boolean;
  feeders: boolean;
  conductors: boolean;
}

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

const EMPTY_COLLECTION = {
  type: 'FeatureCollection' as const,
  features: [],
};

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
      center: [79.9004, 6.7975],
      zoom: 16.6,
      style: {
        version: 8,
        glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
        sources: {
          osm: {
            type: 'raster',
            tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
            tileSize: 256,
            attribution: '© OpenStreetMap contributors',
          },
        },
        layers: [
          {
            id: 'osm-basemap',
            type: 'raster',
            source: 'osm',
          },
        ],
      },
    });

    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl(), 'top-right');

    let isCancelled = false;

    map.on('load', async () => {
      await registerGridAssetMapIcons(map, [
        { id: 'outage-substation-normal', kind: 'substation' },
        { id: 'outage-transformer-normal', kind: 'transformer' },
        {
          id: 'outage-transformer-outage',
          kind: 'transformer',
          options: { state: 'outage' },
        },
        { id: 'outage-pole-normal', kind: 'pole', options: { color: '#10B981' } },
        { id: 'outage-pole-outage', kind: 'pole', options: { state: 'outage' } },
        { id: 'outage-switch-normal', kind: 'switch', options: { color: '#10B981' } },
        { id: 'outage-switch-open', kind: 'switch', options: { state: 'open' } },
        { id: 'outage-switch-outage', kind: 'switch', options: { state: 'outage' } },
        { id: 'outage-meter-normal', kind: 'meter' },
        {
          id: 'outage-meter-outage',
          kind: 'meter',
          options: { state: 'outage' },
        },
        {
          id: 'outage-meter-critical-normal',
          kind: 'meter',
          options: { isCritical: true },
        },
        {
          id: 'outage-meter-critical-outage',
          kind: 'meter',
          options: { state: 'outage', isCritical: true },
        },
      ]);

      if (isCancelled || mapRef.current !== map) return;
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
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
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
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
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
          'icon-size': [
            'case',
            ['==', ['get', 'is_critical'], true],
            0.95,
            0.75,
          ],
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

    const outagePoles = new Set(traceResult?.downstream_poles ?? []);
    const outageConductors = new Set(traceResult?.downstream_conductors ?? []);
    const outageTransformers = new Set(
      traceResult?.isolated_transformers ?? []
    );
    const outageSwitches = new Set(traceResult?.isolated_switches ?? []);
    const outageMeters = new Set(
      (traceResult?.affected_meters ?? []).map(m => m.meter_no)
    );

    const zoneSource = map.getSource('outage-zone') as
      | maplibregl.GeoJSONSource
      | undefined;
    if (zoneSource) {
      const poly = traceResult?.isolation_polygon ?? [];
      zoneSource.setData({
        type: 'FeatureCollection',
        features:
          poly.length >= 4
            ? [
                {
                  type: 'Feature',
                  geometry: {
                    type: 'Polygon',
                    coordinates: [poly],
                  },
                  properties: {},
                },
              ]
            : [],
      } as never);
    }

    const conductorSource = map.getSource('analytics-conductors') as
      | maplibregl.GeoJSONSource
      | undefined;
    if (conductorSource) {
      conductorSource.setData({
        type: 'FeatureCollection',
        features: INITIAL_CONDUCTORS.filter(c => {
          if (c.is_draft) return false;
          if (c.voltage_level === '400V_LV') return layers.conductors;
          return layers.feeders;
        }).map(c => ({
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: c.coordinates,
          },
          properties: {
            code: c.code,
            voltage_level: c.voltage_level,
            is_outage: outageConductors.has(c.code),
          },
        })),
      } as never);
    }

    const nodeFeatures = [
      ...INITIAL_SUBSTATIONS.filter(s => !s.is_draft).map(s => ({
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: s.coordinates },
        properties: {
          code: s.code,
          kind: 'SUBSTATION',
          is_outage: false,
          is_origin: false,
          is_open_switch: false,
        },
      })),
      ...(layers.poles
        ? INITIAL_POLES.filter(p => !p.is_draft).map(p => ({
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: p.coordinates },
            properties: {
              code: p.code,
              kind: 'POLE',
              is_outage: outagePoles.has(p.code),
              is_origin: selectedOriginCode === p.code,
              is_open_switch: false,
            },
          }))
        : []),
      ...(layers.transformers
        ? INITIAL_TRANSFORMERS.filter(tr => !tr.is_draft).map(tr => ({
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: tr.coordinates },
            properties: {
              code: tr.code,
              kind: 'TRANSFORMER',
              is_outage: outageTransformers.has(tr.code),
              is_origin: selectedOriginCode === tr.code,
              is_open_switch: false,
            },
          }))
        : []),
      ...(layers.switches
        ? INITIAL_SWITCHES.filter(sw => !sw.is_draft).map(sw => {
            const effectiveState = switchStates[sw.code] ?? sw.current_state;
            return {
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: sw.coordinates },
              properties: {
                code: sw.code,
                kind: 'SWITCH',
                is_outage: outageSwitches.has(sw.code),
                is_origin: selectedOriginCode === sw.code,
                is_open_switch: effectiveState === 'OPEN',
              },
            };
          })
        : []),
    ];

    const nodeSource = map.getSource('analytics-nodes') as
      | maplibregl.GeoJSONSource
      | undefined;
    if (nodeSource) {
      nodeSource.setData({
        type: 'FeatureCollection',
        features: nodeFeatures,
      } as never);
    }

    const meterSource = map.getSource('analytics-meters') as
      | maplibregl.GeoJSONSource
      | undefined;
    if (meterSource) {
      meterSource.setData({
        type: 'FeatureCollection',
        features: layers.meters
          ? INITIAL_METERS.filter(m => !m.is_draft).map(m => ({
              type: 'Feature',
              geometry: { type: 'Point', coordinates: m.coordinates },
              properties: {
                code: m.meter_no,
                is_critical: m.is_critical,
                is_outage: outageMeters.has(m.meter_no),
              },
            }))
          : [],
      } as never);
    }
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
