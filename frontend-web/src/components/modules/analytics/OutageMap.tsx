import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';

import type { OutageTraceResult, OverloadReportResponse } from '../../../types';
import { registerGridAssetMapIcons } from '../../common/gridAssetSvg';
import {
  applyBasemapMode,
  createBaseMapStyle,
  isDarkBasemap,
  type BasemapId,
} from '../../common/mapBasemaps';
import {
  buildAllOutageCollections,
  computeNetworkBounds,
  computeSafeFitPadding,
  OUTAGE_MAP_DEFAULT_CENTER,
  OUTAGE_MAP_DEFAULT_ZOOM,
  OUTAGE_MAP_ICONS,
  type OutageMapLayers,
} from './outageMapGeoJson';
import {
  registerOutageSourcesAndLayers,
  updateLabelContrastForBasemap,
} from './outageMapLayers';
import {
  buildMeterTooltipHtml,
  buildNodeTooltipHtml,
  registerConductorArrowIcons,
} from './outageMapTooltips';
import {
  EMPTY_ANALYTICS_NETWORK,
  type AnalyticsNetworkSnapshot,
} from './outageTraversal';
import type { AnalyticsFocusRequest } from './useAnalyticsData';

export type { OutageMapLayers };

setWorkerUrl(workerUrl);

type MapLibreMap = maplibregl.Map;

interface OutageMapProps {
  network: AnalyticsNetworkSnapshot;
  networkLoadKey?: string;
  traceResult: OutageTraceResult | null;
  overloadReport?: OverloadReportResponse | null;
  layers: OutageMapLayers;
  switchStates: Record<string, 'OPEN' | 'CLOSED'>;
  switchOverrides?: Record<string, 'OPEN' | 'CLOSED'>;
  selectedOriginCode: string;
  focusRequest: AnalyticsFocusRequest | null;
  basemap?: BasemapId;
  isDrawerOpen?: boolean;
  hasSimulationBanner?: boolean;
  resizeKey?: string | number;
  onSelectOrigin: (
    originCode: string,
    kind: 'POLE' | 'SWITCH' | 'TRANSFORMER'
  ) => void;
}

export const OutageMap: React.FC<OutageMapProps> = ({
  network,
  networkLoadKey = '',
  traceResult,
  overloadReport = null,
  layers,
  switchStates,
  switchOverrides = {},
  selectedOriginCode,
  focusRequest,
  basemap = 'muted',
  isDrawerOpen = true,
  hasSimulationBanner = false,
  resizeKey,
  onSelectOrigin,
}) => {
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const hoverPopupRef = useRef<maplibregl.Popup | null>(null);
  const onSelectOriginRef = useRef(onSelectOrigin);
  const isDrawerOpenRef = useRef(isDrawerOpen);
  const hasSimulationBannerRef = useRef(hasSimulationBanner);
  const initialBasemapRef = useRef(basemap);
  const lastFitKeyRef = useRef<string | null>(null);
  const lastOutageFitRef = useRef<string | null>(null);
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    onSelectOriginRef.current = onSelectOrigin;
  }, [onSelectOrigin]);

  useEffect(() => {
    isDrawerOpenRef.current = isDrawerOpen;
  }, [isDrawerOpen]);

  useEffect(() => {
    hasSimulationBannerRef.current = hasSimulationBanner;
  }, [hasSimulationBanner]);

  useEffect(() => {
    if (!mapContainer.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainer.current,
      center: OUTAGE_MAP_DEFAULT_CENTER,
      zoom: OUTAGE_MAP_DEFAULT_ZOOM,
      style: createBaseMapStyle(initialBasemapRef.current),
    });

    mapRef.current = map;
    map.addControl(
      new maplibregl.NavigationControl({ showCompass: true }),
      'bottom-left'
    );
    map.addControl(
      new maplibregl.ScaleControl({ maxWidth: 110, unit: 'metric' }),
      'bottom-left'
    );

    const hoverPopup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 14,
      className: 'gridx-map-tooltip',
    });
    hoverPopupRef.current = hoverPopup;

    let isCancelled = false;

    map.on('load', async () => {
      await Promise.all([
        registerGridAssetMapIcons(map, OUTAGE_MAP_ICONS),
        registerConductorArrowIcons(map),
      ]);
      if (isCancelled || mapRef.current !== map) return;

      registerOutageSourcesAndLayers(
        map,
        isDarkBasemap(initialBasemapRef.current)
      );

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

      // Unified hover tooltip handler: nodes take visual priority over meters,
      // preventing cross-layer mouseleave flicker and avoiding DOM thrashing.
      let lastHoverKey = '';
      const clearHover = () => {
        if (!lastHoverKey) return;
        lastHoverKey = '';
        map.getCanvas().style.cursor = '';
        hoverPopup.remove();
      };

      map.on('mousemove', event => {
        const hitLayers: string[] = [];
        if (map.getLayer('analytics-nodes-layer')) {
          hitLayers.push('analytics-nodes-layer');
        }
        if (map.getLayer('analytics-meters-layer')) {
          hitLayers.push('analytics-meters-layer');
        }
        if (hitLayers.length === 0) {
          clearHover();
          return;
        }

        const features = map.queryRenderedFeatures(event.point, {
          layers: hitLayers,
        });
        const nodeFeature = features.find(
          f => f.layer?.id === 'analytics-nodes-layer' && f.properties
        );
        const meterFeature = !nodeFeature
          ? features.find(
              f => f.layer?.id === 'analytics-meters-layer' && f.properties
            )
          : undefined;
        const activeFeature = nodeFeature ?? meterFeature;

        if (!activeFeature?.properties) {
          clearHover();
          return;
        }

        const isNode = Boolean(nodeFeature);
        const props = activeFeature.properties;
        const kind = String(props.kind ?? '');
        map.getCanvas().style.cursor =
          isNode &&
          (kind === 'POLE' || kind === 'SWITCH' || kind === 'TRANSFORMER')
            ? 'pointer'
            : 'default';

        const hoverKey = isNode
          ? `node:${String(props.code ?? '')}:${String(props.is_outage)}:${String(props.is_open_switch)}:${String(props.is_overridden)}`
          : `meter:${String(props.code ?? '')}:${String(props.is_outage)}`;

        hoverPopup.setLngLat(event.lngLat);
        if (hoverKey !== lastHoverKey) {
          lastHoverKey = hoverKey;
          hoverPopup.setHTML(
            isNode ? buildNodeTooltipHtml(props) : buildMeterTooltipHtml(props)
          );
        }
        if (!hoverPopup.isOpen()) {
          hoverPopup.addTo(map);
        }
      });

      map.getCanvas().addEventListener('mouseout', clearHover);

      setMapReady(true);
      requestAnimationFrame(() => map.resize());
    });

    const resizeObserver = new ResizeObserver(() => map.resize());
    resizeObserver.observe(mapContainer.current);

    return () => {
      isCancelled = true;
      resizeObserver.disconnect();
      hoverPopup.remove();
      hoverPopupRef.current = null;
      map.remove();
      mapRef.current = null;
      lastFitKeyRef.current = null;
      lastOutageFitRef.current = null;
      setMapReady(false);
    };
  }, []);

  // Switch basemap layers in-place without tearing down vector layers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    applyBasemapMode(map, basemap);
    updateLabelContrastForBasemap(map, basemap);
  }, [basemap, mapReady]);

  // Sync GeoJSON layers with live trace state
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const collections = buildAllOutageCollections({
      network,
      traceResult,
      overloadReport,
      layers,
      switchStates,
      switchOverrides,
      selectedOriginCode,
    });

    (
      map.getSource('analytics-conductors') as
        | maplibregl.GeoJSONSource
        | undefined
    )?.setData(collections.conductors as never);
    (
      map.getSource('analytics-nodes') as maplibregl.GeoJSONSource | undefined
    )?.setData(collections.nodes as never);
    (
      map.getSource('analytics-meters') as maplibregl.GeoJSONSource | undefined
    )?.setData(collections.meters as never);

    // Fade lines that still have power so the outage stands out.
    map.setPaintProperty(
      'analytics-conductors-energized',
      'line-opacity',
      traceResult ? 0.45 : 0.92
    );
  }, [
    network,
    traceResult,
    overloadReport,
    layers,
    switchStates,
    switchOverrides,
    selectedOriginCode,
    mapReady,
  ]);

  // Auto-fit bounds on initial load and whenever a new live/draft network loads
  useEffect(() => {
    const map = mapRef.current;
    const container = mapContainer.current;
    if (!map || !mapReady || !container) return;

    const effectiveKey = networkLoadKey || 'initial';
    if (lastFitKeyRef.current === effectiveKey) return;

    const bounds = computeNetworkBounds(network);
    if (!bounds) return;

    const isInitialFit = lastFitKeyRef.current === null;
    const padding = computeSafeFitPadding(
      container.clientWidth,
      container.clientHeight,
      isDrawerOpenRef.current,
      hasSimulationBannerRef.current
    );
    map.fitBounds(bounds, {
      padding,
      maxZoom: 17.2,
      duration: isInitialFit ? 0 : 450,
    });
    lastFitKeyRef.current = effectiveKey;
  }, [network, networkLoadKey, mapReady]);

  // Frame the whole outage when a new place is checked. Switch changes keep the
  // camera still so the before/after difference is easy to see.
  useEffect(() => {
    const map = mapRef.current;
    const container = mapContainer.current;
    if (!map || !mapReady || !container) return;
    if (!traceResult) {
      lastOutageFitRef.current = null;
      return;
    }

    const fitKey = `${networkLoadKey}:${traceResult.fault_origin}`;
    if (lastOutageFitRef.current === fitKey) return;

    const outagePoles = new Set(traceResult.downstream_poles);
    const outageMeters = new Set(
      traceResult.affected_meters.map(m => m.meter_no)
    );
    const bounds = computeNetworkBounds({
      ...EMPTY_ANALYTICS_NETWORK,
      poles: network.poles.filter(
        p => outagePoles.has(p.code) || p.code === traceResult.fault_origin
      ),
      switches: network.switches.filter(
        sw => sw.code === traceResult.fault_origin
      ),
      transformers: network.transformers.filter(
        tr => tr.code === traceResult.fault_origin
      ),
      meters: network.meters.filter(m => outageMeters.has(m.meterNo)),
    });
    if (!bounds) return;

    map.fitBounds(bounds, {
      padding: computeSafeFitPadding(
        container.clientWidth,
        container.clientHeight,
        isDrawerOpenRef.current,
        hasSimulationBannerRef.current
      ),
      maxZoom: 17,
      duration: 600,
    });
    lastOutageFitRef.current = fitKey;
  }, [traceResult, network, networkLoadKey, mapReady]);

  // Resize after sidebar toggle
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    map.resize();
    const timer = window.setTimeout(() => map.resize(), 200);
    return () => window.clearTimeout(timer);
  }, [resizeKey]);

  // Fly to selected facility or transformer (fresh nonce guarantees repeat clicks work)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !focusRequest) return;

    map.flyTo({ center: focusRequest.coordinates, zoom: 18, duration: 850 });
  }, [focusRequest, mapReady]);

  return (
    <div className="relative h-full w-full">
      <div ref={mapContainer} className="h-full w-full" />
    </div>
  );
};

export default OutageMap;
