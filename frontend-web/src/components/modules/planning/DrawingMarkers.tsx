import { useEffect, useRef } from 'react';
import { GridAssetIcon } from '../../common/GridAssetIcon';
import { normalizeAssetKind } from '../../common/gridAssetSvg';
import { PLANNING_MARKER_SIZE } from './drawingRules';
import type { MapPoint, PlannedGridItem, PlanningToolMode } from './planning';
import type { DrawingMap } from './useDrawingMap';

type Props = {
  map: DrawingMap;
  activeTool: PlanningToolMode;
  selectedId?: string;
  draftCode: string;
  locked: boolean;
  onClick: (item: PlannedGridItem) => void;
  onInspect: (id: string) => void;
  onMove: (id: string, point: MapPoint | null) => void;
};

export function DrawingMarkers({
  map,
  activeTool,
  selectedId,
  draftCode,
  locked,
  onClick,
  onInspect,
  onMove,
}: Props) {
  const { all, visible, positions, width, height, zoom, move, mapPoint } = map;
  const drag = useRef<{ x: number; y: number; id: string } | null>(null);
  useEffect(() => {
    drag.current = null;
    move(null);
  }, [draftCode, activeTool, selectedId, locked, move]);

  function finishMove(e: React.PointerEvent) {
    const start = drag.current;
    drag.current = null;
    move(null);
    if (
      !start ||
      locked ||
      Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5
    )
      return;
    onMove(start.id, mapPoint(e.clientX, e.clientY));
  }

  return (
    <div className="plan-markers">
      {[...all.values()].filter(visible).map(item => {
        const p = positions.get(item.id)!;
        if (
          !width ||
          !height ||
          p.x < -22 ||
          p.y < -22 ||
          p.x > width + 22 ||
          p.y > height + 22 ||
          (item.liveReference && (zoom == null || zoom < 13.5))
        )
          return null;
        const color = item.liveReference ? '#059669' : '#7c3aed';
        const selected = selectedId === item.id;
        const draggable =
          item.status === 'draft' &&
          (item.kind === 'pole' || item.kind === 'home_connection') &&
          activeTool === 'select';
        return (
          <button
            key={item.id}
            type="button"
            className="plan-marker"
            aria-pressed={selected}
            title={
              item.generatedAssetId +
              ' · ' +
              item.label +
              (draggable ? ' · Drag to move' : '')
            }
            aria-label={item.generatedAssetId}
            style={{
              left: p.x,
              top: p.y,
              color,
              cursor: draggable ? 'grab' : 'pointer',
            }}
            onPointerDown={e => {
              if (draggable && !locked && e.button === 0) {
                drag.current = {
                  x: e.clientX,
                  y: e.clientY,
                  id: item.id,
                };
                e.currentTarget.setPointerCapture(e.pointerId);
              }
            }}
            onPointerMove={e => {
              if (drag.current?.id === item.id) {
                const pos = mapPoint(e.clientX, e.clientY);
                if (pos) move({ id: item.id, position: pos });
              }
            }}
            onPointerUp={finishMove}
            onPointerCancel={() => {
              move(null);
              drag.current = null;
            }}
            onClick={() => onClick(item)}
            onContextMenu={e => {
              e.preventDefault();
              onInspect(item.id);
            }}
          >
            <GridAssetIcon
              kind={normalizeAssetKind(item.kind)}
              size={PLANNING_MARKER_SIZE}
              color={color}
              state={item.liveReference ? 'normal' : 'draft'}
            />
            {selected && <small>{item.generatedAssetId}</small>}
          </button>
        );
      })}
    </div>
  );
}
