import { liveSources, type LiveLayer } from './drawingRules';
import type { PlannedGridItem } from './planning';
import { useEffect, useState } from 'react';
import { loadSession } from '../../../services/authService';
import type { GisMapViewport } from '../gis/GisMap';
import type { PlanningLayerToggles } from './planning';
import { NetworkOverlay, type Overlay } from './NetworkOverlay';
import { apiFetch, mockMode } from './planningApi';

// Preserve the dashboard's existing layers. Only show additional live
// features that retain a Planning draft ID after promotion.
export function ApprovedAssets({
  viewport,
  layers,
  onSources,
  onMeterCount,
}: {
  onMeterCount?: (n: number) => void;
  onSources?: (items: PlannedGridItem[]) => void;
  viewport: GisMapViewport | null;
  layers: PlanningLayerToggles;
}) {
  const [features, setFeatures] = useState<Overlay['features']>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (
      mockMode ||
      !loadSession() ||
      loadSession()?.access_token.startsWith('mock-')
    )
      return;
    let stopped = false,
      pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const data = await apiFetch<LiveLayer>('/gis/layers');
        if (!stopped) {
          onSources?.(liveSources(data.features));
          onMeterCount?.(
            data.features.filter(
              f => !f.properties.is_draft && f.properties.asset_type === 'METER'
            ).length
          );
          setFeatures(
            data.features.filter(
              f =>
                f.properties.is_draft === false &&
                !!f.properties.draft_id &&
                (!onSources ||
                  !['POLE', 'TRANSFORMER', 'SWITCH'].includes(
                    f.properties.asset_type
                  ))
            )
          );
          setFailed(false);
        }
      } catch {
        if (!stopped) setFailed(true);
      } finally {
        pending = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [onSources, onMeterCount]);
  return (
    <div
      className="gx-approved-layer"
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
    >
      {failed && (
        <span role="status" className="gx-live-warning">
          Approved assets could not refresh
        </span>
      )}
      {layers.feeders && !!features.length && (
        <NetworkOverlay
          viewport={viewport}
          layers={layers}
          overlay={{ id: '', code: '', features }}
          selected={null}
          onPick={() => {}}
        />
      )}
    </div>
  );
}
