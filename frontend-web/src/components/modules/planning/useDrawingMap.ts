import { useCallback, useEffect, useMemo, useState } from 'react';
import type { MapPoint, PlannedGridItem } from './planning';
import type { usePlanningCanvas } from './usePlanningCanvas';

type MapCanvas = Pick<
  ReturnType<typeof usePlanningCanvas>,
  'items' | 'activeLayers' | 'canvasRef' | 'mapViewport'
>;

export function useDrawingMap(
  { items, activeLayers: layers, canvasRef, mapViewport }: MapCanvas,
  live: PlannedGridItem[]
) {
  const [moving, move] = useState<{ id: string; position: MapPoint } | null>(
    null
  );
  const all = useMemo(() => {
    const index = new Map(items.map(i => [i.id, i]));
    live.forEach(i => index.set(i.id, i));
    return index;
  }, [items, live]);
  function visible(i: PlannedGridItem) {
    if (i.kind === 'pole') return layers.poles;
    if (i.kind === 'switch') return layers.switches;
    if (i.kind === 'transformer') return layers.transformers;
    return layers.meters;
  }

  function mapPoint(x: number, y: number): MapPoint | null {
    const rect = canvasRef.current?.getBoundingClientRect();
    const ll = mapViewport?.unprojectClientPoint(x, y);
    if (!rect?.width || !rect.height || !ll) return null;
    return {
      ...ll,
      xPercent: ((x - rect.left) * 100) / rect.width,
      yPercent: ((y - rect.top) * 100) / rect.height,
    };
  }
  const [{ width, height }, resize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = canvasRef.current;
    if (!element) return;
    const update = () =>
      resize({ width: element.clientWidth, height: element.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [canvasRef]);
  const location = useCallback(
    (p: MapPoint) => {
      const q =
        p.lat != null && p.lng != null
          ? (mapViewport?.projectLngLat(p.lng, p.lat) ?? p)
          : p;
      return { x: (q.xPercent * width) / 100, y: (q.yPercent * height) / 100 };
    },
    [width, height, mapViewport]
  );
  const positions = useMemo(() => {
    const positions = new Map<string, { x: number; y: number }>();
    const occupied = new Set<string>();
    const cell = (x: number, y: number) =>
      Math.round(x / 26) + ',' + Math.round(y / 26);
    for (const i of all.values()) {
      const pos = location(i.id === moving?.id ? moving.position : i.position);
      positions.set(i.id, pos);
      if (!i.mountingPole) occupied.add(cell(pos.x, pos.y));
    }
    // Move the symbol, never the equipment's stored mounting coordinates.
    for (const item of all.values()) {
      if (!item.mountingPole) continue;
      const position = positions.get(item.id)!;
      const parent = all.get(item.sourceAssetId);
      if (parent && moving?.id === parent.id)
        Object.assign(position, location(moving.position));
      const dy = item.kind === 'transformer' ? -34 : 34;
      const offsets = [
        [0, dy],
        [34, 0],
        [-34, 0],
        [0, -dy],
        [26, dy],
        [-26, dy],
      ];
      const [dx, sy] =
        offsets.find(
          ([x, y]) => !occupied.has(cell(position.x + x, position.y + y))
        ) ?? offsets[0];
      position.x += dx;
      position.y += sy;
      occupied.add(cell(position.x, position.y));
    }
    return positions;
  }, [location, all, moving]);
  function crowded(p: MapPoint, except?: string) {
    const pos = location(p);
    return [...all.values()].some(n => {
      if (
        n.id === except ||
        (n.mountingPole && n.sourceAssetId === except && except != null)
      )
        return false;
      const xy = positions.get(n.id)!;
      return Math.hypot(pos.x - xy.x, pos.y - xy.y) < 21;
    });
  }
  return {
    all,
    visible,
    mapPoint,
    location,
    positions,
    width,
    height,
    zoom: mapViewport?.zoom,
    moving,
    move,
    crowded,
  };
}

export type DrawingMap = ReturnType<typeof useDrawingMap>;
